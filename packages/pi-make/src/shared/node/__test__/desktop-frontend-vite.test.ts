import { createServer as createHTTPServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { expect, it } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import { desktopFrontend, desktopFrontendPath } from "../desktop-frontend-vite.js";

it.each([true, false])("advertises a web-only frontend (discovery: %s) at its actual listening port", async (discover) => {
  const state = await mkdtemp(join(tmpdir(), "pi-make-frontend-"));
  const backend = createHTTPServer((request, response) => {
    expect(request.url).toBe("/api/pi-chat/instance");
    response.end(JSON.stringify({ id: "running-agent-host", pid: 321, protocol: 2 }));
  }).listen(0, "127.0.0.1");
  const socketServer = new WebSocketServer({ server: backend, path: "/ws" });
  socketServer.on("connection", socket => socket.send("running-agent-host"));
  await once(backend, "listening");
  const backendPort = port(backend);
  try {
    const vite = await createServer({ configFile: false, root: state, logLevel: "silent", optimizeDeps: { noDiscovery: true },
      plugins: [desktopFrontend({ backendPort, protocol: 2, directory: discover ? state : undefined })],
      server: { host: "127.0.0.1", port: 0, proxy: {
        "/api/pi-chat/instance": `http://127.0.0.1:${backendPort}`,
        "/ws": { target: `ws://127.0.0.1:${backendPort}`, ws: true },
      } },
    });
    const frontendPort = await (async () => {
      try {
        await vite.listen();
        const frontendPort = port(vite.httpServer!);
        const origin = `http://127.0.0.1:${frontendPort}`;
        const response = await fetch(origin + desktopFrontendPath);
        expect(response.headers.get("cache-control")).toBe("no-store");
        const metadata = await response.json();
        expect(metadata).toMatchObject({ origin, protocol: 2, bridge: 1 });
        if (discover) expect(JSON.parse(await readFile(join(state, `${frontendPort}.json`), "utf8"))).toEqual(metadata);
        else expect(await readdir(state)).not.toContain(`${frontendPort}.json`);
        expect(await (await fetch(origin + "/api/pi-chat/instance")).json()).toEqual({ id: "running-agent-host", pid: 321, protocol: 2 });
        const socket = new WebSocket(`ws://127.0.0.1:${frontendPort}/ws`);
        try {
          const [message] = await once(socket, "message");
          expect(String(message)).toBe("running-agent-host");
        } finally { socket.terminate(); }
        return frontendPort;
      } finally { await vite.close(); }
    })();
    expect(await readdir(state)).not.toContain(`${frontendPort}.json`);
  } finally {
    socketServer.close();
    backend.closeAllConnections();
    await new Promise<void>((resolve, reject) => backend.close(error => error ? reject(error) : resolve()));
    await rm(state, { recursive: true, force: true });
  }
});

function port(server: import("node:net").Server): number {
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a TCP listener");
  return address.port;
}
