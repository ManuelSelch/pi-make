import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

export const desktopFrontendPath = "/__pi-make/desktop-frontend";

export function desktopFrontend({ backendPort, protocol, directory }: { backendPort: number; protocol: number; directory?: string }): Plugin {
  return {
    name: "pi-make-desktop-frontend",
    configureServer({ httpServer, config, middlewares }) {
      if (!httpServer) return;
      const cwd = realpathSync(config.root);
      const checkout = git(cwd, "rev-parse", "--show-toplevel") ?? cwd;
      const branch = git(cwd, "symbolic-ref", "--quiet", "--short", "HEAD");
      const generation = randomUUID();
      let body: string | undefined;
      let record: string | undefined;
      httpServer.once("listening", () => {
        const address = httpServer.address();
        if (!address || typeof address === "string" || address.address !== "127.0.0.1") return;
        body = JSON.stringify({ origin: `http://127.0.0.1:${address.port}`, checkout, branch, generation, backendPort, protocol, bridge: 1 });
        if (!directory) return;
        record = join(directory, `${address.port}.json`);
        const pending = join(directory, `.${generation}.tmp`);
        try {
          mkdirSync(directory, { recursive: true, mode: 0o700 });
          writeFileSync(pending, body, { flag: "wx", mode: 0o600 });
          renameSync(pending, record);
        } catch {
          try { rmSync(pending, { force: true }); } catch { /* No registration to clean up. */ }
          config.logger.warn("Could not register the worktree frontend. Use its URL to connect manually.");
        }
      });
      httpServer.once("close", () => {
        if (!record) return;
        try { if (readFileSync(record, "utf8") === body) rmSync(record); } catch { /* Missing or already replaced. */ }
      });
      middlewares.use((request, response, next) => {
        if (request.method !== "GET" || request.url !== desktopFrontendPath || !body) return next();
        response.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
        response.end(body);
      });
    },
  };
}

function git(cwd: string, ...args: string[]): string | undefined {
  try { return execFileSync("/usr/bin/git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || undefined; }
  catch { return undefined; }
}
