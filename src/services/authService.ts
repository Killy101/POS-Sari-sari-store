import type { PublicUser, UserRole } from '@/types/models';
import { repositories } from '@/data/repositories';

export type Permission =
  | 'view_dashboard'
  | 'access_pos'
  | 'view_transactions'
  | 'void_refund_direct'
  | 'view_products'
  | 'manage_products'
  | 'manage_prices'
  | 'manage_categories'
  | 'view_inventory'
  | 'adjust_inventory'
  | 'view_stock_movements'
  | 'manage_customers'
  | 'view_analytics'
  | 'manage_users'
  | 'view_activity_logs'
  | 'manage_settings';

const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  admin: [
    'view_dashboard',
    'access_pos',
    'view_transactions',
    'void_refund_direct',
    'view_products',
    'manage_products',
    'manage_prices',
    'manage_categories',
    'view_inventory',
    'adjust_inventory',
    'view_stock_movements',
    'manage_customers',
    'view_analytics',
    'manage_users',
    'view_activity_logs',
    'manage_settings',
  ],
  user: [
    'access_pos',
    'view_transactions',
    'view_products',
    'manage_customers',
  ],
};

// Checks whether a user role grants a specific application permission.
export function hasPermission(user: PublicUser | null, permission: Permission): boolean {
  if (!user || !user.isActive) return false;
  return ROLE_PERMISSIONS[user.role]?.includes(permission) ?? false;
}

// Authenticates credentials through the user repository.
export async function loginUser(usernameOrEmail: string, password: string): Promise<PublicUser> {
  const user = await repositories.users.authenticate(usernameOrEmail, password);
  if (!user) {
    throw new Error('Invalid credentials or inactive account.');
  }
  return user;
}

// Records a logout event in the append only activity log.
export async function logoutUser(user: PublicUser): Promise<void> {
  await repositories.activityLogs.append?.({
    user,
    action: 'logout',
    description: `Signed out (${user.username})`,
    referenceId: user.id,
  });
}
