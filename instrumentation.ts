/**
 * Next.js calls register() once when a server instance starts. Start the background job
 * supervisor here so autopilot writing continues without any browser tab or user action.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startJobSupervisor } = await import('./lib/jobs/runner');
    startJobSupervisor();
  }
}
