import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import { defineRemoteContract, type RemoteContractImplementation } from "@manuelselch/pi-sdk/plugins";
import { boardSchema, createApi, namedSchema, projectSchema, type KaneoOptions } from "./api.js";
import { createFactoryTracker } from "./factory-tracker.js";
import { createStorage, primaryCheckout, repositoryIdentity } from "./storage.js";

const scope = z.object({ instance: z.string(), repository: z.string(), workspaceId: z.string(), projectId: z.string() });
export type FactoryKaneoScope = z.infer<typeof scope>;
const task = z.object({ id: z.string(), ticket: z.string(), title: z.string() });
const taskInput = z.object({ scope, id: z.string() });
const moveInput = taskInput.extend({ status: z.string(), currentStatus: z.string(), assignee: z.string() });
const assignInput = taskInput.extend({ user: z.string(), status: z.string(), currentAssignee: z.string() });
const statuses = z.object({ todo: z.string(), progress: z.string(), review: z.string(), done: z.string() });

/** Private host-to-host dependency. Intentionally absent from Kaneo's browser RPC allowlist. */
export const kaneoFactoryContract = defineRemoteContract({
  id: "kaneo.factory", version: 2,
  methods: {
    repositories: { input: z.object({}), output: z.array(z.object({ projectPath: z.string() })) },
    setup: { input: z.object({ projectPath: z.string() }), output: z.object({
      scope, project: z.string(), reviewerId: z.string(), accounts: z.array(namedSchema), statuses,
    }).nullable() },
    queue: { input: z.object({ scope, status: z.string(), assignee: z.string() }), output: z.array(task) },
    lookup: { input: taskInput, output: z.object({ status: z.string(), assigneeId: z.string().nullable() }) },
    description: { input: taskInput, output: z.string() },
    move: { input: moveInput, output: z.null() },
    assign: { input: assignInput, output: z.null() },
  },
});

const encode = encodeURIComponent;
const mappingKey = (instance: string, repository: string) => JSON.stringify([instance, repository]);

export function createFactoryConnection(options: KaneoOptions, storageFolder = join(homedir(), ".pi", "pi-chat", "plugins", "kaneo")): RemoteContractImplementation<typeof kaneoFactoryContract> {
  const api = createApi(options);
  const storage = createStorage(options.storageFile ?? join(storageFolder, "mappings.json"));
  const trackers = new Map<string, ReturnType<typeof createFactoryTracker>>();
  async function verified(binding: FactoryKaneoScope) {
    if (binding.instance !== api.instance()) throw new Error("The Kaneo connection changed.");
    const mapping = await storage.get(mappingKey(binding.instance, binding.repository));
    if (mapping?.projectId !== binding.projectId || mapping.workspaceId !== binding.workspaceId)
      throw new Error("The repository's Kaneo mapping changed.");
    let tracker = trackers.get(binding.projectId);
    if (!tracker) { tracker = createFactoryTracker(binding.projectId, options); trackers.set(binding.projectId, tracker); }
    return tracker;
  }
  return {
    async repositories() {
      const instance = api.instance();
      const keySchema = z.tuple([z.string(), z.string()]);
      const paths = (await storage.keys()).flatMap(key => {
        try {
          const parsed = keySchema.safeParse(JSON.parse(key));
          return parsed.success && parsed.data[0] === instance && isAbsolute(parsed.data[1]) ? [parsed.data[1]] : [];
        } catch { return []; }
      });
      const repos = await Promise.all(paths.map(primaryCheckout));
      return [...new Set(repos.filter(path => path !== null))].sort((a, b) => a.localeCompare(b)).map(projectPath => ({ projectPath }));
    },
    async setup({ projectPath }) {
      const repository = await repositoryIdentity(projectPath);
      const instance = api.instance();
      const mapping = await storage.get(mappingKey(instance, repository));
      if (!mapping) return null;
      const [project, reviewer, accounts, workflow] = await Promise.all([
        api.get(`/project/${encode(mapping.projectId)}`, projectSchema),
        api.get("/user/me", namedSchema),
        api.get(`/workspace/${encode(mapping.workspaceId)}/members`, z.array(namedSchema)),
        api.get(`/task/tasks/${encode(mapping.projectId)}?page=1&limit=1&relatedPage=1`, boardSchema),
      ]);
      if (project.id !== mapping.projectId || project.workspaceId !== mapping.workspaceId || !accounts.some(account => account.id === reviewer.id))
        throw new Error("Could not verify the Kaneo workspace or reviewer.");
      const columns = workflow.data.columns;
      const matches = (slugs: string[], allowed: typeof columns = columns) => {
        const match = allowed.filter(column => slugs.includes(column.slug));
        if (match.length !== 1) throw new Error("Factory requires an unambiguous Kaneo workflow.");
        return match[0]!.slug;
      };
      const finals = columns.filter(column => column.isFinal && column.slug !== "archived");
      return {
        scope: { repository, instance, ...mapping }, project: project.name, reviewerId: reviewer.id,
        accounts: accounts.filter(account => account.id !== reviewer.id),
        statuses: {
          todo: matches(["todo", "to-do"]), progress: matches(["in-progress"]), review: matches(["in-review"]),
          done: finals.length === 1 ? finals[0]!.slug : matches(["done"], finals),
        },
      };
    },
    async queue({ scope, status, assignee }) { return (await verified(scope)).queue(status, assignee); },
    async lookup({ scope, id }) { return (await verified(scope)).lookup(id); },
    async description({ scope, id }) { return (await verified(scope)).description(id); },
    async move({ scope, id, status, currentStatus, assignee }) {
      const tracker = await verified(scope);
      const task = await tracker.lookup(id);
      if (task.status !== currentStatus || task.assigneeId !== assignee) throw new Error("The Kaneo status or assignee changed.");
      await tracker.move(id, status);
      return null;
    },
    async assign({ scope, id, user, status, currentAssignee }) {
      const tracker = await verified(scope);
      const task = await tracker.lookup(id);
      if (task.status !== status || task.assigneeId !== currentAssignee) throw new Error("The Kaneo status or assignee changed.");
      await tracker.assign(id, user);
      return null;
    },
  };
}
