import "server-only";
import type { Schema } from "mongoose";
import { getConnection, type DbName } from "./connections";

/**
 * Define a model bound to one of the two databases, lazily.
 *
 * Returns an accessor (`Jobs()`), not a Model, so that importing a model file never
 * opens a database connection: `next build` and type-only imports stay side-effect
 * free. The model is compiled once per connection and reused (HMR-safe). The model
 * type is inferred from the schema exactly as `connection.model()` would infer it.
 *
 * Usage:
 *   export const Jobs = defineModel("content", "Job", jobSchema, "jobs");
 *   await Jobs().findOne({ ... });
 */
export function defineModel<TSchema extends Schema>(db: DbName, name: string, schema: TSchema, collection?: string) {
  return () => {
    const conn = getConnection(db);
    const compile = () => conn.model(name, schema, collection);
    return (conn.models[name] as ReturnType<typeof compile> | undefined) ?? compile();
  };
}
