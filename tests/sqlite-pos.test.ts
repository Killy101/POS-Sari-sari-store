import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  backupDatabaseTo,
  closeDatabase,
  getDatabase,
  openDatabase,
  restoreDatabaseFrom,
  runInTransaction,
  runRotatingAutoBackup,
} from '../electron/db/connection';
import { initializeSchemaAndBootstrap } from '../electron/db/schema';
import { sqliteRepositories } from '../electron/db/repositories';
import {
  formatCurrency,
  formatShortDate,
  generateId,
  resolveDateRangePreset,
  roundCurrency,
} from '../src/lib/utils';
import { resolveSalePayments } from '../src/lib/checkoutRules';
import { escapeCsvCell } from '../src/services/exportService';
import { hasPermission } from '../src/services/authService';
import {
  AuthRateLimiter,
  injectStrictPrintCsp,
  isAllowedNavigationUrl,
  resolveTrustedDevServerUrl,
  sanitizeBackupDirectory,
} from '../electron/security';
import { getVisiblePageNumbers, paginateItems } from '../src/lib/pagination';
import {
  addProductToCartItems,
  changeCartItemUnit,
  createQuickSaleLine,
  filterPosProducts,
  mergeCartItemLists,
  summarizeCartItems,
  syncCartItemsWithCatalog,
  updateCartItemQuantity,
} from '../src/lib/posCart';
import { analyzeBarcodeInput, findDuplicateProductBarcode } from '../src/lib/barcode';
import { buildCustomerLedgerReceiptHtml, buildThermalReceiptHtml } from '../src/lib/receiptHtml';
import type { ProductWithInventory, PublicUser } from '../src/types/models';

let tmpDir = '';
let dbPath = '';
let admin: PublicUser;
let cashier: PublicUser;

beforeEach(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-sqlite-test-'));
  dbPath = path.join(tmpDir, 'store.db');
  openDatabase(dbPath);
  initializeSchemaAndBootstrap();

  const authedAdmin = await sqliteRepositories.users.authenticate('admin', 'admin123');
  assert.ok(authedAdmin, 'Bootstrap admin should authenticate');
  admin = authedAdmin;

  cashier = await sqliteRepositories.users.create(
    {
      fullName: 'Cashier One',
      username: 'cashier1',
      email: 'cashier1@store.local',
      role: 'user',
      password: 'password123',
    },
    admin
  );
});

