import type { ActivityActionType, ActivityLog, UserRole } from '../../../src/types/models';
import type { ActivityLogFilters, ActivityLogRepository } from '../../../src/types/repositories';
import { getDatabase, runInTransaction } from '../connection';
import { appendLogSync } from './helpers';

export const sqliteActivityLogRepo: ActivityLogRepository = {
  async getAll(filters?: ActivityLogFilters): Promise<ActivityLog[]> {
    const db = getDatabase();
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (filters?.action && filters.action !== 'all') {
      clauses.push('action = ?');
      params.push(filters.action);
    }
    if (filters?.userId && filters.userId !== 'all') {
      clauses.push('user_id = ?');
      params.push(filters.userId);
    }
    if (filters?.startDate) {
      const startDate = new Date(filters.startDate);
      if (!Number.isNaN(startDate.getTime())) {
        clauses.push('created_at >= ?');
        params.push(startDate.toISOString());
      }
    }
    if (filters?.endDate) {
      const endDate = new Date(filters.endDate);
      if (!Number.isNaN(endDate.getTime())) {
        clauses.push('created_at <= ?');
        params.push(endDate.toISOString());
      }
    }
    if (filters?.search?.trim()) {
      const pattern = `%${filters.search.trim().toLowerCase()}%`;
      clauses.push(
        '(lower(user_name) LIKE ? OR lower(description) LIKE ? OR lower(action) LIKE ? OR lower(COALESCE(reference_id, \'\')) LIKE ?)'
      );
      params.push(pattern, pattern, pattern, pattern);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(`SELECT * FROM activity_logs ${whereSql} ORDER BY created_at DESC;`)
      .all(...params);
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      userName: String(r.user_name),
      userRole: String(r.user_role) as UserRole,
      action: String(r.action) as ActivityActionType,
      description: String(r.description),
      referenceId: r.reference_id ? String(r.reference_id) : null,
      createdAt: String(r.created_at),
    }));
  },

  async append(entry): Promise<ActivityLog> {
    return runInTransaction((db) =>
      appendLogSync(db, entry.user, entry.action, entry.description, entry.referenceId ?? null)
    );
  },
};
