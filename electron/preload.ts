import { contextBridge, ipcRenderer } from 'electron';

const invoke = <T = unknown>(channel: string, ...args: unknown[]): Promise<T> =>
  ipcRenderer.invoke(channel, ...args) as Promise<T>;

// Exposes a least-privilege IPC API to the renderer process via contextBridge.
contextBridge.exposeInMainWorld('posApi', {
  products: {
    getAll: (filters?: unknown) => invoke('pos:products:getAll', filters),
    getDeleted: () => invoke('pos:products:getDeleted'),
    getById: (id: string) => invoke('pos:products:getById', id),
    findByBarcode: (barcode: string) => invoke('pos:products:findByBarcode', barcode),
    findBySku: (sku: string) => invoke('pos:products:findBySku', sku),
    create: (input: unknown, actor: unknown) => invoke('pos:products:create', input, actor),
    update: (id: string, input: unknown, actor: unknown) =>
      invoke('pos:products:update', id, input, actor),
    toggleActive: (id: string, isActive: boolean, actor: unknown) =>
      invoke('pos:products:toggleActive', id, isActive, actor),
    softDelete: (ids: string[], actor: unknown) => invoke('pos:products:softDelete', ids, actor),
    restore: (ids: string[], actor: unknown) => invoke('pos:products:restore', ids, actor),
    hardDelete: (ids: string[], actor: unknown) => invoke('pos:products:hardDelete', ids, actor),
    getPriceHistory: (productId: string) => invoke('pos:products:getPriceHistory', productId),
  },
  categories: {
    getAll: (search?: string) => invoke('pos:categories:getAll', search),
    getDeleted: () => invoke('pos:categories:getDeleted'),
    getById: (id: string) => invoke('pos:categories:getById', id),
    create: (input: unknown, actor: unknown) => invoke('pos:categories:create', input, actor),
    update: (id: string, input: unknown, actor: unknown) =>
      invoke('pos:categories:update', id, input, actor),
    toggleActive: (id: string, isActive: boolean, actor: unknown) =>
      invoke('pos:categories:toggleActive', id, isActive, actor),
    delete: (id: string, reassignToCategoryId: string | null, actor: unknown) =>
      invoke('pos:categories:delete', id, reassignToCategoryId, actor),
    softDelete: (ids: string[], reassignToCategoryId: string | null, actor: unknown) =>
      invoke('pos:categories:softDelete', ids, reassignToCategoryId, actor),
    restore: (ids: string[], actor: unknown) => invoke('pos:categories:restore', ids, actor),
    hardDelete: (ids: string[], actor: unknown) => invoke('pos:categories:hardDelete', ids, actor),
  },
  inventory: {
    getAll: (filters?: unknown) => invoke('pos:inventory:getAll', filters),
    adjustStock: (input: unknown, actor: unknown) =>
      invoke('pos:inventory:adjustStock', input, actor),
    getMovements: (filters?: unknown) => invoke('pos:inventory:getMovements', filters),
    getProductHistory: (productId: string) =>
      invoke('pos:inventory:getProductHistory', productId),
  },
  transactions: {
    getAll: (filters?: unknown) => invoke('pos:transactions:getAll', filters),
    getById: (id: string) => invoke('pos:transactions:getById', id),
    createSale: (input: unknown, cashier: unknown) =>
      invoke('pos:transactions:createSale', input, cashier),
    voidTransaction: (id: string, reason: string, authorizedBy: unknown) =>
      invoke('pos:transactions:voidTransaction', id, reason, authorizedBy),
    refundTransaction: (id: string, reason: string, authorizedBy: unknown) =>
      invoke('pos:transactions:refundTransaction', id, reason, authorizedBy),
  },
  customers: {
    getAll: (search?: string) => invoke('pos:customers:getAll', search),
    getDeleted: () => invoke('pos:customers:getDeleted'),
    getById: (id: string) => invoke('pos:customers:getById', id),
    create: (input: unknown, actor: unknown) => invoke('pos:customers:create', input, actor),
    update: (id: string, input: unknown, actor: unknown) =>
      invoke('pos:customers:update', id, input, actor),
    softDelete: (ids: string[], actor: unknown) => invoke('pos:customers:softDelete', ids, actor),
    restore: (ids: string[], actor: unknown) => invoke('pos:customers:restore', ids, actor),
    hardDelete: (ids: string[], actor: unknown) => invoke('pos:customers:hardDelete', ids, actor),
    getPurchaseHistory: (customerId: string) =>
      invoke('pos:customers:getPurchaseHistory', customerId),
    getLedger: (customerId: string) => invoke('pos:customers:getLedger', customerId),
    recordManualUtang: (input: unknown, actor: unknown) =>
      invoke('pos:customers:recordManualUtang', input, actor),
    recordRepayment: (input: unknown, actor: unknown) =>
      invoke('pos:customers:recordRepayment', input, actor),
  },
  users: {
    getAll: (search?: string) => invoke('pos:users:getAll', search),
    getById: (id: string) => invoke('pos:users:getById', id),
    authenticate: (usernameOrEmail: string, password: string) =>
      invoke('pos:users:authenticate', usernameOrEmail, password),
    getCurrentSession: () => invoke('pos:users:getCurrentSession'),
    logoutSession: () => invoke('pos:users:logoutSession'),
    isUsingDefaultAdminPassword: () => invoke('pos:users:isUsingDefaultAdminPassword'),
    verifyAdminAuthorization: (usernameOrEmail: string, passwordOrPin: string) =>
      invoke('pos:users:verifyAdminAuthorization', usernameOrEmail, passwordOrPin),
    create: (input: unknown, actor: unknown) => invoke('pos:users:create', input, actor),
    update: (id: string, input: unknown, actor: unknown) =>
      invoke('pos:users:update', id, input, actor),
    toggleActive: (id: string, isActive: boolean, actor: unknown) =>
      invoke('pos:users:toggleActive', id, isActive, actor),
    resetPassword: (id: string, newPassword: string, actor: unknown) =>
      invoke('pos:users:resetPassword', id, newPassword, actor),
  },
  reports: {
    getDashboardSummary: (range: unknown) => invoke('pos:reports:getDashboardSummary', range),
  },
  activityLogs: {
    getAll: (filters?: unknown) => invoke('pos:activityLogs:getAll', filters),
  },
  settings: {
    get: () => invoke('pos:settings:get'),
    update: (settings: unknown, actor: unknown) => invoke('pos:settings:update', settings, actor),
  },
  system: {
    info: () => invoke('pos:system:info'),
    backupDatabase: () => invoke('pos:system:backupDatabase'),
    restoreDatabase: () => invoke('pos:system:restoreDatabase'),
    selectBackupDirectory: () => invoke('pos:system:selectBackupDirectory'),
    runAutoBackup: () => invoke('pos:system:runAutoBackup'),
    listPrinters: () => invoke('pos:system:listPrinters'),
    printReceiptHtml: (options: {
      html: string;
      width: '58mm' | '80mm';
      silent?: boolean;
      deviceName?: string;
    }) => invoke('pos:system:printReceiptHtml', options),
    printCurrentWindow: (options?: { silent?: boolean; deviceName?: string }) =>
      invoke('pos:system:printCurrentWindow', options),
  },
});
