import { expect, test, vi } from "vitest";
import { createPiServer, type ServerPluginServices } from "../../../../src/index.js";
import { FakeRuntimeAdapter } from "../../../infra/fake-runtime-adapter.js";
import { v2Socket } from "../../../infra/v2-socket.js";

test.each([false, true])("aborting a host-originated turn (hidden=%s) leaves its session open", async hidden => {
  const runtime = new FakeRuntimeAdapter();
  let finishTurn!: () => void;
  const turn = new Promise<void>(resolve => { finishTurn = resolve; });
  const prompt = vi.spyOn(runtime, "prompt").mockReturnValueOnce(turn);
  const abort = vi.spyOn(runtime, "abort").mockImplementation(async () => { finishTurn(); });
  let services!: ServerPluginServices;
  const server = await createPiServer({ runtime, plugins: available => { services = available; return []; } });
  try {
    await new Promise<void>(resolve => server.httpServer.listen(0, "127.0.0.1", resolve));
    const client = await v2Socket(server);
    const { snapshots: [session] } = await client.initialize();
    const id = session!.sessionId;
    await expect(services.runSessionTurn(id, "Do not start", AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    expect(prompt).not.toHaveBeenCalled();
    const controller = new AbortController();
    const running = services.runSessionTurn(id, "Work on this run", controller.signal, hidden);
    if (hidden) expect(prompt).toHaveBeenCalledExactlyOnceWith("Work on this run", [], undefined, "hidden");
    else expect(prompt).toHaveBeenCalledExactlyOnceWith("Work on this run");
    controller.abort();
    await running;
    expect(abort).toHaveBeenCalledTimes(1);
    await expect(services.getSession(id)).resolves.toMatchObject({ status: "idle" });
    await expect(services.runSessionTurn(id, "Inspect the session")).resolves.toBeUndefined();
    expect(prompt).toHaveBeenCalledTimes(2);
  } finally { finishTurn(); await server.close(); }
});
