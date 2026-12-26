import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('discover only running local worktree frontends and verify the backend before switching', { skip: process.platform !== 'darwin' }, () => {
  runCheck('infra/WorktreeFrontendsCheck.swift');
});

test('native worktree picker aligns actions in a compact footer and preserves manual entry', { skip: process.platform !== 'darwin' }, () => {
  runCheck('ui/WorktreeFrontendPickerCheck.swift', ['desktop/lifecycle/ui/WorktreeFrontendPicker.swift']);
});

function runCheck(scenario, sources = []) {
  const temp = mkdtempSync(join(tmpdir(), 'pi-make-worktree-frontend-'));
  const check = join(temp, 'check');
  try {
    execFileSync('swiftc', [
      '-swift-version', '6',
      'desktop/lifecycle/infra/WorktreeFrontends.swift',
      ...sources,
      `testing/desktop/lifecycle/${scenario}`,
      '-o', check,
    ]);
    execFileSync(check, { timeout: 15_000 });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
