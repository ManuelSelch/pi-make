import { z } from "zod";
import { boardSchema, createApi, projectSchema, taskSchema, type KaneoOptions } from "./api.js";

const descriptionPage = z.object({ content: z.string(), version: z.string(), nextOffset: z.number().int().nullable() });
const encode = encodeURIComponent;

export function createFactoryTracker(projectId: string, options: KaneoOptions = {}) {
  const api = createApi(options);
  const scope = (task: z.infer<typeof taskSchema>) => {
    if (task.projectId !== projectId || task.assigneeId === undefined) throw new Error("Cannot verify Kaneo project or assignee.");
    return { ...task, assigneeId: task.assigneeId };
  };
  const lookup = async (id: string) => {
    const task = scope(await api.get(`/task/${encode(id)}`, taskSchema));
    if (task.id !== id) throw new Error("Wrong task returned by Kaneo.");
    return task;
  };
  return {
    lookup,
    async queue(status: string, assigneeId: string) {
      const project = await api.get(`/project/${encode(projectId)}`, projectSchema);
      if (project.id !== projectId) throw new Error("Wrong project returned by Kaneo.");
      const tasks = new Map<string, { id: string; ticket: string; title: string }>();
      let total = 1;
      for (let page = 1; page <= total; page++) {
        const board = await api.get(`/task/tasks/${encode(projectId)}?page=${page}&limit=100&relatedPage=1`, boardSchema);
        if (board.pagination.page !== page || board.pagination.relatedPage !== 1) throw new Error("Invalid Kaneo board pagination.");
        total = board.pagination.totalPages;
        const column = board.data.columns.find(item => item.slug === status);
        if (!column || !board.data.columns.some(item => item.isFinal)) throw new Error("The configured Kaneo board columns are unavailable.");
        for (const summary of column.tasks) {
          const task = scope(summary);
          if (task.status === status && task.assigneeId === assigneeId)
            tasks.set(task.id, { id: task.id, title: task.title, ticket: `${project.slug.toUpperCase()}-${task.number}` });
        }
      }
      return [...tasks.values()];
    },
    async description(id: string) {
      const task = await lookup(id);
      if (!task.descriptionDeferred) return task.description ?? "";
      let content = "";
      let version: string | undefined;
      let offset = 0;
      while (true) {
        const page = await api.get(`/task/${encode(id)}/description?offset=${offset}${version === undefined ? "" : `&version=${encode(version)}`}`, descriptionPage);
        if ((version !== undefined && version !== page.version) || content.length + page.content.length > 100_000)
          throw new Error("Cannot load a stable Kaneo task description.");
        content += page.content;
        version = page.version;
        if (page.nextOffset === null) return content;
        if (page.nextOffset <= offset) throw new Error("Invalid Kaneo description pagination.");
        offset = page.nextOffset;
      }
    },
    async move(id: string, status: string) {
      const receipt = await api.changeStatus(id, status);
      if (receipt.id !== id || receipt.projectId !== projectId || receipt.status !== status) throw new Error("Kaneo did not confirm the status.");
    },
    async assign(id: string, userId: string) {
      await api.assign(id, userId);
      if ((await lookup(id)).assigneeId !== userId) throw new Error("Kaneo did not confirm the assignee.");
    },
  };
}
