import type { PublicUser } from '../src/types/models';
import { getDatabase } from './db/connection';
import { readSettingsSync } from './db/repositories/helpers';
import { AuthRateLimiter } from './security';

const ADMIN_OVERRIDE_TTL_MS = 2 * 60 * 1000;

let activeSessionUser: PublicUser | null = null;
let activeSessionLastActiveAt = 0;
let verifiedAdminOverride: { user: PublicUser; verifiedAt: number } | null = null;

export const loginRateLimiter = new AuthRateLimiter();
export const overrideRateLimiter = new AuthRateLimiter();

// Sets the active verified main-process user session after login.
export function setActiveSession(user: PublicUser): void {
  activeSessionUser = user;
  activeSessionLastActiveAt = Date.now();
  verifiedAdminOverride = null;
}

// Syncs updated profile details into the active main-process session if matching.
export function syncActiveSessionUser(updated: PublicUser): void {
  if (!activeSessionUser || activeSessionUser.id !== updated.id) return;
  if (!updated.isActive) {
    clearSessionState();
  } else {
    activeSessionUser = updated;
  }
}

// Records a short-lived admin override approval for sensitive actions.
export function setVerifiedAdminOverride(admin: PublicUser): void {
  verifiedAdminOverride = { user: admin, verifiedAt: Date.now() };
}

// Consumes any pending admin override approval.
export function clearAdminOverride(): void {
  verifiedAdminOverride = null;
}

// Clears all main-process session and override state.
export function clearSessionState(): void {
  activeSessionUser = null;
  activeSessionLastActiveAt = 0;
  verifiedAdminOverride = null;
}

// Returns the raw active session user without mutating activity timestamps.
export function peekActiveSession(): PublicUser | null {
  return activeSessionUser;
}

// Verifies the active main-process session against idle timeout and live SQLite status.
export function verifyActiveSession(touchActivity = true): PublicUser | null {
  if (!activeSessionUser) return null;
  const db = getDatabase();
  const settings = readSettingsSync(db);
  const timeoutMinutes = Math.max(5, settings.user.sessionTimeoutMinutes ?? 60);
  const timeoutMs = timeoutMinutes * 60 * 1000;
  if (activeSessionLastActiveAt > 0 && Date.now() - activeSessionLastActiveAt >= timeoutMs) {
    clearSessionState();
    return null;
  }

  const row = db
    .prepare(
      'SELECT id, full_name, username, email, role, is_active, last_login_at, created_at, updated_at FROM users WHERE id = ?;'
    )
    .get(activeSessionUser.id);
  if (!row || Number(row.is_active) !== 1) {
    clearSessionState();
    return null;
  }

  activeSessionUser = {
    id: String(row.id),
    fullName: String(row.full_name),
    username: String(row.username),
    email: String(row.email),
    role: row.role === 'admin' ? 'admin' : 'user',
    isActive: true,
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
  if (touchActivity) {
    activeSessionLastActiveAt = Date.now();
  }
  return activeSessionUser;
}

// Requires any authenticated active user session.
export function requireSessionUser(): PublicUser {
  const actor = verifyActiveSession(true);
  if (!actor) {
    throw new Error('Authentication required. Please sign in again.');
  }
  return actor;
}

// Requires an authenticated active admin session.
export function requireAdminSession(): PublicUser {
  const actor = requireSessionUser();
  if (actor.role !== 'admin') {
    throw new Error('Admin privileges are required for this action.');
  }
  return actor;
}

// Verifies that a cached admin override user is still active with admin privileges in SQLite.
function verifyFreshAdminOverrideUser(): PublicUser | null {
  if (
    !verifiedAdminOverride ||
    Date.now() - verifiedAdminOverride.verifiedAt > ADMIN_OVERRIDE_TTL_MS
  ) {
    verifiedAdminOverride = null;
    return null;
  }
  const db = getDatabase();
  const row = db
    .prepare(
      'SELECT id, full_name, username, email, role, is_active, last_login_at, created_at, updated_at FROM users WHERE id = ?;'
    )
    .get(verifiedAdminOverride.user.id);
  if (!row || Number(row.is_active) !== 1 || row.role !== 'admin') {
    verifiedAdminOverride = null;
    return null;
  }
  verifiedAdminOverride = {
    verifiedAt: verifiedAdminOverride.verifiedAt,
    user: {
      id: String(row.id),
      fullName: String(row.full_name),
      username: String(row.username),
      email: String(row.email),
      role: 'admin',
      isActive: true,
      lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    },
  };
  return verifiedAdminOverride.user;
}

// Requires both an active admin session and a fresh override verification within TTL.
export function requireFreshAdminAuthorization(): PublicUser {
  requireAdminSession();
  const approved = verifyFreshAdminOverrideUser();
  if (!approved) {
    throw new Error('Recent admin password or override PIN verification is required.');
  }
  return approved;
}

// Authorizes an action for an admin session or a cashier holding a fresh admin override.
export function requireAdminOrOverride(requestedAdmin?: PublicUser): PublicUser {
  const session = requireSessionUser();
  if (session.role === 'admin') return session;

  const approved = verifyFreshAdminOverrideUser();
  if (approved && (!requestedAdmin || approved.id === requestedAdmin.id)) {
    verifiedAdminOverride = null;
    return approved;
  }

  throw new Error('Verified admin authorization is required for this action.');
}
