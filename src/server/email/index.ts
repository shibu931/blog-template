import "server-only";
import { env } from "@/env";
import { logger } from "@/server/log/logger";

/**
 * Email adapter.
 *
 * Phase 1: interface + console driver (logs recipient and subject, never the body, which
 * may contain links with tokens). Real providers (Resend/SMTP) arrive with notifications
 * in Phase 8. Account emails are unverified (decision D2), so account-notification email
 * is opt-in per user.
 */
export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailAdapter {
  send(message: EmailMessage): Promise<void>;
}

export const consoleEmail: EmailAdapter = {
  async send(message) {
    logger.info({ to: maskEmail(message.to), subject: message.subject }, "email (console driver, not sent)");
  },
};

export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 1)}***@${domain}`;
}

export function email(): EmailAdapter {
  switch (env().EMAIL_DRIVER) {
    case "console":
      return consoleEmail;
  }
}
