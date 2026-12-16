import { contentDb, analyticsDb } from "@/server/db/connections";
import { ALL_MODELS } from "@/server/db/all-models";

/** Drop both test databases and rebuild indexes (unique/TTL/partial indexes matter in tests). */
export async function resetDatabases(): Promise<void> {
  for (const conn of [contentDb(), analyticsDb()]) {
    await conn.asPromise();
    await conn.dropDatabase();
  }
  for (const accessor of ALL_MODELS) {
    await accessor().syncIndexes();
  }
}
