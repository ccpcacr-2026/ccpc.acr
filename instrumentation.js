// Starts the phone-alert sender once when the portal's server boots (lib/push-dispatcher.mjs).
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) return;
  const { startPushDispatcher } = await import('./lib/push-dispatcher.mjs');
  startPushDispatcher();
}
