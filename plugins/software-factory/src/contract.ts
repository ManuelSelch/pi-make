import { defineRemoteContract } from "@manuelselch/pi-sdk/plugins";
import { z } from "zod";

export const task = z.object({ id: z.string(), ticket: z.string(), title: z.string() });
export const phases = ["Queued", "Implementing", "Merge", "Local checks", "Push", "CI on main", "Done"] as const;
export const boardSchema = z.object({
  status: z.enum(["unconfigured", "other-repo", "ready", "unavailable"]),
  branch: z.string(),
  active: z.array(task.extend({
    phase: z.enum(phases), since: z.number(), issue: z.enum(["local", "ci", "merge", "question", "review"]).optional(),
    reason: z.string().max(800).optional(), sessionId: z.string().optional(), sessionPath: z.string().optional(), ciUrl: z.string().url().optional(),
  })),
  queue: z.array(task),
  recent: z.array(task.extend({ since: z.number(), ciUrl: z.string().url().optional() })),
});
export type Board = z.infer<typeof boardSchema>;
export const factoryContract = defineRemoteContract({
  id: "software-factory", version: 1,
  methods: { board: { input: z.object({ sessionId: z.string() }), output: boardSchema } },
});
