/** Shared e2e constants. No imports: also loaded by start-server.ts outside Playwright. */
export const PASSWORD = "violet-orbit-canyon";

/** Seeded by start-server.ts into the throwaway in-memory database. Not a real account. */
export const E2E_ADMIN = {
  name: "E2E Admin",
  username: "e2eadmin",
  email: "e2e-admin@example.com",
  password: PASSWORD,
};
