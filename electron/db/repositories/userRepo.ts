import bcrypt from 'bcryptjs';
import type { PublicUser } from '../../../src/types/models';
import type { CreateUserInput, UpdateUserInput, UserRepository } from '../../../src/types/repositories';
import { generateId } from '../../../src/lib/utils';
import { getDatabase, runInTransaction } from '../connection';
import { appendLogSync, mapPublicUserRow } from './helpers';

export const sqliteUserRepo: UserRepository = {
  async getAll(search?: string): Promise<PublicUser[]> {
    const rows = getDatabase()
      .prepare('SELECT * FROM users ORDER BY full_name COLLATE NOCASE ASC;')
      .all();
    let list = rows.map(mapPublicUserRow);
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
    return list;
  },

  async getById(id: string): Promise<PublicUser | null> {
    const row = getDatabase().prepare('SELECT * FROM users WHERE id = ?;').get(id);
    return row ? mapPublicUserRow(row) : null;
  },

  async authenticate(usernameOrEmail: string, password: string): Promise<PublicUser | null> {
    const identifier = usernameOrEmail.trim();
    if (!identifier) return null;

    const row = getDatabase()
      .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE;')
      .get(identifier, identifier);
    if (!row || Number(row.is_active) !== 1) return null;

    // Run bcrypt asynchronously outside SQLite write locks to keep the main thread responsive.
    const matched = await bcrypt.compare(password, String(row.password_hash));
    if (!matched) return null;

    return runInTransaction((db) => {
      const fresh = db.prepare('SELECT * FROM users WHERE id = ?;').get(String(row.id));
      if (!fresh || Number(fresh.is_active) !== 1) return null;
      const now = new Date().toISOString();
      db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?;').run(now, String(fresh.id));
      const pub = mapPublicUserRow({ ...fresh, last_login_at: now });
      appendLogSync(db, pub, 'login', `Signed in as ${pub.role} (${pub.username})`, pub.id, now);
      return pub;
    });
  },

  async isUsingDefaultAdminPassword(): Promise<boolean> {
    const defaultPass = process.env.POS_DEFAULT_ADMIN_PASSWORD || 'admin123';
    const row = getDatabase()
      .prepare("SELECT password_hash FROM users WHERE username = 'admin' COLLATE NOCASE AND is_active = 1;")
      .get();
    if (!row || typeof row.password_hash !== 'string') return false;
    return bcrypt.compare(defaultPass, row.password_hash);
  },

  async verifyAdminAuthorization(
    usernameOrEmail: string,
    passwordOrPin: string
  ): Promise<PublicUser | null> {
    const identifier = usernameOrEmail.trim();
    if (!identifier) return null;
    const row = getDatabase()
      .prepare(
        "SELECT * FROM users WHERE is_active = 1 AND role = 'admin' AND (username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE);"
      )
      .get(identifier, identifier);
    if (!row) return null;

    const passMatch = await bcrypt.compare(passwordOrPin, String(row.password_hash));
    if (passMatch) return mapPublicUserRow(row);

    const pinHash = row.override_pin_hash ? String(row.override_pin_hash) : null;
    const pinMatch = pinHash ? await bcrypt.compare(passwordOrPin, pinHash) : false;
    return pinMatch ? mapPublicUserRow(row) : null;
  },

  async create(input: CreateUserInput, actor: PublicUser): Promise<PublicUser> {
    const username = input.username.trim().toLowerCase();
    const email = input.email.trim().toLowerCase();
    const fullName = input.fullName.trim();
    if (!fullName || !username || !email) {
      throw new Error('Full name, username, and email are required.');
    }
    if (input.password.length < 6) {
      throw new Error('Password must be at least 6 characters.');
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

    const passwordHash = await bcrypt.hash(input.password, 10);
    const pinHash = trimmedPin ? await bcrypt.hash(trimmedPin, 10) : null;

    return runInTransaction((db) => {
      if (db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE;').get(username)) {
        throw new Error(`Username "${username}" is already taken.`);
      }
      if (db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE;').get(email)) {
        throw new Error(`Email "${email}" is already registered.`);
      }

      const now = new Date().toISOString();
      const id = generateId('usr');
      db.prepare(
        `INSERT INTO users (
          id, full_name, username, email, role, is_active,
          password_hash, override_pin_hash, last_login_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
      ).run(id, fullName, username, email, input.role, 1, passwordHash, pinHash, null, now, now);

      const created = mapPublicUserRow(db.prepare('SELECT * FROM users WHERE id = ?;').get(id)!);
      appendLogSync(
        db,
        actor,
        'user_creation',
        `Created ${created.role} account "${created.username}" (${created.fullName})`,
        created.id,
        now
      );
      return created;
    });
  },

  async update(id: string, input: UpdateUserInput, actor: PublicUser): Promise<PublicUser> {
    const trimmedPin = input.overridePin?.trim() ?? '';
    if (trimmedPin && !/^\d{4,6}$/.test(trimmedPin)) {
      throw new Error('Override PIN must be 4 to 6 digits.');
    }
    const pinHash = trimmedPin ? await bcrypt.hash(trimmedPin, 10) : null;

    return runInTransaction((db) => {
      const row = db.prepare('SELECT * FROM users WHERE id = ?;').get(id);
      if (!row) throw new Error('User not found.');
      const current = mapPublicUserRow(row);

      const nextName = input.fullName !== undefined ? input.fullName.trim() : current.fullName;
      const nextUsername =
        input.username !== undefined ? input.username.trim().toLowerCase() : current.username;
      const nextEmail = input.email !== undefined ? input.email.trim().toLowerCase() : current.email;
      const nextRole = input.role ?? current.role;
      const nextActive = input.isActive !== undefined ? input.isActive : current.isActive;

      if (!nextName || !nextUsername || !nextEmail) {
        throw new Error('Full name, username, and email cannot be empty.');
      }
      if (
        db
          .prepare('SELECT id FROM users WHERE id != ? AND username = ? COLLATE NOCASE;')
          .get(id, nextUsername)
      ) {
        throw new Error(`Username "${nextUsername}" is already taken.`);
      }
      if (
        db
          .prepare('SELECT id FROM users WHERE id != ? AND email = ? COLLATE NOCASE;')
          .get(id, nextEmail)
      ) {
        throw new Error(`Email "${nextEmail}" is already registered.`);
      }
      if (current.isActive && !nextActive && current.id === actor.id) {
        throw new Error('You cannot deactivate your own active session.');
      }
      if (current.isActive && current.role === 'admin' && (nextRole !== 'admin' || !nextActive)) {
        const cnt = Number(
          db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE is_active = 1 AND role = 'admin';").get()?.cnt ?? 0
        );
        if (cnt <= 1) {
          throw new Error(
            nextRole !== 'admin'
              ? 'Cannot demote the last active admin.'
              : 'Cannot deactivate the last active admin.'
          );
        }
      }

      const now = new Date().toISOString();
      if (nextRole !== 'admin') {
        db.prepare(
          'UPDATE users SET full_name = ?, username = ?, email = ?, role = ?, is_active = ?, override_pin_hash = NULL, updated_at = ? WHERE id = ?;'
        ).run(nextName, nextUsername, nextEmail, nextRole, nextActive ? 1 : 0, now, id);
      } else if (pinHash) {
        db.prepare(
          'UPDATE users SET full_name = ?, username = ?, email = ?, role = ?, is_active = ?, override_pin_hash = ?, updated_at = ? WHERE id = ?;'
        ).run(nextName, nextUsername, nextEmail, nextRole, nextActive ? 1 : 0, pinHash, now, id);
      } else {
        db.prepare(
          'UPDATE users SET full_name = ?, username = ?, email = ?, role = ?, is_active = ?, updated_at = ? WHERE id = ?;'
        ).run(nextName, nextUsername, nextEmail, nextRole, nextActive ? 1 : 0, now, id);
      }

      const updated = mapPublicUserRow(db.prepare('SELECT * FROM users WHERE id = ?;').get(id)!);
      appendLogSync(
        db,
        actor,
        'user_modification',
        trimmedPin && nextRole === 'admin'
          ? `Updated user "${updated.username}" (${updated.role}) and changed override PIN`
          : `Updated user "${updated.username}" (${updated.role})`,
        updated.id,
        now
      );
      return updated;
    });
  },

  async toggleActive(id: string, isActive: boolean, actor: PublicUser): Promise<PublicUser> {
    return runInTransaction((db) => {
      const row = db.prepare('SELECT * FROM users WHERE id = ?;').get(id);
      if (!row) throw new Error('User not found.');
      const current = mapPublicUserRow(row);
      if (!isActive && current.id === actor.id) {
        throw new Error('You cannot deactivate your own active session.');
      }
      if (!isActive && current.role === 'admin') {
        const cnt = Number(
          db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE is_active = 1 AND role = 'admin';").get()?.cnt ?? 0
        );
        if (cnt <= 1) throw new Error('Cannot deactivate the last active admin.');
      }

      const now = new Date().toISOString();
      db.prepare('UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?;').run(
        isActive ? 1 : 0,
        now,
        id
      );
      const updated = mapPublicUserRow(db.prepare('SELECT * FROM users WHERE id = ?;').get(id)!);
      appendLogSync(
        db,
        actor,
        isActive ? 'user_modification' : 'user_deactivation',
        `${isActive ? 'Reactivated' : 'Deactivated'} user account "${updated.username}" (${updated.fullName})`,
        updated.id,
        now
      );
      return updated;
    });
  },

  async resetPassword(id: string, newPassword: string, actor: PublicUser): Promise<void> {
    if (newPassword.length < 6) {
      throw new Error('New password must be at least 6 characters.');
    }
    const hash = await bcrypt.hash(newPassword, 10);

    return runInTransaction((db) => {
      const row = db.prepare('SELECT * FROM users WHERE id = ?;').get(id);
      if (!row) throw new Error('User not found.');
      const now = new Date().toISOString();
      db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?;').run(hash, now, id);
      appendLogSync(
        db,
        actor,
        'user_modification',
        `Reset password for user "${String(row.username)}"`,
        id,
        now
      );
    });
  },
};
