import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";
import server from "../packages/pi-server/vitest.config.js";
import worktrees from "../plugins/worktrees/vitest.config.js";

const workspace = (path: string) => fileURLToPath(new URL(`../${path}/`, import.meta.url));

export default defineConfig({ test: {
  maxWorkers: 2,
  projects: [
    mergeConfig(server, {
      root: workspace("packages/pi-server"),
      test: { name: "server", server: { deps: { inline: [/\/plugins\/worktrees\/dist\//] } } },
    }),
    mergeConfig(worktrees, { root: workspace("plugins/worktrees"), test: { name: "worktrees" } }),
  ],
  coverage: {
    include: ["packages/pi-server/src/**/*.{ts,tsx,js,mjs}", "plugins/worktrees/src/**/*.{ts,tsx,js,mjs}", "plugins/worktrees/dist/**/*.js"],
    exclude: ["**/{__test__,__tests__}/**", "**/*.d.ts"],
    reporter: ["lcov", "text-summary"],
  },
} });
