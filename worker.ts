/**
 * Dedicated background worker for always-on deployments.
 *
 * Runs the job supervisor in its own process so auto-write tasks keep going even while
 * the Next.js web server restarts, rebuilds, or is redeployed. Runs are persisted in
 * SQLite, and job ownership uses a heartbeat lease, so web and worker processes can
 * safely share one database file.
 *
 * Usage:
 *   npm run worker                       # one process next to `npm run start`
 *   STORYLOOM_INLINE_WORKER=0 npm start   # web process without the inline worker
 */
process.env.STORYLOOM_ROLE = 'worker';

async function main(): Promise<void> {
  const { startJobSupervisor } = await import('./lib/jobs/runner');
  startJobSupervisor();

  // Keep the process alive. The runner's SIGTERM/SIGINT hook pauses active jobs and
  // aborts in-flight model calls; clearing this timer lets the process exit after
  // the current chapter has unwound and rolled back.
  const keepAlive = setInterval(() => {}, 60_000);
  const stop = () => clearInterval(keepAlive);
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

main().catch((error) => {
  console.error('[worker] failed to start:', error);
  process.exit(1);
});
