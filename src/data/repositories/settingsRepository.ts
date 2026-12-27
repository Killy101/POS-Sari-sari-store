import type { PublicUser, StoreSettings } from '@/types/models';
import type { SettingsRepository } from '@/types/repositories';
import { localStoreEngine } from '@/data/storage';
import { generateId } from '@/lib/utils';

export const settingsRepository: SettingsRepository = {
  async get(): Promise<StoreSettings> {
    const db = localStoreEngine.load();
    return JSON.parse(JSON.stringify(db.settings)) as StoreSettings;
  },

  async update(
    next: Omit<StoreSettings, 'id' | 'updatedAt'>,
    actor: PublicUser
  ): Promise<StoreSettings> {
    return localStoreEngine.runTransaction((draft) => {
      const now = new Date().toISOString();
      draft.settings = {
        ...next,
        id: draft.settings.id,
        updatedAt: now,
      };
      draft.activityLogs.unshift({
        id: generateId('log'),
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'settings_change',
        description: `Updated store configuration (${next.general.storeName})`,
        referenceId: draft.settings.id,
        createdAt: now,
      });
      return JSON.parse(JSON.stringify(draft.settings)) as StoreSettings;
    });
  },
};
