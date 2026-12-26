import {
  createAgentSessionFromServices,
  createAgentSessionRuntime,
  createAgentSessionServices,
  createCodemodeExtension,
  createMcpExtension,
  createToolSearchExtension,
  getAgentDir,
  SessionManager,
  type AgentSessionRuntime,
  type CreateAgentSessionRuntimeFactory,
  type ExtensionFactory,
} from "@earendil-works/pi-coding-agent";
import { disableDeprecatedWorktreeExtension } from "./deprecated-extensions.js";
import { resolveModelOverride } from "./models.js";

export interface PiRuntimeOptions {
  sessionExtension?: ExtensionFactory;
  managedWorktrees?: boolean;
}

/** Keep service construction and model resolution outside the lifecycle-owning adapter. */
export async function createPiRuntime(cwd: string, sessionManager: SessionManager, options: PiRuntimeOptions = {}): Promise<AgentSessionRuntime> {
  const { sessionExtension, managedWorktrees } = options;
  const agentDir = getAgentDir();
  const createRuntime: CreateAgentSessionRuntimeFactory = async ({ cwd: targetCwd, sessionManager: manager, sessionStartEvent }) => {
    const services = await createAgentSessionServices({
      cwd: targetCwd,
      agentDir,
      resourceLoaderOptions: {
        ...(managedWorktrees ? { extensionsOverride: disableDeprecatedWorktreeExtension } : {}),
        extensionFactories: [createCodemodeExtension(), createToolSearchExtension(), createMcpExtension(), ...(sessionExtension ? [sessionExtension] : [])],
      },
    });
    const override = resolveModelOverride(services);
    return {
      ...(await createAgentSessionFromServices({ services, sessionManager: manager, sessionStartEvent, ...override })),
      services,
      diagnostics: services.diagnostics,
    };
  };

  return createAgentSessionRuntime(createRuntime, { cwd, agentDir, sessionManager });
}
