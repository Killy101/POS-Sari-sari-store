import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  Boxes,
  FolderKanban,
  LayoutDashboard,
  Package,
  ReceiptText,
  Settings,
  ShoppingCart,
  Users,
  UserCog,
  type LucideIcon,
} from 'lucide-react';
import type { Permission } from '@/services/authService';

export interface NavItemConfig {
  label: string;
  path: string;
  icon: LucideIcon;
  permission: Permission;
  breadcrumbGroup: string;
}

export interface NavSectionConfig {
  title: string;
  items: NavItemConfig[];
}

export const NAV_SECTIONS: NavSectionConfig[] = [
  {
    title: 'MAIN',
    items: [
      {
        label: 'Dashboard',
        path: '/dashboard',
        icon: LayoutDashboard,
        permission: 'view_dashboard',
        breadcrumbGroup: 'Main',
      },
      {
        label: 'POS / Checkout',
        path: '/pos',
        icon: ShoppingCart,
        permission: 'access_pos',
        breadcrumbGroup: 'Main',
      },
      {
        label: 'Transactions',
        path: '/transactions',
        icon: ReceiptText,
        permission: 'view_transactions',
        breadcrumbGroup: 'Main',
      },
    ],
  },
  {
    title: 'PRODUCT MANAGEMENT',
    items: [
      {
        label: 'Products',
        path: '/products',
        icon: Package,
        permission: 'view_products',
        breadcrumbGroup: 'Product Management',
      },
      {
        label: 'Categories',
        path: '/categories',
        icon: FolderKanban,
        permission: 'manage_categories',
        breadcrumbGroup: 'Product Management',
      },
      {
        label: 'Inventory',
        path: '/inventory',
        icon: Boxes,
        permission: 'view_inventory',
        breadcrumbGroup: 'Product Management',
      },
      {
        label: 'Stock Movements',
        path: '/stock-movements',
        icon: ArrowLeftRight,
        permission: 'view_stock_movements',
        breadcrumbGroup: 'Product Management',
      },
    ],
  },
  {
    title: 'BUSINESS MANAGEMENT',
    items: [
      {
        label: 'Customer Ledger',
        path: '/customers',
        icon: Users,
        permission: 'manage_customers',
        breadcrumbGroup: 'Business Management',
      },
      {
        label: 'Analytics & Reports',
        path: '/reports',
        icon: BarChart3,
        permission: 'view_analytics',
        breadcrumbGroup: 'Business Management',
      },
    ],
  },
  {
    title: 'ADMINISTRATION',
    items: [
      {
        label: 'User Management',
        path: '/users',
        icon: UserCog,
        permission: 'manage_users',
        breadcrumbGroup: 'Administration',
      },
      {
        label: 'Activity Logs',
        path: '/activity-logs',
        icon: Activity,
        permission: 'view_activity_logs',
        breadcrumbGroup: 'Administration',
      },
      {
        label: 'Settings',
        path: '/settings',
        icon: Settings,
        permission: 'manage_settings',
        breadcrumbGroup: 'Administration',
      },
    ],
  },
];

export const ALL_NAV_ITEMS: NavItemConfig[] = NAV_SECTIONS.flatMap((s) => s.items);
