import { createFactoryPlugin, type FactoryServices } from "../host/index.js";
export function createPlugin(services: FactoryServices) { return createFactoryPlugin(services); }
