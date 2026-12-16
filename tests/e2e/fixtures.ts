/** Shared e2e constants. No imports: also loaded by start-server.ts outside Playwright. */
export const PASSWORD = "violet-orbit-canyon";

/** Seeded by start-server.ts into the throwaway in-memory database. Not a real account. */
export const E2E_ADMIN = {
  name: "E2E Admin",
  username: "e2eadmin",
  email: "e2e-admin@example.com",
  password: PASSWORD,
};

/** Content workflow accounts (same throwaway database, test-only). */
export const E2E_AUTHOR = {
  name: "Erin Author",
  username: "e2eauthor",
  email: "e2e-author@example.com",
  password: PASSWORD,
};
export const E2E_AUTHOR_2 = {
  name: "Otto Author",
  username: "e2eauthor2",
  email: "e2e-author2@example.com",
  password: PASSWORD,
};
export const E2E_MODERATOR = {
  name: "Mia Moderator",
  username: "e2emod",
  email: "e2e-mod@example.com",
  password: PASSWORD,
};
