import "server-only";
import { Jobs } from "@/server/jobs/model";
import { RateLimits } from "@/server/rate-limit";

/**
 * Every model accessor in the application. Used by `npm run db:sync-indexes` (and tests)
 * to create/drop indexes explicitly, because autoIndex is off in production.
 * Add each new module's models here.
 */
export const ALL_MODELS = [Jobs, RateLimits] as const;
