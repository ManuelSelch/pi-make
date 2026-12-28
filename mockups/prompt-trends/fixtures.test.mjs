import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activityFor, episodesFor, findingsFor, initiallySaved, periods, projects, reviewSummary, sum } from './fixtures.ts';

const day = 86_400_000;

test('compares consecutive complete windows and excludes today', () => {
  for (const window of [periods.current, periods.previous]) {
    assert.equal((Date.parse(window.end) - Date.parse(window.start)) / day + 1, 30);
  }
  assert.equal(Date.parse(periods.current.start) - Date.parse(periods.previous.end), day);
  assert.equal(Date.parse(periods.today.date) - Date.parse(periods.current.end), day);
  const all = activityFor('all');
  assert.equal(all.current.length, 30);
  assert.equal(all.previous.length, 30);
  assert.equal(all.today, 5);
  assert.equal(all.total, sum(all.current));
  assert.equal(all.previousTotal, sum(all.previous));
});

test('scope totals and linked reply counts reconcile', () => {
  const perProject = projects.map(({ id }) => activityFor(id));
  const all = activityFor('all');
  for (const key of ['total', 'previousTotal', 'today']) {
    assert.equal(all[key], sum(perProject.map(activity => activity[key])));
  }
  for (const activity of [all, ...perProject]) {
    assert.ok(activity.matchedReplies <= activity.total);
    assert.equal(sum(activity.replyRows.map(({ counts }) => sum(counts))), activity.matchedReplies);
    assert.ok(activity.replyRows.every(({ counts }) => counts.every(n => n >= 0)));
  }
});

test('completing a scoped batch makes it reusable without counting other projects', () => {
  const baseline = episodesFor('all', initiallySaved);
  const batch = episodesFor('pi-make', initiallySaved);
  assert.equal(baseline.eligible, 11);
  assert.equal(baseline.saved.length, 8);
  assert.equal(baseline.repeated.length, 2);
  assert.deepEqual(new Set(baseline.saved.flatMap(episode => episode.finding?.kind ?? [])), new Set(['Missed requirement', 'New refinement']));
  assert.equal(batch.eligible, 3);
  assert.equal(batch.saved.length, 2);
  assert.equal(batch.pending.length, 1);
  assert.equal(batch.repeated.length, 1);

  const completed = [...initiallySaved, ...batch.pending.map(episode => episode.id)];
  const reusable = episodesFor('pi-make', completed);
  assert.equal(reusable.pending.length, 0);
  assert.equal(reusable.saved.length, 3);
  assert.equal(reusable.repeated.length, 2);
  assert.equal(episodesFor('all', completed).pending.length, 2);
});

test('summarizes only reviewed episodes and keeps new refinements out of repeated corrections', () => {
  const { saved } = episodesFor('all', initiallySaved);
  const { outcomes, patterns } = reviewSummary(saved);
  assert.equal(sum(outcomes.map(({ counts }) => sum(counts))), saved.length);
  assert.equal(sum(outcomes.map(({ counts }) => counts[0])), 4);
  assert.deepEqual(patterns.map(({ count, worktrees }) => [count, worktrees]), [[2, 2], [2, 2]]);
  assert.deepEqual(reviewSummary(episodesFor('pi-make', initiallySaved).saved).patterns, []);
});

test('browses actual findings by project, worktree and session without counting no-finding reviews', () => {
  assert.equal(findingsFor(initiallySaved, { project: 'all' }).length, 7);
  assert.deepEqual(findingsFor(initiallySaved, { project: 'studio-pilot', worktree: 'report-revision', session: 'Cost report' })
    .map(episode => episode.id), ['pdf', 'review']);
  assert.deepEqual(findingsFor(initiallySaved, { project: 'pi-make', worktree: 'project-filters' })
    .map(episode => episode.id), ['filters']);
  assert.deepEqual(findingsFor(initiallySaved, { project: 'pi-make', worktree: 'report-revision' }), []);
});
