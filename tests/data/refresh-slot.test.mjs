import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decide, slotWindow } from '../../scripts/refresh-slot.mjs';

const run = (iso, conclusion, id = 1) => ({
  databaseId: id,
  createdAt: iso,
  conclusion,
  htmlUrl: `https://example.test/runs/${id}`,
});

test('09:51 Tbilisi is the morning slot and 23:33 is the evening slot', () => {
  const morning = slotWindow('2026-12-08T05:51:06Z');
  assert.equal(morning.name, 'morning');
  assert.equal(morning.label, '10:00 Asia/Tbilisi');
  assert.equal(new Date(morning.start).toISOString(), '2026-12-08T05:00:00.000Z');

  const evening = slotWindow('2026-12-09T19:33:19Z');
  assert.equal(evening.name, 'evening');
  assert.equal(evening.label, '22:00 Asia/Tbilisi');
  assert.equal(new Date(evening.start).toISOString(), '2026-12-09T17:00:00.000Z');
});

test('a delayed evening run after midnight still belongs to the 22:00 slot', () => {
  const window = slotWindow('2026-12-10T02:58:08Z');
  assert.equal(window.name, 'evening');
  assert.equal(new Date(window.start).toISOString(), '2026-12-09T17:00:00.000Z');
});

test('a backup skips when this slot already succeeded', () => {
  const decision = decide(
    [run('2026-12-10T05:51:00Z', 'success', 10)],
    '2026-12-10T06:20:00Z',
    11,
  );
  assert.equal(decision.skip, true);
  assert.match(decision.note, /Skipped/);
  assert.match(decision.note, /10:00 Asia\/Tbilisi/);
});

test('a failed earlier run does not satisfy the slot', () => {
  const decision = decide(
    [run('2026-12-10T06:05:00Z', 'failure', 10)],
    '2026-12-10T06:45:00Z',
    11,
  );
  assert.equal(decision.skip, false);
  assert.match(decision.note, /Running the 10:00/);
});

test('the previous slot does not suppress this one', () => {
  const decision = decide(
    [run('2026-12-09T19:33:00Z', 'success', 9)],
    '2026-12-10T06:00:00Z',
    10,
  );
  assert.equal(decision.skip, false);
});

test('the current run is not treated as an earlier success', () => {
  const decision = decide(
    [run('2026-12-10T06:00:00Z', 'success', 10)],
    '2026-12-10T06:00:30Z',
    10,
  );
  assert.equal(decision.skip, false);
});

test('the workflow has backup slots, a concurrency group, and reads the status back', () => {
  const yml = readFileSync(new URL('../../.github/workflows/refresh-inventory.yml', import.meta.url), 'utf8');
  const crons = yml.split('\n').filter((line) => line.includes('cron:'));
  assert.deepEqual(crons.map((line) => line.trim()), [
    "- cron: '0 6,18 * * 1-6'    # 10:00 and 22:00 Asia/Tbilisi",
    "- cron: '20 6,18 * * 1-6'   # backup, 20 minutes later",
    "- cron: '45 6,18 * * 1-6'   # backup, 45 minutes later",
    "- cron: '0 8,20 * * 1-6'    # backup, 12:00 and 00:00 Asia/Tbilisi",
  ]);
  assert.match(yml, /group: refresh-inventory/);
  assert.match(yml, /cancel-in-progress: false/);
  assert.doesNotMatch(yml, /--jq '\.sha'/);

  const publish = readFileSync(new URL('../../scripts/refresh-publish.sh', import.meta.url), 'utf8');
  assert.match(publish, /commits\/\$\{EXPECTED_SHA\}\/statuses/);
  assert.match(publish, /\.merged/);
  assert.doesNotMatch(publish, /--jq '\.sha'/);
  assert.match(publish, /public\/data\/apartments\.json/);

  const smoke = readFileSync(new URL('../../.github/workflows/pr-smoke.yml', import.meta.url), 'utf8');
  assert.match(smoke, /workflow_call:/);
  assert.match(smoke, /inputs\.sha/);
});
