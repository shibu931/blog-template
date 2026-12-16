import { closeAllConnections } from "@/server/db/connections";

/** Parse `--key value` / `--flag` arguments. */
export function parseArgs(argv: string[] = process.argv.slice(2)): Record<string, string | true> {
  const out: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      out[key] = next;
      i++;
    } else {
      out[key] = true;
    }
  }
  return out;
}

/** Run a script body, close DB connections, and exit non-zero on failure. */
export function run(main: () => Promise<void>): void {
  main()
    .then(() => closeAllConnections())
    .catch(async (err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      await closeAllConnections();
      process.exit(1);
    });
}
