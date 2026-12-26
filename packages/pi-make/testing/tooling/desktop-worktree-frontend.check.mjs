import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('discover only running local worktree frontends and verify the backend before switching', { skip: process.platform !== 'darwin' }, () => {
  const temp = mkdtempSync(join(tmpdir(), 'pi-make-worktree-frontend-'));
  const check = join(temp, 'check');
  try {
    execFileSync('swiftc', [
      '-swift-version', '6',
      'desktop/lifecycle/infra/WorktreeFrontends.swift',
      'testing/desktop/lifecycle/infra/WorktreeFrontendsCheck.swift',
      '-o', check,
    ]);
    execFileSync(check, { timeout: 15_000 });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
