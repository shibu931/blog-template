export {
  ensureAuthorForUser,
  getAuthorByUserId,
  getAuthorsByIds,
  listAuthorSummaries,
  getOwnAuthorProfile,
  updateOwnAuthorProfile,
  updateAuthorAsAdmin,
  setAuthorVerified,
  adjustFollowerCount,
  getActiveAuthor,
  toProfileDTO,
  getPublicAuthorBySlug,
  getPublicAuthorsByIds,
  type PublicAuthorDTO,
  type AuthorSummary,
} from "./service";
export { listAuthorsForAdmin, getAuthorForAdmin, type AuthorListQuery } from "./queries";
export { Authors } from "./model";
export * from "./shared";
