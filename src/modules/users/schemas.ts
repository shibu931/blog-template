import { z } from "zod";

export const USER_STATUSES = ["active", "suspended"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/**
 * Input schemas shared by client forms and server actions. Pure (no server imports).
 */
export const RESERVED_USERNAMES = new Set([
  "admin",
  "administrator",
  "root",
  "system",
  "support",
  "help",
  "api",
  "auth",
  "account",
  "settings",
  "moderator",
  "staff",
  "official",
  "null",
  "undefined",
  "me",
  "content",
  "author",
  "category",
  "tag",
  "search",
  "sign-in",
  "sign-up",
  "login",
  "logout",
]);

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "Email is too long.")
  .pipe(z.email("Enter a valid email address."));

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Username must be at least 3 characters.")
  .max(30, "Username must be at most 30 characters.")
  .regex(/^[a-z0-9](?:[a-z0-9_]*[a-z0-9])?$/, "Use letters, numbers and underscores (not at the start or end).")
  .refine((u) => !RESERVED_USERNAMES.has(u), "This username is not available.");

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, "Enter your name.")
  .max(80, "Name must be at most 80 characters.")
  .regex(/^[^<>\u0000-\u001f]*$/, "Name contains invalid characters.");

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `Password must be at least ${PASSWORD_MIN} characters.`)
  .max(PASSWORD_MAX, `Password must be at most ${PASSWORD_MAX} characters.`)
  .refine((p) => new Set(p).size >= 4, "Password is too repetitive.");

/** Rejects passwords containing the account's own identifiers. */
export function passwordNotPersonal(password: string, identifiers: string[]): boolean {
  const lower = password.toLowerCase();
  return identifiers.filter((i) => i.length >= 3).every((i) => !lower.includes(i.toLowerCase()));
}

export const signUpSchema = z
  .object({
    name: displayNameSchema,
    username: usernameSchema,
    email: emailSchema,
    password: passwordSchema,
    /** Honeypot: hidden from humans; bots tend to fill every field. */
    website: z.string().max(0).optional().default(""),
  })
  .refine((v) => passwordNotPersonal(v.password, [v.username, v.email.split("@")[0] ?? ""]), {
    path: ["password"],
    message: "Password must not contain your username or email.",
  });
export type SignUpInput = z.input<typeof signUpSchema>;

export const signInSchema = z.object({
  identifier: z.string().trim().toLowerCase().min(1, "Enter your email or username.").max(254),
  password: z.string().min(1, "Enter your password.").max(PASSWORD_MAX),
});
export type SignInInput = z.input<typeof signInSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password.").max(PASSWORD_MAX),
    newPassword: passwordSchema,
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    path: ["newPassword"],
    message: "New password must be different from the current one.",
  });
export type ChangePasswordInput = z.input<typeof changePasswordSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, "This reset link is invalid."),
  newPassword: passwordSchema,
});
export type ResetPasswordInput = z.input<typeof resetPasswordSchema>;

export const objectIdSchema = z.string().regex(/^[a-f0-9]{24}$/, "Invalid id.");

export const EDITOR_MODES = ["simple", "advanced"] as const;
export type EditorModePreference = (typeof EDITOR_MODES)[number];
export const setEditorModeSchema = z.object({ mode: z.enum(EDITOR_MODES) });

export const updateProfileSchema = z.object({ name: displayNameSchema });
export type UpdateProfileInput = z.input<typeof updateProfileSchema>;

export const changeRoleSchema = z.object({
  userId: objectIdSchema,
  roleKey: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
});

export const suspendUserSchema = z.object({
  userId: objectIdSchema,
  reason: z.string().trim().min(3, "Give a reason.").max(500),
  until: z.coerce.date().optional(),
});
