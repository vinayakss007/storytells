/**
 * Next.js calls register() once when a server instance starts. Start the background job
 * supervisor here so autopilot writing continues without any browser tab or user action.
 *
 * Set STORYLOOM_INLINE_WORKER=0 when running a dedicated `npm run worker` process
 * (for example in the always-on Docker deployment) so only one process runs jobs.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startJobSupervisor } = await import('./lib/jobs/runner');
    startJobSupervisor();
  }
}
