import assert from "node:assert/strict";
const host = await import("@manuelselch/pi-plugin-software-factory/host");
const web = await import("@manuelselch/pi-plugin-software-factory/web");
assert.equal(host.factoryContract.id, "software-factory");
assert.equal(typeof host.createFactoryPlugin, "function");
assert.equal(web.factoryPlugin.id, "software-factory");
assert.equal("createFactoryPlugin" in web, false);
assert.deepEqual(Object.keys(host.factoryContract.methods), ["board", "session-run", "home-board", "repository-settings", "settings", "configure", "remove-repository", "reload-queue", "retry-checks", "cancel-run", "remove-run", "restart-run", "review", "approve", "request-changes"]);
console.log("Verified Software Factory host, web and board contract.");
