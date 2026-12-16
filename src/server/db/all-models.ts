import "server-only";
import { AuditLogs } from "@/modules/audit";
import { LoginAttempts, ResetTokens } from "@/modules/auth";
import { Notifications } from "@/modules/notifications";
import { Permissions, Roles } from "@/modules/rbac";
import { Sessions } from "@/modules/sessions";
import { WebsiteSettings } from "@/modules/settings";
import { Users } from "@/modules/users";
import { Jobs } from "@/server/jobs/model";
import { RateLimits } from "@/server/rate-limit";

/**
 * Every model accessor in the application. Used by `npm run db:sync-indexes` (and tests)
 * to create/drop indexes explicitly, because autoIndex is off in production.
 * Add each new module's models here.
 */
export const ALL_MODELS = [
  Jobs,
  RateLimits,
  Roles,
  Permissions,
  Users,
  Sessions,
  LoginAttempts,
  ResetTokens,
  AuditLogs,
  WebsiteSettings,
  Notifications,
] as const;
