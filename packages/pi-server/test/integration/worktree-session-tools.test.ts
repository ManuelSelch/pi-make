import { afterEach, beforeEach, it } from "vitest";
import { WorktreeSessionDriver } from "../infra/worktree-session-driver.js";

let driver: WorktreeSessionDriver;
beforeEach(async () => {
  driver = new WorktreeSessionDriver();
  await driver.open();
});
afterEach(async () => { await driver.dispose(); });

it("continues the planning conversation in an existing worktree", async () => {
  await driver.discussFeature();
  await driver.requestSessionMove();

  await driver.shouldContinuePlanningInWorktree();
});

it("starts the requested review workflow in a separate worktree session", async () => {
  await driver.discussFeature();
  await driver.requestPrReview();

  await driver.shouldRunSeparatePrReview();
});

it("rejects a folder that is not a linked worktree before asking for approval", async () => {
  await driver.requestInvalidSessionMove();

  driver.shouldRejectNonWorktreeDestination();
});

it("withdraws a move even while its confirmation is open", async () => {
  await driver.disableWorktreesDuringMove();

  await driver.shouldStayInPlanningSession();
});

it("revokes stale tools and refreshes managed commands and tools on session reload", async () => {
  driver.shouldOfferWorktreeTools(true);

  await driver.setWorktreesEnabled(false);
  await driver.callStaleMoveTool();

  await driver.shouldRejectMove("Plugin worktrees is no longer active.");
  await driver.shouldStayInPlanningSession();
  await driver.reloadPlanningSession("reload-disabled");
  driver.shouldOfferWorktreeTools(false);

  await driver.setWorktreesEnabled(true);
  await driver.reloadPlanningSession("reload-enabled");
  driver.shouldOfferWorktreeTools(true);
});

it("offers only the worktree subcommands without dedicated app actions", async () => {
  await driver.shouldCompleteWorktreeSubcommands(["cleanup", "list", "prune", "update"]);
});

it.each([true, false])("cleans up a merged checkout only after review is confirmed (%s)", async confirmed => {
  const selector = await driver.openCleanup();
  const approval = await driver.reviewCleanup(selector);
  await driver.shouldKeepWorktree(true, true);

  await driver.finishCleanup(approval, confirmed);

  if (confirmed) await driver.shouldFinishCleanup();
  else await driver.shouldKeepWorktree(true, true);
});

it("runs a prompt in the same session while approved cleanup is still deleting", async () => {
  const deletion = await driver.pauseWorktreeDeletion();
  const selector = await driver.openCleanup();
  const approval = await driver.reviewCleanup(selector);

  try {
    const confirmed = driver.finishCleanup(approval, true);
    await Promise.all([confirmed, deletion.started.then(() => driver.shouldChatDuringCleanup())]);
    await driver.shouldRejectDuplicateCleanup();
  } finally { deletion.release(); }

  await driver.shouldFinishCleanup();
});

it("skips a cleanup target that gained an open session during confirmation", async () => {
  const selector = await driver.openCleanup();
  const approval = await driver.reviewCleanup(selector);

  await driver.openSessionInCleanupTarget();
  await driver.finishCleanup(approval, true);

  await driver.shouldSkipWorktreeWithOpenSession();
});

it("keeps the checkout if the plugin is disabled while cleanup awaits confirmation", async () => {
  const selector = await driver.openCleanup();
  const approval = await driver.reviewCleanup(selector);

  await driver.setWorktreesEnabled(false);
  await driver.finishCleanup(approval, true);

  await driver.shouldKeepWorktree(true, true);
});
