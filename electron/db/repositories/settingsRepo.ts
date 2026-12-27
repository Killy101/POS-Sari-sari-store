import type { PublicUser, StoreSettings } from '../../../src/types/models';
import type { SettingsRepository } from '../../../src/types/repositories';
import { getDatabase, runInTransaction } from '../connection';
import { appendLogSync, readSettingsSync } from './helpers';

export const sqliteSettingsRepo: SettingsRepository = {
  async get(): Promise<StoreSettings> {
    return readSettingsSync(getDatabase());
  },

  async update(
    next: Omit<StoreSettings, 'id' | 'updatedAt'>,
    actor: PublicUser
  ): Promise<StoreSettings> {
    return runInTransaction((db) => {
      const now = new Date().toISOString();
      const updated: StoreSettings = {
        ...next,
        id: 'settings_default',
        updatedAt: now,
      };
      db.prepare('INSERT OR REPLACE INTO settings (id, config_json, updated_at) VALUES (?, ?, ?);').run(
        updated.id,
        JSON.stringify(updated),
        now
      );
      appendLogSync(
        db,
        actor,
        'settings_change',
        `Updated store configuration (${next.general.storeName})`,
        updated.id,
        now
      );
      return updated;
    });
  },
};
