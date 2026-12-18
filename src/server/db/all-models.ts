import "server-only";
import { AuditLogs } from "@/modules/audit";
import { LoginAttempts, ResetTokens } from "@/modules/auth";
import { Authors } from "@/modules/authors";
import { Follows } from "@/modules/follows";
import { Categories } from "@/modules/categories";
import { Notifications } from "@/modules/notifications";
import { PostAutosaves, PostRevisions, Posts } from "@/modules/posts";
import { Permissions, Roles } from "@/modules/rbac";
import { Redirects } from "@/modules/redirects";
import { ImportRecords, ImportSources } from "@/modules/importer";
import { SeoLinkChecks } from "@/modules/seo";
import { Sessions } from "@/modules/sessions";
import { WebsiteSettings } from "@/modules/settings";
import { Tags } from "@/modules/tags";
import { Themes } from "@/modules/themes";
import { Users } from "@/modules/users";
import { Jobs } from "@/server/jobs/model";
import { RateLimits } from "@/server/rate-limit";
import { StorageBlobs } from "@/server/storage/mongo-model";
import { Media } from "@/modules/media";
import { Reactions } from "@/modules/reactions";
import { Comments } from "@/modules/comments";
import {
  ContentFingerprints,
  ContentParagraphs,
  ModerationActions,
  ModerationReports,
  SpamDetections,
} from "@/modules/moderation";
import { AnalyticsAggregates, AnalyticsEvents, AnalyticsSessions } from "@/modules/analytics";
import { ContactMessages } from "@/modules/messages";
import { PageRevisions, Pages } from "@/modules/pages";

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
  Authors,
  Categories,
  Tags,
  Redirects,
  Posts,
  PostRevisions,
  PostAutosaves,
  Follows,
  Themes,
  StorageBlobs,
  Media,
  Reactions,
  Comments,
  AnalyticsEvents,
  AnalyticsSessions,
  AnalyticsAggregates,
  SpamDetections,
  ContentFingerprints,
  ContentParagraphs,
  ModerationReports,
  ModerationActions,
  SeoLinkChecks,
  ImportSources,
  ImportRecords,
  Pages,
  PageRevisions,
  ContactMessages,
] as const;
