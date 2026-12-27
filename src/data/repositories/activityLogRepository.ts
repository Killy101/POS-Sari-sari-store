import type { ActivityLog } from '@/types/models';
import type { ActivityLogFilters, ActivityLogRepository } from '@/types/repositories';
import { localStoreEngine } from '@/data/storage';
import { generateId } from '@/lib/utils';

export const activityLogRepository: ActivityLogRepository = {
  async getAll(filters?: ActivityLogFilters): Promise<ActivityLog[]> {
    const db = localStoreEngine.load();
    let logs = [...db.activityLogs];

    if (filters?.action && filters.action !== 'all') {
      logs = logs.filter((l) => l.action === filters.action);
    }
    if (filters?.userId && filters.userId !== 'all') {
      logs = logs.filter((l) => l.userId === filters.userId);
    }
    if (filters?.startDate) {
      const startTs = new Date(filters.startDate).getTime();
      logs = logs.filter((l) => new Date(l.createdAt).getTime() >= startTs);
    }
    if (filters?.endDate) {
      const endTs = new Date(filters.endDate).getTime();
      logs = logs.filter((l) => new Date(l.createdAt).getTime() <= endTs);
    }
    if (filters?.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      logs = logs.filter(
        (l) =>
          l.userName.toLowerCase().includes(q) ||
          l.description.toLowerCase().includes(q) ||
          l.action.toLowerCase().includes(q) ||
          (l.referenceId && l.referenceId.toLowerCase().includes(q))
      );
    }

    return logs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  async append(entry): Promise<ActivityLog> {
    return localStoreEngine.runTransaction((draft) => {
      const log: ActivityLog = {
        id: generateId('log'),
        userId: entry.user.id,
        userName: entry.user.fullName,
        userRole: entry.user.role,
        action: entry.action,
        description: entry.description,
        referenceId: entry.referenceId ?? null,
        createdAt: new Date().toISOString(),
      };
      draft.activityLogs.unshift(log);
      return log;
    });
  },
};
