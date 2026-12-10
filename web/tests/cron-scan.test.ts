import { test } from "node:test";
import assert from "node:assert/strict";
import { blockingRuns } from "../lib/github-runs";

const now = Date.parse("2026-12-10T12:00:00Z");
const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();

test("a run stuck in the queue for days no longer blocks new scans", () => {
  const { blocking, stale } = blockingRuns([{ id: 1, created_at: at(3 * 24 * 60) }, { id: 2, created_at: at(4) }], "queued", now);
  assert.deepEqual(blocking.map((run) => run.id), [2]);
  assert.deepEqual(stale.map((run) => run.id), [1]);
});

test("a running scan blocks until it is clearly hung", () => {
  assert.equal(blockingRuns([{ id: 3, created_at: at(200), run_started_at: at(10) }], "in_progress", now).blocking.length, 1);
  assert.equal(blockingRuns([{ id: 4, created_at: at(200), run_started_at: at(60) }], "in_progress", now).stale.length, 1);
});
