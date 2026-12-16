/** Client-safe exports of the rbac module (no server imports). */
export { PERMISSIONS, ALL_PERMISSIONS, isPermission, type Permission } from "./permissions";
export { can, canAll, type Actor } from "./actor";
