/**
 * Runs once when a server instance starts. Validates the environment so a misconfigured
 * deployment fails at boot rather than on the first request. Skipped during
 * `next build`, so the app can be built without production secrets.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { env } = await import("./env");
  env();
}