afterEach(() => {
  closeDatabase();
  if (tmpDir && fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

describe('POS Security, Pricing & Discount Enforcement', () => {
  it('detects default bootstrap admin password and hides hint once changed', async () => {
    assert.equal(await sqliteRepositories.users.isUsingDefaultAdminPassword(), true);
    await sqliteRepositories.users.resetPassword(admin.id, 'StrongStorePass!2026', admin);
    assert.equal(await sqliteRepositories.users.isUsingDefaultAdminPassword(), false);
  });

  it('enforces authoritative catalog prices and cashier discount caps on createSale', async () => {
    const cat = await sqliteRepositories.categories.create({ name: 'Beverages' }, admin);
    const prod = await sqliteRepositories.products.create(
      {
        name: 'Cola 500ml',
        sku: 'BEV-COL-001',
        categoryId: cat.id,
        costPrice: 12,
        sellingPrice: 25,
        packagingType: 'pack',
        piecesPerPack: 12,
        wholesalePackPrice: 260,
        retailPackPrice: 280,
        initialStock: 2,
        initialStockUnit: 'pack',
        reorderLevel: 6,
        unitOfMeasurement: 'pack',
      },
      admin
    );

    // Attempt tampered low price from client payload: server must use stored 25.00 piece price.
    const tx = await sqliteRepositories.transactions.createSale(
      {
        items: [
          {
            productId: prod.id,
            name: prod.name,
            unitPrice: 1,
            quantity: 2,
            saleUnit: 'piece',
            priceTier: 'retail',
            isQuickSale: false,
          },
        ],
        customerId: null,
        discountAmount: 0,
        paymentMethod: 'cash',
        amountTendered: 50,
      },
      cashier
    );
    assert.equal(tx.totalAmount, 50);
    assert.equal(tx.items[0].unitPriceSnapshot, 25);

    // Standard user cannot apply any POS discount.
    await assert.rejects(
      () =>
        sqliteRepositories.transactions.createSale(
          {
            items: [
              {
                productId: prod.id,
                name: prod.name,
                unitPrice: 25,
                quantity: 4,
                saleUnit: 'piece',
                priceTier: 'retail',
                isQuickSale: false,
              },
            ],
            customerId: null,
            discountAmount: 5,
            paymentMethod: 'cash',
            amountTendered: 100,
          },
          cashier
        ),
      /only admins can apply pos discounts/i
    );

    // Standard user cannot add new products or adjust stock without admin authorization.
    await assert.rejects(
      () =>
        sqliteRepositories.products.create(
          {
            name: 'Unauthorized Item',
            sku: 'BEV-UNA-001',
            categoryId: cat.id,
            costPrice: 5,
            sellingPrice: 10,
            packagingType: 'piece',
            piecesPerPack: 1,
            initialStock: 5,
            reorderLevel: 2,
            unitOfMeasurement: 'pcs',
          },
          cashier
        ),
      /only admins can add products/i
    );

    await assert.rejects(
      () =>
        sqliteRepositories.inventory.adjustStock(
          {
            productId: prod.id,
            adjustmentType: 'stock_in',
            quantity: 5,
            reason: 'Unauthorized restock',
          },
          cashier
        ),
      /admin authorization is required/i
    );

    // Verified admin password authorization allows recording stock-in cleanly.
    const verifiedAdmin = await sqliteRepositories.users.verifyAdminAuthorization('admin', 'admin123');
    assert.ok(verifiedAdmin);
    const restocked = await sqliteRepositories.inventory.adjustStock(
      {
        productId: prod.id,
        adjustmentType: 'stock_in',
        quantity: 6,
        reason: 'Admin-authorized restock',
      },
      verifiedAdmin
    );
    assert.equal(restocked.product.quantityOnHand, 28);
  });
});

describe('Piece/Pack Inventory, Split Cash + Utang Ledger & Reversals', () => {
  it('splits cash and utang on a sale, tracks repayments, and reverses utang on void', async () => {
    const cat = await sqliteRepositories.categories.create({ name: 'Groceries' }, admin);
    const rice = await sqliteRepositories.products.create(
      {
        name: 'Noodles Pack',
        sku: 'GRC-NOD-001',
        categoryId: cat.id,
        costPrice: 10,
        sellingPrice: 20,
        packagingType: 'pack',
        piecesPerPack: 10,
        wholesalePackPrice: 180,
        retailPackPrice: 190,
        initialStock: 2,
        initialStockUnit: 'pack',
        reorderLevel: 5,
        unitOfMeasurement: 'pack',
      },
      admin
    );
    assert.equal(rice.quantityOnHand, 20);

    const customer = await sqliteRepositories.customers.create(
      { name: 'Aling Rosa', phone: '0917-000-1111' },
      admin
    );

    // Utang without a selected customer must fail.
    await assert.rejects(
      () =>
        sqliteRepositories.transactions.createSale(
          {
            items: [
              {
                productId: rice.id,
                name: rice.name,
                unitPrice: 20,
                quantity: 5,
                saleUnit: 'piece',
                priceTier: 'retail',
                isQuickSale: false,
              },
            ],
            customerId: null,
            discountAmount: 0,
            paymentMethod: 'credit',
            amountTendered: 100,
          },
          admin
        ),
      /registered customer/i
    );

    // Sale: 1 wholesale pack (180) + 1 piece (20) = 200 total. Split: 80 Cash + 120 Utang.
    const splitTx = await sqliteRepositories.transactions.createSale(
      {
        items: [
          {
            productId: rice.id,
            name: rice.name,
            unitPrice: 180,
            quantity: 1,
            saleUnit: 'pack',
            priceTier: 'wholesale',
            isQuickSale: false,
          },
          {
            productId: rice.id,
            name: rice.name,
            unitPrice: 20,
            quantity: 1,
            saleUnit: 'piece',
            priceTier: 'retail',
            isQuickSale: false,
          },
        ],
        customerId: customer.id,
        discountAmount: 0,
        paymentMethod: 'split',
        amountTendered: 220,
        payments: [
          { method: 'cash', amount: 80, amountTendered: 100 },
          { method: 'credit', amount: 120 },
        ],
      },
      admin
    );

    assert.equal(splitTx.totalAmount, 200);
    assert.equal(splitTx.cashPaidAmount, 80);
    assert.equal(splitTx.utangAmount, 120);
    assert.equal(splitTx.payment.method, 'split');
    assert.equal(splitTx.payment.changeAmount, 20);
    assert.equal(splitTx.payments.length, 2);

    // Stock deducted: 20 - (10 + 1) = 9 pcs remaining.
    const afterSaleProd = await sqliteRepositories.products.getById(rice.id);
    assert.equal(afterSaleProd?.quantityOnHand, 9);

    // Customer ledger shows 120 utang balance and 80 cash paid on sale.
    const custAfterSale = await sqliteRepositories.customers.getById(customer.id);
    assert.equal(custAfterSale?.utangBalance, 120);
    const ledger1 = await sqliteRepositories.customers.getLedger(customer.id);
    assert.equal(ledger1.length, 1);
    assert.equal(ledger1[0].entryType, 'utang_charge');
    assert.equal(ledger1[0].cashPaidOnSale, 80);
    assert.equal(ledger1[0].saleTotalAmount, 200);

    // Partial repayment of 50 cash leaves 70 balance; overpayment of 100 must fail.
    await sqliteRepositories.customers.recordRepayment(
      { customerId: customer.id, amount: 50, paymentMethod: 'cash', notes: 'Partial payment' },
      admin
    );
    const custAfterPay = await sqliteRepositories.customers.getById(customer.id);
    assert.equal(custAfterPay?.utangBalance, 70);
    assert.equal(custAfterPay?.totalUtangPaid, 50);

    await assert.rejects(
      () =>
        sqliteRepositories.customers.recordRepayment(
          { customerId: customer.id, amount: 100, paymentMethod: 'cash' },
          admin
        ),
      /exceeds outstanding utang/i
    );

    // Voiding a second full-utang sale reverses its utang balance and restores stock.
    const utangSale2 = await sqliteRepositories.transactions.createSale(
      {
        items: [
          {
            productId: rice.id,
            name: rice.name,
            unitPrice: 20,
            quantity: 2,
            saleUnit: 'piece',
            priceTier: 'retail',
            isQuickSale: false,
          },
        ],
        customerId: customer.id,
        discountAmount: 0,
        paymentMethod: 'credit',
        amountTendered: 40,
      },
      admin
    );
    assert.equal((await sqliteRepositories.customers.getById(customer.id))?.utangBalance, 110);

    await sqliteRepositories.transactions.voidTransaction(utangSale2.id, 'Customer cancelled', admin);
    assert.equal((await sqliteRepositories.customers.getById(customer.id))?.utangBalance, 70);
    assert.equal((await sqliteRepositories.products.getById(rice.id))?.quantityOnHand, 9);
  });
});

describe('SQL Reports & Rotating Backups', () => {
  it('aggregates split sales in SQL reports and verifies rotating backup and restore', async () => {
    const cat = await sqliteRepositories.categories.create({ name: 'Snacks' }, admin);
    const item = await sqliteRepositories.products.create(
      {
        name: 'Biscuit',
        sku: 'SNK-BIS-001',
        categoryId: cat.id,
        costPrice: 5,
        sellingPrice: 50,
        initialStock: 20,
        reorderLevel: 5,
        unitOfMeasurement: 'pcs',
      },
      admin
    );
    const customer = await sqliteRepositories.customers.create({ name: 'Mang Jose' }, admin);

    // Split sale: 100 total -> 60 cash + 40 utang.
    await sqliteRepositories.transactions.createSale(
      {
        items: [
          {
            productId: item.id,
            name: item.name,
            unitPrice: 50,
            quantity: 2,
            isQuickSale: false,
          },
        ],
        customerId: customer.id,
        discountAmount: 0,
        paymentMethod: 'split',
        amountTendered: 100,
        payments: [
          { method: 'cash', amount: 60, amountTendered: 60 },
          { method: 'credit', amount: 40 },
        ],
      },
      cashier
    );

    // Cash utang repayment of 20.
    await sqliteRepositories.customers.recordRepayment(
      { customerId: customer.id, amount: 20, paymentMethod: 'cash' },
      cashier
    );

    // Verify SQL dashboard summary, cost (puhonan), income (profit), and payment split breakdown.
    const summary = await sqliteRepositories.reports.getDashboardSummary(
      resolveDateRangePreset('today')
    );
    assert.equal(summary.kpis.netSales, 100);
    assert.equal(summary.kpis.totalCost, 10);
    assert.equal(summary.kpis.totalIncome, 90);
    assert.equal(summary.kpis.profitMarginPercent, 90);
    assert.equal(summary.bestSellingProducts[0]?.cost, 10);
    assert.equal(summary.bestSellingProducts[0]?.revenue, 100);
    assert.equal(summary.bestSellingProducts[0]?.profit, 90);
    assert.equal(summary.kpis.completedTransactions, 1);
    const cashDist = summary.paymentMethodDistribution.find((p) => p.method === 'cash');
    const utangDist = summary.paymentMethodDistribution.find((p) => p.method === 'credit');
    assert.equal(cashDist?.amount, 60);
    assert.equal(utangDist?.amount, 40);

    // Verify rotating backup and integrity-checked restore.
    const backupDir = path.join(tmpDir, 'backups');
    const bak = runRotatingAutoBackup(backupDir, 3, true);
    assert.equal(bak.skipped, false);
    assert.equal(fs.existsSync(bak.filePath), true);

    const corruptPath = path.join(tmpDir, 'corrupt.db');
    fs.writeFileSync(corruptPath, 'not-a-sqlite-file');
    assert.throws(() => restoreDatabaseFrom(corruptPath, () => initializeSchemaAndBootstrap()));

    restoreDatabaseFrom(bak.filePath, () => initializeSchemaAndBootstrap());
    const restoredCust = await sqliteRepositories.customers.getById(customer.id);
    assert.equal(restoredCust?.utangBalance, 20);
  });
});

describe('POS Shared Cart, Scan Merge & Product Search Helpers', () => {
  const samplePackProduct: ProductWithInventory = {
    id: 'prod_1',
    name: 'Iced Tea 500ml',
    sku: 'BEV-TEA-001',
    barcode: '4800016644801',
    categoryId: 'cat_bev',
    categoryName: 'Beverages',
    description: 'Lemon iced tea',
    costPrice: 12,
    sellingPrice: 20,
    packagingType: 'pack',
    piecesPerPack: 6,
    wholesalePackPrice: 108,
    retailPackPrice: 115,
    unitOfMeasurement: 'pack',
    imageUrl: null,
    isActive: true,
    quantityOnHand: 10,
    reorderLevel: 4,
    stockStatus: 'in_stock',
    inventoryUpdatedAt: '2026-12-26T00:00:00.000Z',
    createdAt: '2026-12-26T00:00:00.000Z',
    updatedAt: '2026-12-26T00:00:00.000Z',
  };

  it('deduplicates repeated scans, respects reserved main-cart stock, and merges atomically', () => {
    const first = addProductToCartItems([], samplePackProduct, true);
    assert.equal(first.ok, true);
    const second = addProductToCartItems(first.items, samplePackProduct, true);
    assert.equal(second.ok, true);
    assert.equal(second.items.length, 1);
    assert.equal(second.items[0].quantity, 2);

    // Main cart already holds 2 pieces (reservedPieces = 2); scanning 1 pack (6 pcs) leaves 2 pcs.
    const stagedPack = addProductToCartItems(
      [],
      samplePackProduct,
      true,
      { saleUnit: 'pack', priceTier: 'wholesale' },
      2
    );
    assert.equal(stagedPack.ok, true);

    // Adding a second pack (6 more pcs) would require 14 pcs total against 10 available.
    const overStock = addProductToCartItems(
      stagedPack.items,
      samplePackProduct,
      true,
      { saleUnit: 'pack', priceTier: 'wholesale' },
      2
    );
    assert.equal(overStock.ok, false);

    // Merging staged 1 piece + 1 pack into main cart (2 pieces) yields 3 pieces + 1 pack (9 pcs).
    const stagedBoth = addProductToCartItems(stagedPack.items, samplePackProduct, true, undefined, 2);
    assert.equal(stagedBoth.ok, true);
    const merged = mergeCartItemLists(second.items, stagedBoth.items, true);
    assert.equal(merged.ok, true);
    assert.equal(merged.items.length, 2);
    const pieceLine = merged.items.find((i) => i.saleUnit === 'piece');
    const packLine = merged.items.find((i) => i.saleUnit === 'pack');
    assert.equal(pieceLine?.quantity, 3);
    assert.equal(packLine?.quantity, 1);
    assert.equal(summarizeCartItems(merged.items).subtotal, 168);

    // Switching pack line back to piece merges into the existing piece line (4 pcs total).
    const switched = changeCartItemUnit(merged.items, packLine!.lineId, 'piece', 'retail', true);
    assert.equal(switched.ok, true);
    assert.equal(switched.items.length, 1);
    assert.equal(switched.items[0].quantity, 4);

    // Decreasing quantity to 0 removes the line cleanly.
    const removed = updateCartItemQuantity(switched.items, switched.items[0].lineId, 0, true);
    assert.equal(removed.ok, true);
    assert.equal(removed.items.length, 0);
  });

  it('filters POS catalog products by category and search fields', () => {
    const otherProduct: ProductWithInventory = {
      ...samplePackProduct,
      id: 'prod_2',
      name: 'Salted Peanuts',
      sku: 'SNK-PNT-001',
      barcode: '4800099999999',
      categoryId: 'cat_snk',
      categoryName: 'Snacks',
      description: 'Roasted garlic peanuts',
    };
    const list = [samplePackProduct, otherProduct];

    assert.equal(filterPosProducts(list, '4800016644801', 'all').length, 1);
    assert.equal(filterPosProducts(list, 'garlic', 'all')[0].id, 'prod_2');
    assert.equal(filterPosProducts(list, '', 'cat_bev').length, 1);
    assert.equal(filterPosProducts(list, 'tea', 'cat_snk').length, 0);
  });

  it('paginates lists into 1-20 slices with clamped bounds and page windows', () => {
    const rows = Array.from({ length: 45 }, (_, i) => i + 1);
    const page1 = paginateItems(rows, 1, 20);
    assert.equal(page1.startIndex, 1);
    assert.equal(page1.endIndex, 20);
    assert.equal(page1.totalPages, 3);
    assert.equal(page1.items.length, 20);

    const page3 = paginateItems(rows, 3, 20);
    assert.equal(page3.startIndex, 41);
    assert.equal(page3.endIndex, 45);
    assert.equal(page3.items.length, 5);

    const clamped = paginateItems(rows, 99, 20);
    assert.equal(clamped.page, 3);

    const empty = paginateItems([], 1, 20);
    assert.equal(empty.startIndex, 0);
    assert.equal(empty.endIndex, 0);
    assert.equal(empty.totalPages, 1);

    assert.deepEqual(getVisiblePageNumbers(4, 7), [1, null, 3, 4, 5, null, 7]);
  });

  it('persists discount configuration and enforces fixed peso cap and required reason on createSale', async () => {
    const settings = await sqliteRepositories.settings.get();
    const posSettings = settings.pos as typeof settings.pos & {
      defaultDiscountType?: 'percent' | 'fixed';
      maxCashierDiscountAmount?: number;
      requireDiscountReason?: boolean;
      discountPresets?: Array<{ id: string; label: string; type: 'percent' | 'fixed'; value: number; isActive: boolean }>;
    };

    assert.equal(posSettings.defaultDiscountType, 'percent');
    assert.equal(posSettings.maxCashierDiscountAmount, 0);
    assert.equal(posSettings.requireDiscountReason, false);
    assert.ok(Array.isArray(posSettings.discountPresets) && posSettings.discountPresets.length >= 1);

    await sqliteRepositories.settings.update(
      {
        general: settings.general,
        receipt: settings.receipt,
        pos: {
          ...settings.pos,
          allowDiscounts: true,
          allowCashierDiscounts: true,
          maxCashierDiscountPercent: 50,
          defaultDiscountType: 'fixed',
          maxCashierDiscountAmount: 20,
          requireDiscountReason: true,
          discountPresets: [
            { id: 'disc_suki', label: 'Suki 5%', type: 'percent', value: 5, isActive: true },
            { id: 'disc_promo20', label: 'Promo 20', type: 'fixed', value: 20, isActive: true },
          ],
        } as typeof settings.pos,
        inventory: settings.inventory,
        user: settings.user,
        backup: settings.backup,
      },
      admin
    );

    const cat = await sqliteRepositories.categories.create({ name: 'Grocery' }, admin);
    const prod = await sqliteRepositories.products.create(
      {
        name: 'Cooking Oil 1L',
        sku: 'GRC-OIL-001',
        categoryId: cat.id,
        costPrice: 80,
        sellingPrice: 120,
        packagingType: 'piece',
        piecesPerPack: 1,
        initialStock: 10,
        reorderLevel: 2,
        unitOfMeasurement: 'bottle',
      },
      admin
    );

    // Standard user is always blocked from applying POS discounts even with a reason.
    await assert.rejects(
      () =>
        sqliteRepositories.transactions.createSale(
          {
            items: [{ productId: prod.id, name: prod.name, unitPrice: 120, quantity: 1, isQuickSale: false }],
            customerId: null,
            discountAmount: 10,
            discountReason: 'Promo',
            paymentMethod: 'cash',
            amountTendered: 110,
          },
          cashier
        ),
      /only admins can apply pos discounts/i
    );

    // Missing reason fails when requireDiscountReason is enabled.
    await assert.rejects(
      () =>
        sqliteRepositories.transactions.createSale(
          {
            items: [{ productId: prod.id, name: prod.name, unitPrice: 120, quantity: 1, isQuickSale: false }],
            customerId: null,
            discountAmount: 15,
            discountReason: '   ',
            paymentMethod: 'cash',
            amountTendered: 105,
          },
          admin
        ),
      /reason is required/i
    );

    // Admin can apply a discount above the cashier peso cap when reason is provided.
    const adminTx = await sqliteRepositories.transactions.createSale(
      {
        items: [{ productId: prod.id, name: prod.name, unitPrice: 120, quantity: 1, isQuickSale: false }],
        customerId: null,
        discountAmount: 30,
        discountReason: 'Manager markdown',
        paymentMethod: 'cash',
        amountTendered: 90,
      },
      admin
    );
    assert.equal(adminTx.discountAmount, 30);
    assert.equal(adminTx.totalAmount, 90);
  });

  it('detects duplicated or concatenated barcode scans and existing catalog barcodes', () => {
    const single = analyzeBarcodeInput('4806517601084');
    assert.equal(single.status, 'valid');
    assert.equal(single.code, '4806517601084');

    const doubled = analyzeBarcodeInput('48065176010844806517601084');
    assert.equal(doubled.status, 'duplicate_scan');
    assert.equal(doubled.code, '4806517601084');

    const tripled = analyzeBarcodeInput('480651760108448065176010844806517601084');
    assert.equal(tripled.status, 'duplicate_scan');
    assert.equal(tripled.code, '4806517601084');

    const mergedTwo = analyzeBarcodeInput('48065176010844800016644801');
    assert.equal(mergedTwo.status, 'concatenated_scan');

    const catalog = [
      { id: 'p1', name: 'Noodles', barcode: '4806517601084' },
      { id: 'p2', name: 'Coffee', barcode: '4800016644801' },
    ];
    assert.equal(findDuplicateProductBarcode(catalog, '4806517601084')?.id, 'p1');
    assert.equal(findDuplicateProductBarcode(catalog, '4806517601084', 'p1'), null);
    assert.equal(findDuplicateProductBarcode(catalog, '4809999999999'), null);
  });

  it('rejects duplicate exact product and category names while accepting distinct variants', async () => {
    const cat = await sqliteRepositories.categories.create({ name: 'Beverages' }, admin);

    // Exact duplicate category name (case and extra spacing normalized) must fail.
    await assert.rejects(
      () => sqliteRepositories.categories.create({ name: '  beverages  ' }, admin),
      /already exists/i
    );
    await assert.rejects(
      () => sqliteRepositories.categories.create({ name: 'Beverages' }, admin),
      /already exists/i
    );

    // Distinct category variant must succeed.
    const cat2 = await sqliteRepositories.categories.create({ name: 'Cold Beverages' }, admin);
    assert.equal(cat2.name, 'Cold Beverages');

    // Register Bottled Water 500ml.
    const water500 = await sqliteRepositories.products.create(
      {
        name: 'Bottled Water 500ml',
        sku: 'BEV-BW5-001',
        categoryId: cat.id,
        costPrice: 8,
        sellingPrice: 15,
        packagingType: 'piece',
        piecesPerPack: 1,
        initialStock: 10,
        reorderLevel: 3,
        unitOfMeasurement: 'bottle',
      },
      admin
    );

    // Exact duplicate product name (case-insensitive / extra spaces) must fail.
    await assert.rejects(
      () =>
        sqliteRepositories.products.create(
          {
            name: 'bottled   water 500ml',
            sku: 'BEV-BW5-002',
            categoryId: cat.id,
            costPrice: 8,
            sellingPrice: 15,
            packagingType: 'piece',
            piecesPerPack: 1,
            initialStock: 5,
            reorderLevel: 3,
            unitOfMeasurement: 'bottle',
          },
          admin
        ),
      /already exists/i
    );

    // Distinct product variant (Bottled Water 1 Liter) must be accepted.
    const water1L = await sqliteRepositories.products.create(
      {
        name: 'Bottled Water 1 Liter',
        sku: 'BEV-BW1-001',
        categoryId: cat.id,
        costPrice: 14,
        sellingPrice: 25,
        packagingType: 'piece',
        piecesPerPack: 1,
        initialStock: 10,
        reorderLevel: 3,
        unitOfMeasurement: 'bottle',
      },
      admin
    );
    assert.equal(water1L.name, 'Bottled Water 1 Liter');

    // Renaming Bottled Water 1 Liter to Bottled Water 500ml must fail.
    await assert.rejects(
      () =>
        sqliteRepositories.products.update(
          water1L.id,
          { name: 'Bottled Water 500ml' },
          admin
        ),
      /already exists/i
    );

    // Updating Bottled Water 500ml while keeping its own name must succeed.
    const updatedSelf = await sqliteRepositories.products.update(
      water500.id,
      { name: 'Bottled Water 500ml', sellingPrice: 16 },
      admin
    );
    assert.equal(updatedSelf.sellingPrice, 16);
  });

  it('builds a thermal customer utang statement receipt listing items, charges, repayments, and balance', async () => {
    const settings = await sqliteRepositories.settings.get();
    const cat = await sqliteRepositories.categories.create({ name: 'Pantry' }, admin);
    const prod = await sqliteRepositories.products.create(
      {
        name: 'Sardines Can 155g',
        sku: 'PAN-SRD-001',
        categoryId: cat.id,
        costPrice: 18,
        sellingPrice: 25,
        packagingType: 'piece',
        piecesPerPack: 1,
        initialStock: 20,
        reorderLevel: 5,
        unitOfMeasurement: 'can',
      },
      admin
    );
    const cust = await sqliteRepositories.customers.create(
      { name: 'Aling Rosa', phone: '09171234567' },
      admin
    );

    const sale = await sqliteRepositories.transactions.createSale(
      {
        items: [{ productId: prod.id, name: prod.name, unitPrice: 25, quantity: 3, isQuickSale: false }],
        customerId: cust.id,
        discountAmount: 0,
        paymentMethod: 'credit',
        amountTendered: 75,
      },
      admin
    );
    await sqliteRepositories.customers.recordRepayment(
      { customerId: cust.id, amount: 25, paymentMethod: 'cash', notes: 'Partial bayad' },
      admin
    );

    const freshCustomer = (await sqliteRepositories.customers.getById(cust.id))!;
    const ledger = await sqliteRepositories.customers.getLedger(cust.id);
    const history = await sqliteRepositories.customers.getPurchaseHistory(cust.id);

    const html = buildCustomerLedgerReceiptHtml({
      customer: freshCustomer,
      ledger,
      transactions: history,
      settings,
      width: '58mm',
      printedBy: admin.fullName,
    });

    assert.match(html, /UTANG LEDGER STATEMENT/);
    assert.match(html, /Aling Rosa/);
    assert.match(html, new RegExp(sale.receiptNumber));
    assert.match(html, /Sardines Can 155g/);
    assert.match(html, /Partial bayad/);
    assert.match(html, /50\.00/);
  });

  it('allows admin to add manual/verbal utang on customer creation and on existing customers', async () => {
    // Non-admin cannot record initial manual utang.
    await assert.rejects(
      () =>
        sqliteRepositories.customers.create(
          {
            name: 'Mang Ben',
            initialUtangAmount: 100,
            initialUtangNotes: 'Verbal utang',
          },
          cashier
        ),
      /admin/i
    );

    // Admin registers a new customer with an opening verbal utang balance.
    const created = await sqliteRepositories.customers.create(
      {
        name: 'Mang Ben',
        phone: '09175551234',
        initialUtangAmount: 150,
        initialUtangNotes: '2kg rice (verbal)',
      },
      admin
    );
    const initialStats = (await sqliteRepositories.customers.getById(created.id))!;
    assert.equal(initialStats.utangBalance, 150);
    assert.equal(initialStats.totalUtangCharged, 150);

    // Non-admin cannot record additional manual utang.
    await assert.rejects(
      () =>
        sqliteRepositories.customers.recordManualUtang(
          { customerId: created.id, amount: 50, notes: 'Verbal snacks' },
          cashier
        ),
      /admin/i
    );

    // Admin adds another verbal/manual utang charge.
    const added = await sqliteRepositories.customers.recordManualUtang(
      {
        customerId: created.id,
        amount: 85,
        notes: '1x coffee, 1x sugar (verbal)',
        referenceNumber: 'NB-12',
      },
      admin
    );
    assert.equal(added.entryType, 'utang_charge');
    assert.equal(added.saleId, null);
    assert.equal(added.amount, 85);
    assert.equal(added.balanceAfter, 235);

    const updatedStats = (await sqliteRepositories.customers.getById(created.id))!;
    assert.equal(updatedStats.utangBalance, 235);

    const settings = await sqliteRepositories.settings.get();
    const ledger = await sqliteRepositories.customers.getLedger(created.id);
    const statementHtml = buildCustomerLedgerReceiptHtml({
      customer: updatedStats,
      ledger,
      transactions: [],
      settings,
      width: '58mm',
      printedBy: admin.fullName,
    });
    assert.match(statementHtml, /MANUAL UTANG/);
    assert.match(statementHtml, /1x coffee, 1x sugar \(verbal\)/);
    assert.match(statementHtml, /235\.00/);
  });

  it('supports soft delete, restore, hard delete, and bulk delete across products, categories, inventory, and customers', async () => {
    const catA = await sqliteRepositories.categories.create({ name: 'Beverages' }, admin);
    const catB = await sqliteRepositories.categories.create({ name: 'Empty Dept' }, admin);
    const catC = await sqliteRepositories.categories.create({ name: 'Seasonal' }, admin);

    const p1 = await sqliteRepositories.products.create(
      {
        name: 'Orange Juice 250ml',
        sku: 'BEV-OJ-001',
        barcode: '4801111111111',
        categoryId: catA.id,
        costPrice: 10,
        sellingPrice: 18,
        packagingType: 'piece',
        piecesPerPack: 1,
        initialStock: 10,
        reorderLevel: 2,
        unitOfMeasurement: 'bottle',
      },
      admin
    );
    const p2 = await sqliteRepositories.products.create(
      {
        name: 'Apple Juice 250ml',
        sku: 'BEV-AJ-001',
        barcode: '4802222222222',
        categoryId: catA.id,
        costPrice: 10,
        sellingPrice: 18,
        packagingType: 'piece',
        piecesPerPack: 1,
        initialStock: 8,
        reorderLevel: 2,
        unitOfMeasurement: 'bottle',
      },
      admin
    );

    const cust1 = await sqliteRepositories.customers.create(
      { name: 'Customer One', initialUtangAmount: 40, initialUtangNotes: 'Opening utang' },
      admin
    );
    const cust2 = await sqliteRepositories.customers.create({ name: 'Customer Two' }, admin);

    // Record a sale for p1 so p1 has stock_movements + sale_items history.
    const sale = await sqliteRepositories.transactions.createSale(
      {
        items: [{ productId: p1.id, name: p1.name, unitPrice: 18, quantity: 2, isQuickSale: false }],
        customerId: cust1.id,
        discountAmount: 0,
        paymentMethod: 'cash',
        amountTendered: 36,
      },
      admin
    );

    // Bulk soft-delete both products: both disappear from Products, Inventory, and barcode lookup.
    const prodSoft = await sqliteRepositories.products.softDelete([p1.id, p2.id], admin);
    assert.equal(prodSoft.processedIds.length, 2);
    assert.equal((await sqliteRepositories.products.getAll()).length, 0);
    assert.equal((await sqliteRepositories.inventory.getAll()).length, 0);
    assert.equal(await sqliteRepositories.products.findByBarcode('4801111111111'), null);
    assert.equal((await sqliteRepositories.products.getDeleted()).length, 2);

    // Restore p1 only -> p1 returns to Products & Inventory with remaining stock 8 pcs.
    const prodRestored = await sqliteRepositories.products.restore([p1.id], admin);
    assert.deepEqual(prodRestored.processedIds, [p1.id]);
    assert.equal((await sqliteRepositories.products.getAll()).length, 1);
    assert.equal((await sqliteRepositories.inventory.getAll())[0].quantityOnHand, 8);
    assert.equal((await sqliteRepositories.products.getDeleted()).length, 1);

    // Soft-delete p1 again and hard-delete both p1 and p2 (must succeed even with stock_movements and past sale).
    await sqliteRepositories.products.softDelete([p1.id], admin);
    const prodHard = await sqliteRepositories.products.hardDelete([p1.id, p2.id], admin);
    assert.equal(prodHard.processedIds.length, 2);
    assert.equal((await sqliteRepositories.products.getDeleted()).length, 0);
    // Past sale receipt snapshot remains intact after product hard delete.
    const savedSale = await sqliteRepositories.transactions.getById(sale.id);
    assert.ok(savedSale);
    assert.equal(savedSale.items[0].productNameSnapshot, 'Orange Juice 250ml');

    // Bulk soft-delete categories (catB and catC), restore catB, hard-delete catC.
    const catSoft = await sqliteRepositories.categories.softDelete([catB.id, catC.id], null, admin);
    assert.equal(catSoft.processedIds.length, 2);
    assert.equal((await sqliteRepositories.categories.getDeleted()).length, 2);
    await sqliteRepositories.categories.restore([catB.id], admin);
    assert.equal((await sqliteRepositories.categories.getDeleted()).length, 1);
    const catHard = await sqliteRepositories.categories.hardDelete([catC.id], admin);
    assert.deepEqual(catHard.processedIds, [catC.id]);
    assert.equal((await sqliteRepositories.categories.getDeleted()).length, 0);

    // Bulk soft-delete customers, restore cust1 (utang balance 40 preserved), hard-delete cust2.
    const custSoft = await sqliteRepositories.customers.softDelete([cust1.id, cust2.id], admin);
    assert.equal(custSoft.processedIds.length, 2);
    assert.equal((await sqliteRepositories.customers.getAll()).length, 0);
    assert.equal((await sqliteRepositories.customers.getDeleted()).length, 2);

    await sqliteRepositories.customers.restore([cust1.id], admin);
    const restoredCust1 = (await sqliteRepositories.customers.getById(cust1.id))!;
    assert.equal(restoredCust1.utangBalance, 40);

    const custHard = await sqliteRepositories.customers.hardDelete([cust2.id], admin);
    assert.deepEqual(custHard.processedIds, [cust2.id]);
    assert.equal((await sqliteRepositories.customers.getDeleted()).length, 0);
  });

  it('updates admin override PIN, rejects invalid PINs, and clears PIN on demotion', async () => {
    assert.ok(await sqliteRepositories.users.verifyAdminAuthorization('admin', '1234'));

    await assert.rejects(
      () => sqliteRepositories.users.update(admin.id, { overridePin: '12' }, admin),
      /4 to 6 digits/i
    );

    await sqliteRepositories.users.update(admin.id, { overridePin: '987654' }, admin);
    assert.equal(await sqliteRepositories.users.verifyAdminAuthorization('admin', '1234'), null);
    assert.ok(await sqliteRepositories.users.verifyAdminAuthorization('admin', '987654'));

    const secondAdmin = await sqliteRepositories.users.create(
      {
        fullName: 'Second Admin',
        username: 'admin2',
        email: 'admin2@store.local',
        role: 'admin',
        password: 'password123',
        overridePin: '5678',
      },
      admin
    );
    assert.ok(await sqliteRepositories.users.verifyAdminAuthorization('admin2', '5678'));

    await sqliteRepositories.users.update(secondAdmin.id, { role: 'user' }, admin);
    assert.equal(await sqliteRepositories.users.verifyAdminAuthorization('admin2', '5678'), null);
  });

  it('saves a pre-restore safety snapshot before overwriting the active SQLite database', async () => {
    const cat = await sqliteRepositories.categories.create({ name: 'Before Backup' }, admin);
    const backupDir = path.join(tmpDir, 'backups');
    const bak = runRotatingAutoBackup(backupDir, 5, true);
    assert.equal(fs.existsSync(bak.filePath), true);

    await sqliteRepositories.categories.create({ name: 'Created After Backup' }, admin);
    assert.equal((await sqliteRepositories.categories.getAll()).length, 2);

    const safetyDir = path.join(tmpDir, 'safety-backups');
    const restored = restoreDatabaseFrom(
      bak.filePath,
      () => initializeSchemaAndBootstrap(),
      { safetyBackupDir: safetyDir }
    );
    assert.ok(restored.safetyBackupPath);
    assert.equal(fs.existsSync(restored.safetyBackupPath), true);
    assert.equal((await sqliteRepositories.categories.getAll()).length, 1);
    assert.equal((await sqliteRepositories.categories.getById(cat.id))?.name, 'Before Backup');

    // Restoring the safety snapshot recovers the category created after the earlier backup.
    restoreDatabaseFrom(restored.safetyBackupPath, () => initializeSchemaAndBootstrap());
    assert.equal((await sqliteRepositories.categories.getAll()).length, 2);
  });
});

describe('Phase 1 Security & Data Integrity Blockers', () => {
  it('rounds positive and negative currency values accurately and guards NaN', () => {
    assert.equal(roundCurrency(35.855), 35.86);
    assert.equal(roundCurrency(1.005), 1.01);
    assert.equal(roundCurrency(-35.855), -35.86);
    assert.equal(roundCurrency(Number.NaN), 0);
  });

  it('neutralizes CSV formula injection prefixes', () => {
    assert.equal(escapeCsvCell('=CMD()'), "'=CMD()");
    assert.equal(escapeCsvCell('+1+1'), "'+1+1");
    assert.equal(escapeCsvCell('-1+1'), "'-1+1");
    assert.equal(escapeCsvCell('-100'), '-100');
    assert.equal(escapeCsvCell('@SUM(A1)'), "'@SUM(A1)");
    assert.equal(escapeCsvCell('\t=2+2'), "\"'\t=2+2\"");
    assert.equal(escapeCsvCell('Normal Name'), 'Normal Name');
  });

  it('allows 100%-discounted sales (totalAmount === 0) and rejects split mismatches or duplicate methods', async () => {
    const zeroResolved = resolveSalePayments(
      {
        items: [],
        paymentMethod: 'cash',
        amountTendered: 0,
      },
      0,
      false
    );
    assert.equal(zeroResolved.legs.length, 1);
    assert.equal(zeroResolved.legs[0].amountDue, 0);

    assert.throws(
      () =>
        resolveSalePayments(
          {
            items: [],
            paymentMethod: 'split',
            amountTendered: 99.99,
            payments: [
              { method: 'cash', amount: 50, amountTendered: 50 },
              { method: 'ewallet', amount: 49.99, amountTendered: 49.99 },
            ],
          },
          100,
          false
        ),
      /must match sale total/i
    );

    assert.throws(
      () =>
        resolveSalePayments(
          {
            items: [],
            paymentMethod: 'split',
            amountTendered: 100,
            payments: [
              { method: 'cash', amount: 60, amountTendered: 60 },
              { method: 'cash', amount: 40, amountTendered: 40 },
            ],
          },
          100,
          false
        ),
      /duplicate payment method/i
    );
  });

  it('blocks Quick-Sale bypass (productId null), fractional quantities, and NaN inputs', async () => {
    const current = await sqliteRepositories.settings.get();
    await sqliteRepositories.settings.update(
      { ...current, pos: { ...current.pos, enableQuickSale: false } },
      admin
    );

    await assert.rejects(
      () =>
        sqliteRepositories.transactions.createSale(
          {
            items: [
              {
                productId: null,
                name: 'Sneaky Quick Sale',
                sku: null,
                barcode: null,
                categoryName: 'Quick Sale',
                unitPrice: 25,
                costPrice: 0,
                quantity: 1,
                isQuickSale: false,
              },
            ],
            paymentMethod: 'cash',
            amountTendered: 25,
          },
          cashier
        ),
      /Quick Sale items are disabled/i
    );

    const cat = await sqliteRepositories.categories.create({ name: 'Snacks' }, admin);
    const prod = await sqliteRepositories.products.create(
      {
        name: 'Crackers',
        sku: 'SNK-001',
        categoryId: cat.id,
        costPrice: 5,
        sellingPrice: 10,
        unitOfMeasurement: 'pcs',
        initialStock: 10,
        reorderLevel: 2,
      },
      admin
    );

    await assert.rejects(
      () =>
        sqliteRepositories.transactions.createSale(
          {
            items: [
              {
                productId: prod.id,
                name: prod.name,
                sku: prod.sku,
                barcode: prod.barcode,
                categoryName: prod.categoryName,
                unitPrice: prod.sellingPrice,
                costPrice: prod.costPrice,
                quantity: 0.5,
                isQuickSale: false,
              },
            ],
            paymentMethod: 'cash',
            amountTendered: 10,
          },
          cashier
        ),
      /Invalid quantity/i
    );

    await assert.rejects(
      () =>
        sqliteRepositories.transactions.createSale(
          {
            items: [
              {
                productId: prod.id,
                name: prod.name,
                sku: prod.sku,
                barcode: prod.barcode,
                categoryName: prod.categoryName,
                unitPrice: prod.sellingPrice,
                costPrice: prod.costPrice,
                quantity: Number.NaN,
                isQuickSale: false,
              },
            ],
            paymentMethod: 'cash',
            amountTendered: 10,
          },
          cashier
        ),
      /Invalid quantity/i
    );

    await assert.rejects(
      () =>
        sqliteRepositories.products.create(
          {
            name: 'Bad Price Item',
            sku: 'BAD-001',
            categoryId: cat.id,
            costPrice: Number.NaN,
            sellingPrice: 10,
            unitOfMeasurement: 'pcs',
            initialStock: 1,
            reorderLevel: 1,
          },
          admin
        ),
      /valid/i
    );

    await assert.rejects(
      () =>
        sqliteRepositories.inventory.adjustStock(
          {
            productId: prod.id,
            adjustmentType: 'unknown_mode' as 'stock_in',
            quantity: 5,
            reason: 'Invalid mode test',
          },
          admin
        ),
      /Invalid adjustment type/i
    );
  });

  it('keeps customer utang ledger balance consistent when voiding after a partial repayment', async () => {
    const cat = await sqliteRepositories.categories.create({ name: 'Groceries' }, admin);
    const prod = await sqliteRepositories.products.create(
      {
        name: 'Rice 2kg',
        sku: 'RCE-001',
        categoryId: cat.id,
        costPrice: 80,
        sellingPrice: 100,
        unitOfMeasurement: 'pcs',
        initialStock: 20,
        reorderLevel: 2,
      },
      admin
    );
    const cust = await sqliteRepositories.customers.create({ name: 'Mang Jose' }, admin);

    const sale1 = await sqliteRepositories.transactions.createSale(
      {
        items: [
          {
            productId: prod.id,
            name: prod.name,
            sku: prod.sku,
            barcode: prod.barcode,
            categoryName: prod.categoryName,
            unitPrice: 100,
            costPrice: 80,
            quantity: 1,
            isQuickSale: false,
          },
        ],
        customerId: cust.id,
        paymentMethod: 'credit',
        amountTendered: 100,
      },
      cashier
    );

    await sqliteRepositories.customers.recordRepayment(
      { customerId: cust.id, amount: 60, paymentMethod: 'cash' },
      cashier
    );

    await sqliteRepositories.transactions.voidTransaction(sale1.id, 'Customer returned item', admin);

    const afterVoid = (await sqliteRepositories.customers.getById(cust.id))!;
    assert.equal(afterVoid.utangBalance, 0);

    // Subsequent charge must agree between customer.utangBalance and ledger.balanceAfter.
    await sqliteRepositories.customers.recordManualUtang(
      { customerId: cust.id, amount: 80, notes: 'New utang after void' },
      admin
    );
    const afterNewCharge = (await sqliteRepositories.customers.getById(cust.id))!;
    const ledger = await sqliteRepositories.customers.getLedger(cust.id);
    assert.equal(afterNewCharge.utangBalance, 80);
    assert.equal(ledger[0].balanceAfter, 80);
  });

  it('blocks self-deactivation and last-admin deactivation via users.update, and validates PIN on create', async () => {
    await assert.rejects(
      () => sqliteRepositories.users.update(admin.id, { isActive: false }, admin),
      /own active session|last active admin/i
    );

    const secondAdmin = await sqliteRepositories.users.create(
      {
        fullName: 'Backup Admin',
        username: 'admin_b',
        email: 'admin_b@store.local',
        role: 'admin',
        password: 'password123',
      },
      admin
    );
    await sqliteRepositories.users.toggleActive(secondAdmin.id, false, admin);

    // Demoting an already-inactive admin while one active admin remains must succeed.
    const demoted = await sqliteRepositories.users.update(secondAdmin.id, { role: 'user' }, admin);
    assert.equal(demoted.role, 'user');

    await assert.rejects(
      () =>
        sqliteRepositories.users.create(
          {
            fullName: 'Cashier With Pin',
            username: 'cashier_pin',
            email: 'cashier_pin@store.local',
            role: 'user',
            password: 'password123',
            overridePin: '1234',
          },
          admin
        ),
      /admin/i
    );
  });

  it('guards backup and restore against self-overwrite and rolls back on restore failure', async () => {
    assert.throws(() => backupDatabaseTo(dbPath), /active database/i);
    assert.throws(
      () => restoreDatabaseFrom(dbPath, () => initializeSchemaAndBootstrap()),
      /active database/i
    );

    const cat = await sqliteRepositories.categories.create({ name: 'Keep Safe' }, admin);
    const bakPath = path.join(tmpDir, 'valid-backup.db');
    backupDatabaseTo(bakPath);

    await sqliteRepositories.categories.create({ name: 'Live Post Backup' }, admin);
    const safetyDir = path.join(tmpDir, 'safety');

    assert.throws(
      () =>
        restoreDatabaseFrom(
          bakPath,
          () => {
            throw new Error('Simulated post-restore migration error');
          },
          { safetyBackupDir: safetyDir }
        ),
      /Simulated post-restore migration error/i
    );

    // Rollback must have reopened and restored the pre-restore live database state.
    const catsAfterRollback = await sqliteRepositories.categories.getAll();
    assert.equal(catsAfterRollback.length, 2);
    assert.ok(catsAfterRollback.some((c) => c.id === cat.id));
  });

  it('handles unknown user roles safely in hasPermission without throwing', () => {
    const malformed = { ...cashier, role: 'corrupted' as unknown as PublicUser['role'] };
    assert.equal(hasPermission(malformed, 'access_pos'), false);
    assert.equal(hasPermission({ ...cashier, isActive: false }, 'access_pos'), false);
  });

  it('enforces Electron security helpers for dev URL, navigation, print CSP, backup dir, and rate limiting', () => {
    assert.equal(resolveTrustedDevServerUrl('http://127.0.0.1:5173', false), 'http://127.0.0.1:5173/');
    assert.equal(resolveTrustedDevServerUrl('http://127.0.0.1:5173', true), null);
    assert.equal(resolveTrustedDevServerUrl('https://evil.example.com', false), null);

    assert.equal(isAllowedNavigationUrl('file:///C:/app/index.html', null), true);
    assert.equal(isAllowedNavigationUrl('https://evil.example.com', 'http://127.0.0.1:5173/'), false);
    assert.equal(isAllowedNavigationUrl('http://127.0.0.1:5173/pos', 'http://127.0.0.1:5173/'), true);

    const sanitizedHtml = injectStrictPrintCsp(
      '<html><head></head><body><script>alert(1)</script><p>Receipt</p></body></html>'
    );
    assert.equal(sanitizedHtml.includes('<script'), false);
    assert.equal(sanitizedHtml.includes("script-src 'none'"), true);

    assert.throws(() => sanitizeBackupDirectory('../outside'), /traversal/i);
    assert.throws(() => sanitizeBackupDirectory('C:\\Windows\\System32'), /system folder/i);

    const limiter = new AuthRateLimiter({ maxAttempts: 3, baseLockoutMs: 10000 });
    limiter.recordFailure('login:admin', 1000);
    limiter.recordFailure('login:admin', 2000);
    limiter.recordFailure('login:admin', 3000);
    assert.throws(() => limiter.assertAllowed('login:admin', 4000), /Too many failed attempts/i);
    limiter.assertAllowed('login:admin', 14000);
    limiter.recordSuccess('login:admin');
    limiter.assertAllowed('login:admin', 14000);
  });
});

describe('Phase 2 POS Reliability & Catalog Sync', () => {
  it('does not falsely truncate valid 12-digit numeric barcodes with repeating 6-digit halves', () => {
    const valid12 = analyzeBarcodeInput('480123480123');
    assert.equal(valid12.status, 'valid');
    assert.equal(valid12.code, '480123480123');

    const valid13 = analyzeBarcodeInput('4801234801239');
    assert.equal(valid13.status, 'valid');
    assert.equal(valid13.code, '4801234801239');

    // Genuine doubled EAN-8 (16 digits) and EAN-13 (26 digits) are still detected.
    const doubledEan8 = analyzeBarcodeInput('4801234548012345');
    assert.equal(doubledEan8.status, 'duplicate_scan');
    assert.equal(doubledEan8.code, '48012345');
  });

  it('re-syncs cart and resumed held-cart lines with updated catalog prices, stock, and active status', () => {
    const baseProd: ProductWithInventory = {
      id: 'prod-sync-1',
      name: 'Coffee Sachet',
      sku: 'COF-001',
      barcode: '4801111222233',
      categoryId: 'cat-1',
      categoryName: 'Beverages',
      description: null,
      costPrice: 6,
      sellingPrice: 10,
      packagingType: 'piece',
      piecesPerPack: 1,
      wholesalePackPrice: null,
      retailPackPrice: null,
      unitOfMeasurement: 'pcs',
      imageUrl: null,
      isActive: true,
      quantityOnHand: 10,
      reorderLevel: 2,
      stockStatus: 'in_stock',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      deletedAt: null,
    };

    const inactiveProd: ProductWithInventory = {
      ...baseProd,
      id: 'prod-sync-2',
      name: 'Discontinued Soda',
      sku: 'SOD-001',
      barcode: '4809999888877',
    };

    let items = addProductToCartItems([], baseProd, true, { quantity: 5 }).items;
    items = addProductToCartItems(items, inactiveProd, true, { quantity: 1 }).items;

    // Catalog now has updated price (12), lower stock (3), and inactive second product.
    const liveCatalog: ProductWithInventory[] = [
      { ...baseProd, sellingPrice: 12, costPrice: 7, quantityOnHand: 3 },
      { ...inactiveProd, isActive: false },
    ];

    const synced = syncCartItemsWithCatalog(items, liveCatalog, true);
    assert.equal(synced.changed, true);
    assert.equal(synced.items.length, 1);
    assert.equal(synced.items[0].unitPrice, 12);
    assert.equal(synced.items[0].availableStock, 3);
    assert.equal(synced.items[0].quantity, 3);
    assert.ok(synced.warnings.length >= 2);
  });
});

describe('Phase 4 Backend Performance, Data Hygiene & Cleanup', () => {
  it('supports nested runInTransaction via SAVEPOINT without SQLite nesting errors', () => {
    const outer = runInTransaction((db) => {
      db.prepare('INSERT OR REPLACE INTO sequences (name, value) VALUES (?, ?);').run('nested_outer', 1);
      assert.throws(() => {
        runInTransaction((innerDb) => {
          innerDb
            .prepare('INSERT OR REPLACE INTO sequences (name, value) VALUES (?, ?);')
            .run('nested_inner', 2);
          throw new Error('Inner rollback test');
        });
      }, /Inner rollback test/i);
      const innerRow = db.prepare('SELECT value FROM sequences WHERE name = ?;').get('nested_inner');
      const outerRow = db.prepare('SELECT value FROM sequences WHERE name = ?;').get('nested_outer');
      return { innerRow, outerRow };
    });

    assert.equal(outer.innerRow, undefined);
    assert.equal(Number(outer.outerRow?.value), 1);
  });

  it('blocks hard-deleting customers with outstanding utang and blocks mutating trashed customers or categories', async () => {
    const cust = await sqliteRepositories.customers.create(
      { name: 'Debtor Customer', initialUtangAmount: 150, initialUtangNotes: 'Initial credit' },
      admin
    );
    await sqliteRepositories.customers.softDelete([cust.id], admin);

    // Mutating a trashed customer must fail.
    await assert.rejects(
      () => sqliteRepositories.customers.update(cust.id, { name: 'Renamed In Trash' }, admin),
      /not found|trash/i
    );
    await assert.rejects(
      () =>
        sqliteRepositories.customers.recordManualUtang(
          { customerId: cust.id, amount: 50, notes: 'More credit' },
          admin
        ),
      /not found|trash/i
    );
    await assert.rejects(
      () =>
        sqliteRepositories.customers.recordRepayment(
          { customerId: cust.id, amount: 50, paymentMethod: 'cash' },
          cashier
        ),
      /not found|trash/i
    );

    // Hard-deleting a trashed customer with outstanding utang balance must be skipped.
    const hardRes = await sqliteRepositories.customers.hardDelete([cust.id], admin);
    assert.equal(hardRes.processedIds.length, 0);
    assert.equal(hardRes.skipped.length, 1);
    assert.match(hardRes.skipped[0].reason, /utang/i);

    // Trashed categories cannot be updated or toggled.
    const cat = await sqliteRepositories.categories.create({ name: 'Temporary Cat' }, admin);
    await sqliteRepositories.categories.softDelete([cat.id], null, admin);
    await assert.rejects(
      () => sqliteRepositories.categories.update(cat.id, { name: 'Edited Trash Cat' }, admin),
      /not found|trash/i
    );
    await assert.rejects(
      () => sqliteRepositories.categories.toggleActive(cat.id, false, admin),
      /not found|trash/i
    );
  });

  it('generates UUID-backed IDs and guards invalid dates in formatShortDate', () => {
    const id = generateId('prd');
    assert.match(id, /^prd_[0-9a-f-]{32,}$/i);
    assert.equal(formatShortDate('not-a-valid-date'), '—');
  });

  it('filters stock movements and activity logs accurately via SQL pushdown', async () => {
    const cat = await sqliteRepositories.categories.create({ name: 'Drinks' }, admin);
    const prod = await sqliteRepositories.products.create(
      {
        name: 'Sparkling Water',
        sku: 'DRK-SW1',
        categoryId: cat.id,
        costPrice: 10,
        sellingPrice: 20,
        unitOfMeasurement: 'bottle',
        initialStock: 5,
        reorderLevel: 2,
      },
      admin
    );
    await sqliteRepositories.inventory.adjustStock(
      {
        productId: prod.id,
        adjustmentType: 'stock_in',
        quantity: 10,
        reason: 'Supplier delivery batch 42',
      },
      admin
    );

    const stockIns = await sqliteRepositories.inventory.getMovements({
      productId: prod.id,
      movementType: 'stock_in',
      search: 'batch 42',
    });
    assert.equal(stockIns.length, 1);
    assert.equal(stockIns[0].quantityChanged, 10);

    const logs = await sqliteRepositories.activityLogs.getAll({
      action: 'stock_adjustment',
      userId: admin.id,
      search: 'batch 42',
    });
    assert.equal(logs.length, 1);
  });
});

describe('Post-Review Hardening Regression Suite', () => {
  it('migrates legacy databases missing deleted_at columns before creating soft-delete indexes', () => {
    closeDatabase();
    const legacyDbPath = path.join(tmpDir, 'legacy-pre-soft-delete.db');
    openDatabase(legacyDbPath);
    const db = getDatabase();

    // Simulate an older schema created before deleted_at and packaging columns existed.
    db.exec(`
      CREATE TABLE categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        description TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE products (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        sku TEXT NOT NULL UNIQUE,
        barcode TEXT UNIQUE,
        category_id TEXT NOT NULL REFERENCES categories(id),
        description TEXT,
        cost_price REAL NOT NULL DEFAULT 0,
        selling_price REAL NOT NULL DEFAULT 0,
        unit_of_measurement TEXT NOT NULL DEFAULT 'pcs',
        image_url TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE customers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        phone TEXT,
        email TEXT,
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    assert.doesNotThrow(() => initializeSchemaAndBootstrap());
    const prodCols = db.prepare('PRAGMA table_info(products);').all();
    assert.ok(prodCols.some((c) => String(c.name) === 'deleted_at'));
  });

  it('handles invalid date filters in inventory.getMovements without throwing', async () => {
    const rows = await sqliteRepositories.inventory.getMovements({
      startDate: 'not-a-date',
      endDate: 'also-invalid',
    });
    assert.ok(Array.isArray(rows));
  });

  it('allocates order discounts to per-product profit in SQLite reports', async () => {
    const cat = await sqliteRepositories.categories.create({ name: 'Promo' }, admin);
    const prod = await sqliteRepositories.products.create(
      {
        name: 'Promo Coffee',
        sku: 'PRM-001',
        categoryId: cat.id,
        costPrice: 60,
        sellingPrice: 100,
        unitOfMeasurement: 'pack',
        initialStock: 10,
        reorderLevel: 2,
      },
      admin
    );

    await sqliteRepositories.transactions.createSale(
      {
        items: [
          {
            productId: prod.id,
            name: prod.name,
            sku: prod.sku,
            barcode: prod.barcode,
            categoryName: prod.categoryName,
            unitPrice: 100,
            costPrice: 60,
            quantity: 1,
            isQuickSale: false,
          },
        ],
        discountAmount: 100,
        discountReason: '100% promo',
        paymentMethod: 'cash',
        amountTendered: 0,
      },
      admin
    );

    const summary = await sqliteRepositories.reports.getDashboardSummary(
      resolveDateRangePreset('today')
    );
    const row = summary.bestSellingProducts.find((p) => p.productId === prod.id);
    assert.ok(row);
    assert.equal(roundCurrency(row.profit), -60);
    assert.equal(roundCurrency(summary.kpis.totalIncome), -60);
    assert.equal(
      summary.kpis.totalNetGross,
      roundCurrency(summary.kpis.totalCost + summary.kpis.netSales)
    );
  });

  it('keeps unpaid utang out of amountTendered, rejects split leg method, and omits Tendered on full-utang receipts', async () => {
    const cust = await sqliteRepositories.customers.create({ name: 'Suki Utang' }, admin);
    const cat = await sqliteRepositories.categories.create({ name: 'Rice' }, admin);
    const prod = await sqliteRepositories.products.create(
      {
        name: 'Sinandomeng 1kg',
        sku: 'RCE-001',
        categoryId: cat.id,
        costPrice: 45,
        sellingPrice: 60,
        unitOfMeasurement: 'kg',
        initialStock: 20,
        reorderLevel: 5,
      },
      admin
    );

    assert.throws(
      () =>
        resolveSalePayments(
          {
            items: [],
            paymentMethod: 'split',
            amountTendered: 60,
          },
          60,
          true
        ),
      /cannot use method "split"/i
    );

    const resolved = resolveSalePayments(
      {
        items: [],
        paymentMethod: 'credit',
        amountTendered: 60,
      },
      60,
      true
    );
    assert.equal(resolved.totalTendered, 0);
    assert.equal(resolved.utangAmount, 60);

    const tx = await sqliteRepositories.transactions.createSale(
      {
        items: [
          {
            productId: prod.id,
            name: prod.name,
            sku: prod.sku,
            barcode: prod.barcode,
            categoryName: prod.categoryName,
            unitPrice: 60,
            costPrice: 45,
            quantity: 1,
            isQuickSale: false,
          },
        ],
        customerId: cust.id,
        paymentMethod: 'credit',
        amountTendered: 0,
      },
      cashier
    );
    assert.equal(tx.payment.amountTendered, 0);
    assert.equal(tx.utangAmount, 60);

    const settings = await sqliteRepositories.settings.get();
    const html = buildThermalReceiptHtml({ transaction: tx, settings, width: '58mm' });
    assert.match(html, /Utang Charged/);
    assert.doesNotMatch(html, /<span>Tendered<\/span>/);
  });

  it('normalizes quick sale barcode, merges pack-to-piece cart sync collisions, formats -0.001, and preserves negative CSV numbers', () => {
    const qs = createQuickSaleLine({
      name: 'Loose Ice',
      unitPrice: 5,
      quantity: 2,
      scannedCode: '   ',
    });
    assert.equal(qs.barcode, null);
    assert.equal(formatCurrency(-0.001), '₱0.00');
    assert.equal(escapeCsvCell('-15.00'), '-15.00');
    assert.equal(escapeCsvCell('-1+1'), "'-1+1");
    assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");

    const now = new Date().toISOString();
    const livePieceOnly: ProductWithInventory = {
      id: 'prd_merge',
      name: 'Sachet Coffee',
      sku: 'COF-01',
      barcode: '12345678',
      categoryId: 'cat_1',
      categoryName: 'Beverages',
      description: null,
      costPrice: 5,
      sellingPrice: 8,
      packagingType: 'piece',
      piecesPerPack: 1,
      wholesalePackPrice: null,
      retailPackPrice: null,
      unitOfMeasurement: 'pcs',
      imageUrl: null,
      isActive: true,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
      quantityOnHand: 20,
      reorderLevel: 5,
      stockStatus: 'in_stock',
      inventoryUpdatedAt: now,
    };

    const existingItems = [
      {
        lineId: 'line_piece',
        productId: 'prd_merge',
        name: 'Sachet Coffee',
        sku: 'COF-01',
        barcode: '12345678',
        categoryName: 'Beverages',
        unitPrice: 8,
        costPrice: 5,
        quantity: 2,
        saleUnit: 'piece' as const,
        priceTier: 'retail' as const,
        piecesPerUnit: 1,
        productPiecesPerPack: 12,
        retailPiecePrice: 8,
        wholesalePackPrice: 80,
        retailPackPrice: 90,
        availableStock: 20,
        isQuickSale: false,
      },
      {
        lineId: 'line_pack',
        productId: 'prd_merge',
        name: 'Sachet Coffee',
        sku: 'COF-01',
        barcode: '12345678',
        categoryName: 'Beverages',
        unitPrice: 90,
        costPrice: 60,
        quantity: 1,
        saleUnit: 'pack' as const,
        priceTier: 'retail' as const,
        piecesPerUnit: 12,
        productPiecesPerPack: 12,
        retailPiecePrice: 8,
        wholesalePackPrice: 80,
        retailPackPrice: 90,
        availableStock: 20,
        isQuickSale: false,
      },
    ];

    const synced = syncCartItemsWithCatalog(existingItems, [livePieceOnly], true);
    assert.equal(synced.items.length, 1);
    assert.equal(synced.items[0].quantity, 3);
    assert.equal(synced.items[0].saleUnit, 'piece');
    assert.ok(synced.warnings.some((w) => /unit to piece/i.test(w)));

    const distDir = path.join(tmpDir, 'dist');
    const allowedUrl = new URL(`file:///${path.join(distDir, 'index.html').replace(/\\/g, '/')}`).toString();
    const outsideUrl = new URL(`file:///${path.join(tmpDir, 'secret.txt').replace(/\\/g, '/')}`).toString();
    assert.equal(isAllowedNavigationUrl(allowedUrl, null, distDir), true);
    assert.equal(isAllowedNavigationUrl(outsideUrl, null, distDir), false);
    assert.throws(() => sanitizeBackupDirectory('C:\\ProgramData\\POS'), /protected system folder/i);
  });

  it('orders inventory with out_of_stock first, then low_stock by lowest quantity, then in_stock', async () => {
    const cat = await sqliteRepositories.categories.create({ name: 'Restock Test' }, admin);
    await sqliteRepositories.products.create(
      {
        name: 'Alpha Healthy',
        sku: 'RST-01',
        categoryId: cat.id,
        costPrice: 10,
        sellingPrice: 15,
        unitOfMeasurement: 'pcs',
        initialStock: 50,
        reorderLevel: 5,
      },
      admin
    );
    await sqliteRepositories.products.create(
      {
        name: 'Beta Low 4',
        sku: 'RST-02',
        categoryId: cat.id,
        costPrice: 10,
        sellingPrice: 15,
        unitOfMeasurement: 'pcs',
        initialStock: 4,
        reorderLevel: 5,
      },
      admin
    );
    await sqliteRepositories.products.create(
      {
        name: 'Gamma Low 1',
        sku: 'RST-03',
        categoryId: cat.id,
        costPrice: 10,
        sellingPrice: 15,
        unitOfMeasurement: 'pcs',
        initialStock: 1,
        reorderLevel: 5,
      },
      admin
    );
    await sqliteRepositories.products.create(
      {
        name: 'Zeta Out Of Stock',
        sku: 'RST-04',
        categoryId: cat.id,
        costPrice: 10,
        sellingPrice: 15,
        unitOfMeasurement: 'pcs',
        initialStock: 0,
        reorderLevel: 5,
      },
      admin
    );

    const list = await sqliteRepositories.inventory.getAll({ categoryId: cat.id });
    assert.deepEqual(
      list.map((p) => p.sku),
      ['RST-04', 'RST-03', 'RST-02', 'RST-01']
    );
  });
});
