/** GitHub Actions runs of the scanner as /api/cron/scan sees them. */
/** A run waiting this long never started (GitHub sometimes leaves one queued for days); one running this long hung. */
export const STALE_AFTER_MS = { queued: 15 * 60_000, in_progress: 45 * 60_000 } as const;

export type Run = { id: number; created_at: string; run_started_at?: string };

/** Runs that block a new scan; stale ones do not block and are cancelled. */
export function blockingRuns(runs: Run[], status: keyof typeof STALE_AFTER_MS, now = Date.now()): { blocking: Run[]; stale: Run[] } {
  const age = (run: Run) => now - Date.parse((status === "in_progress" && run.run_started_at) || run.created_at);
  return { blocking: runs.filter((run) => age(run) < STALE_AFTER_MS[status]), stale: runs.filter((run) => age(run) >= STALE_AFTER_MS[status]) };
}
