export type WorkspaceRole = "TOURIST" | "GUIDE" | "ADMIN";
export type WorkspaceAuthStatus = "restoring" | "ready" | "error";
export type WorkspaceCrossTabStatus = "idle" | "syncing" | "error";
export type WorkspaceAccessState = "loading" | "retry" | "allowed" | "denied";

export function resolveWorkspaceAccess(
  requiredRole: WorkspaceRole,
  currentRole: WorkspaceRole | null,
  authStatus: WorkspaceAuthStatus,
  crossTabStatus: WorkspaceCrossTabStatus,
): WorkspaceAccessState {
  if (authStatus === "restoring" || crossTabStatus === "syncing") return "loading";
  if (authStatus === "error" || crossTabStatus === "error") return "retry";
  return currentRole === requiredRole ? "allowed" : "denied";
}
