import { expect, test } from "../infra/e2e/fixtures.js";
import { PiChatBrowserDriver } from "../infra/e2e/pi-chat-browser-driver.js";

const branch = `feature/${"long-worktree-label-".repeat(8)}end`;
const title = "Check long Home labels";

test("Home wraps solo worktree labels and leads with session titles for shared worktrees", async ({ page }) => {
  const app = await PiChatBrowserDriver.start(page, {
    projectName: "long-home-labels", repositoryName: "home-labels-repo", projectBranch: branch, linkedWorktree: true,
  });
  try {
    await app.browser.setViewport(390, 844);
    await app.sessions.create({ responses: [{ prompt: title, reply: "Done" }] });
    await app.chat.sendPrompt(title);
    await app.chat.shouldShowAssistantReply("Done");
    await app.inbox.goHome();

    const ready = page.getByRole("region", { name: "Session activity" }).getByRole("region", { name: "Ready" });
    const open = ready.getByRole("button", { name: `Open ${title}`, exact: true });
    const label = open.getByText(branch, { exact: true });
    await expect(label).toBeVisible();
    await expect.poll(() => label.evaluate(element => {
      const { right, top, height } = element.getBoundingClientRect();
      const lineHeight = parseFloat(getComputedStyle(element).lineHeight);
      const button = element.closest("button")!;
      const dot = button.querySelector('[role="img"]')!.getBoundingClientRect();
      return {
        clipped: element.scrollHeight > element.clientHeight,
        lines: height / lineHeight,
        insideButton: right <= button.getBoundingClientRect().right,
        dotCentered: Math.abs(dot.top + dot.height / 2 - (top + lineHeight / 2)) < 1,
      };
    })).toEqual({ clipped: true, lines: 2, insideButton: true, dotCentered: true });

    await open.hover();
    await expect(page.getByRole("tooltip")).toHaveText(branch);
    await ready.getByRole("heading").hover();
    await expect(page.getByRole("tooltip")).toBeHidden();
    await open.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(open).toBeFocused();
    await expect(page.getByRole("tooltip")).toHaveText(branch);
    await expect(ready.getByText(/^(just now|\d+[mhd])$/)).toBeVisible();
    await expect(ready.getByRole("button", { name: `Archive ${title}` })).toBeVisible();

    const sibling = "Review the same worktree";
    await app.sessions.create({ responses: [{ prompt: sibling, reply: "Reviewed" }] });
    await app.chat.sendPrompt(sibling);
    await app.chat.shouldShowAssistantReply("Reviewed");
    await app.inbox.goHome();

    for (const width of [390, 1440]) {
      await app.browser.setViewport(width, 844);
      for (const currentTitle of [title, sibling]) {
        const row = ready.getByRole("button", { name: `Open ${currentTitle}`, exact: true });
        const primary = row.locator("strong", { hasText: currentTitle });
        const context = row.getByText(`home-labels-repo / ${branch}`, { exact: true });
        await expect(primary).toBeVisible();
        await expect(context).toBeVisible();
        expect((await primary.boundingBox())!.y).toBeLessThan((await context.boundingBox())!.y);
      }
    }
  } finally {
    await app.dispose();
  }
});
