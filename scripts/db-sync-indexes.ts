/**
 * Create missing indexes and drop indexes no longer declared in schemas.
 *
 * Run against a database after deploying schema changes:
 *   npm run db:sync-indexes            (uses .env.local / environment)
 *
 * Drops are reported before they happen; pass --no-drop to only create.
 */
import { ALL_MODELS } from "@/server/db/all-models";
import { closeAllConnections } from "@/server/db/connections";

async function main(): Promise<void> {
  const noDrop = process.argv.includes("--no-drop");
  for (const accessor of ALL_MODELS) {
    const model = accessor();
    if (noDrop) {
      await model.createIndexes();
      console.log(`${model.modelName}: indexes created`);
    } else {
      const dropped = await model.syncIndexes();
      console.log(`${model.modelName}: synced${dropped.length ? `, dropped ${dropped.join(", ")}` : ""}`);
    }
  }
}

main()
  .then(() => closeAllConnections())
  .catch(async (err: unknown) => {
    console.error(err);
    await closeAllConnections();
    process.exit(1);
  });
