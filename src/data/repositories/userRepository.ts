import type { PublicUser, User } from '@/types/models';
import type { CreateUserInput, UpdateUserInput, UserRepository } from '@/types/repositories';
import { demoHashSecret } from '@/data/seed';
import { localStoreEngine } from '@/data/storage';
import { generateId } from '@/lib/utils';

// Strips secret credential hashes before returning a user to the UI layer.
function toPublicUser(user: User): PublicUser {
  const { passwordDemoHash: _p, overridePinDemoHash: _pin, ...pub } = user;
  return pub;
}

export const userRepository: UserRepository = {
  async getAll(search?: string): Promise<PublicUser[]> {
    const db = localStoreEngine.load();
    let list = db.users.map(toPublicUser);
    if (search?.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (u) =>
          u.fullName.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.role.toLowerCase().includes(q)
      );
    }
    return list.sort((a, b) => a.fullName.localeCompare(b.fullName));
  },

  async getById(id: string): Promise<PublicUser | null> {
    const db = localStoreEngine.load();
    const user = db.users.find((u) => u.id === id);
    return user ? toPublicUser(user) : null;
  },

  async authenticate(usernameOrEmail: string, password: string): Promise<PublicUser | null> {
    const identifier = usernameOrEmail.trim().toLowerCase();
    const digest = demoHashSecret(password);
    return localStoreEngine.runTransaction((draft) => {
      const user = draft.users.find(
        (u) =>
          u.username.toLowerCase() === identifier || u.email.toLowerCase() === identifier
      );
      if (!user || !user.isActive || user.passwordDemoHash !== digest) {
        return null;
      }
      const now = new Date().toISOString();
      user.lastLoginAt = now;
      draft.activityLogs.unshift({
        id: generateId('log'),
        userId: user.id,
        userName: user.fullName,
        userRole: user.role,
        action: 'login',
        description: `Signed in as ${user.role} (${user.username})`,
        referenceId: user.id,
        createdAt: now,
      });
      return toPublicUser(user);
    });
  },

  async isUsingDefaultAdminPassword(): Promise<boolean> {
    const db = localStoreEngine.load();
    const admin = db.users.find((u) => u.isActive && u.username.toLowerCase() === 'admin');
    if (!admin) return false;
    return admin.passwordDemoHash === demoHashSecret('admin123');
  },

  async verifyAdminAuthorization(
    usernameOrEmail: string,
    passwordOrPin: string
  ): Promise<PublicUser | null> {
    const db = localStoreEngine.load();
    const identifier = usernameOrEmail.trim().toLowerCase();
    const digest = demoHashSecret(passwordOrPin);
    const admin = db.users.find(
      (u) =>
        u.isActive &&
        u.role === 'admin' &&
        (u.username.toLowerCase() === identifier || u.email.toLowerCase() === identifier) &&
        (u.passwordDemoHash === digest || u.overridePinDemoHash === digest)
    );
    return admin ? toPublicUser(admin) : null;
  },

  async create(input: CreateUserInput, actor: PublicUser): Promise<PublicUser> {
    return localStoreEngine.runTransaction((draft) => {
      const username = input.username.trim().toLowerCase();
      const email = input.email.trim().toLowerCase();
      const fullName = input.fullName.trim();
      if (!fullName || !username || !email) {
        throw new Error('Full name, username, and email are required.');
      }
      if (input.password.length < 6) {
        throw new Error('Password must be at least 6 characters.');
      }
      if (draft.users.some((u) => u.username.toLowerCase() === username)) {
        throw new Error(`Username "${username}" is already taken.`);
      }
      if (draft.users.some((u) => u.email.toLowerCase() === email)) {
        throw new Error(`Email "${email}" is already registered.`);
      }

      const trimmedPin = input.overridePin?.trim() ?? '';
      if (trimmedPin) {
        if (input.role !== 'admin') {
          throw new Error('Only admin accounts can have an override PIN.');
        }
        if (!/^\d{4,6}$/.test(trimmedPin)) {
          throw new Error('Override PIN must be 4 to 6 digits.');
        }
      }

      const now = new Date().toISOString();
      const user: User = {
        id: generateId('usr'),
        fullName,
        username,
        email,
        role: input.role,
        isActive: true,
        passwordDemoHash: demoHashSecret(input.password),
        overridePinDemoHash: trimmedPin ? demoHashSecret(trimmedPin) : undefined,
        lastLoginAt: null,
        createdAt: now,
        updatedAt: now,
      };
      draft.users.push(user);
      draft.activityLogs.unshift({
        id: generateId('log'),
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'user_creation',
        description: `Created ${user.role} account "${user.username}" (${user.fullName})`,
        referenceId: user.id,
        createdAt: now,
      });
      return toPublicUser(user);
    });
  },

  async update(id: string, input: UpdateUserInput, actor: PublicUser): Promise<PublicUser> {
    return localStoreEngine.runTransaction((draft) => {
      const user = draft.users.find((u) => u.id === id);
      if (!user) throw new Error('User not found.');

      if (input.username !== undefined) {
        const username = input.username.trim().toLowerCase();
        if (!username) throw new Error('Username cannot be empty.');
        if (draft.users.some((u) => u.id !== id && u.username.toLowerCase() === username)) {
          throw new Error(`Username "${username}" is already taken.`);
        }
        user.username = username;
      }
      if (input.email !== undefined) {
        const email = input.email.trim().toLowerCase();
        if (!email) throw new Error('Email cannot be empty.');
        if (draft.users.some((u) => u.id !== id && u.email.toLowerCase() === email)) {
          throw new Error(`Email "${email}" is already registered.`);
        }
        user.email = email;
      }
      if (input.fullName !== undefined) {
        const fullName = input.fullName.trim();
        if (!fullName) throw new Error('Full name cannot be empty.');
        user.fullName = fullName;
      }
      const nextRole = input.role ?? user.role;
      const nextActive = input.isActive !== undefined ? input.isActive : user.isActive;
      if (user.isActive && !nextActive && user.id === actor.id) {
        throw new Error('You cannot deactivate your own active session.');
      }
      if (user.isActive && user.role === 'admin' && (nextRole !== 'admin' || !nextActive)) {
        const activeAdmins = draft.users.filter((u) => u.isActive && u.role === 'admin');
        if (activeAdmins.length <= 1 && activeAdmins[0]?.id === user.id) {
          throw new Error(
            nextRole !== 'admin'
              ? 'Cannot demote the last active admin.'
              : 'Cannot deactivate the last active admin.'
          );
        }
      }
      user.role = nextRole;
      user.isActive = nextActive;
      const trimmedPin = input.overridePin?.trim() ?? '';
      if (trimmedPin && !/^\d{4,6}$/.test(trimmedPin)) {
        throw new Error('Override PIN must be 4 to 6 digits.');
      }
      if (user.role !== 'admin') {
        user.overridePinDemoHash = undefined;
      } else if (trimmedPin) {
        user.overridePinDemoHash = demoHashSecret(trimmedPin);
      }
      user.updatedAt = new Date().toISOString();

      draft.activityLogs.unshift({
        id: generateId('log'),
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'user_modification',
        description:
          trimmedPin && user.role === 'admin'
            ? `Updated user "${user.username}" (${user.role}) and changed override PIN`
            : `Updated user "${user.username}" (${user.role})`,
        referenceId: user.id,
        createdAt: user.updatedAt,
      });
      return toPublicUser(user);
    });
  },

  async toggleActive(id: string, isActive: boolean, actor: PublicUser): Promise<PublicUser> {
    return localStoreEngine.runTransaction((draft) => {
      const user = draft.users.find((u) => u.id === id);
      if (!user) throw new Error('User not found.');
      if (!isActive && user.id === actor.id) {
        throw new Error('You cannot deactivate your own active session.');
      }
      if (!isActive && user.role === 'admin') {
        const activeAdmins = draft.users.filter((u) => u.isActive && u.role === 'admin');
        if (activeAdmins.length <= 1) {
          throw new Error('Cannot deactivate the last active admin.');
        }
      }
      user.isActive = isActive;
      user.updatedAt = new Date().toISOString();
      draft.activityLogs.unshift({
        id: generateId('log'),
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.role,
        action: isActive ? 'user_modification' : 'user_deactivation',
        description: `${isActive ? 'Reactivated' : 'Deactivated'} user account "${user.username}" (${user.fullName})`,
        referenceId: user.id,
        createdAt: user.updatedAt,
      });
      return toPublicUser(user);
    });
  },

  async resetPassword(id: string, newPassword: string, actor: PublicUser): Promise<void> {
    return localStoreEngine.runTransaction((draft) => {
      const user = draft.users.find((u) => u.id === id);
      if (!user) throw new Error('User not found.');
      if (newPassword.length < 6) {
        throw new Error('New password must be at least 6 characters.');
      }
      user.passwordDemoHash = demoHashSecret(newPassword);
      user.updatedAt = new Date().toISOString();
      draft.activityLogs.unshift({
        id: generateId('log'),
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'user_modification',
        description: `Reset password for user "${user.username}"`,
        referenceId: user.id,
        createdAt: user.updatedAt,
      });
    });
  },
};
