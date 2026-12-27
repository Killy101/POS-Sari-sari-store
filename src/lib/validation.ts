import { z } from 'zod';
import { analyzeBarcodeInput } from './barcode';

export const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username or email is required'),
  password: z.string().min(1, 'Password is required'),
});

export const UNIT_OF_MEASUREMENT_OPTIONS = [
  { value: 'pcs', label: 'By Piece (pcs)' },
  { value: 'pack', label: 'By Pack (pack)' },
  { value: 'box', label: 'By Box (box)' },
  { value: 'bottle', label: 'By Bottle (bottle)' },
  { value: 'can', label: 'By Can (can)' },
  { value: 'sachet', label: 'By Sachet (sachet)' },
  { value: 'kg', label: 'By Kilogram (kg)' },
  { value: 'liter', label: 'By Liter (liter)' },
] as const;

const optionalNonNegativePrice = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? null : Number(v)),
  z.number().min(0, 'Price cannot be negative').nullable()
);

export const productFormSchema = z
  .object({
    name: z.string().trim().min(2, 'Product name must be at least 2 characters'),
    sku: z.string().trim().optional(),
    barcode: z
      .string()
      .trim()
      .optional()
      .superRefine((v, ctx) => {
        if (!v) return;
        const result = analyzeBarcodeInput(v);
        if (result.status !== 'valid') {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message:
              result.message ?? 'Barcode must be 4 to 48 alphanumeric or dash characters',
          });
        }
      }),
    categoryId: z.string().min(1, 'Category is required'),
    description: z.string().trim().optional(),
    packagingType: z.enum(['piece', 'pack']).default('piece'),
    piecesPerPack: z.coerce.number().int().min(1, 'Pieces per pack must be at least 1').default(1),
    costPrice: z.coerce.number().min(0, 'Cost price cannot be negative'),
    sellingPrice: z.coerce.number().min(0.01, 'Retail price per piece must be greater than zero'),
    wholesalePackPrice: optionalNonNegativePrice.optional(),
    retailPackPrice: optionalNonNegativePrice.optional(),
    initialStock: z.coerce.number().int().min(0, 'Initial stock cannot be negative'),
    initialStockUnit: z.enum(['piece', 'pack']).default('piece'),
    reorderLevel: z.coerce.number().int().min(0, 'Reorder level cannot be negative'),
    unitOfMeasurement: z.string().trim().min(1, 'Unit is required'),
    isActive: z.boolean().default(true),
    priceChangeReason: z.string().trim().optional(),
  })
  .superRefine((data, ctx) => {
    const sku = data.sku?.trim() ?? '';
    if (sku && sku.length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sku'],
        message: 'SKU must be at least 2 characters',
      });
    }
    if (data.packagingType === 'pack') {
      if (!Number.isInteger(data.piecesPerPack) || data.piecesPerPack < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['piecesPerPack'],
          message: 'Pack products must have at least 2 pieces per pack',
        });
      }
      if (
        data.wholesalePackPrice === null ||
        data.wholesalePackPrice === undefined ||
        data.wholesalePackPrice <= 0
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['wholesalePackPrice'],
          message: 'Wholesale price per pack must be greater than zero',
        });
      }
      if (
        data.retailPackPrice !== null &&
        data.retailPackPrice !== undefined &&
        data.retailPackPrice <= 0
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['retailPackPrice'],
          message: 'Retail price per pack must be greater than zero when provided',
        });
      }
    }
  });

export const quickSaleSchema = z.object({
  name: z.string().trim().min(2, 'Item name is required'),
  sellingPrice: z.coerce.number().min(0.01, 'Price must be greater than zero'),
  quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1'),
});

export const categoryFormSchema = z.object({
  name: z.string().trim().min(2, 'Category name must be at least 2 characters'),
  description: z.string().trim().optional(),
  isActive: z.boolean().default(true),
});

export const stockAdjustmentSchema = z
  .object({
    productId: z.string().min(1, 'Select a product'),
    adjustmentType: z.enum(['stock_in', 'adjustment_add', 'adjustment_deduct', 'correction']),
    unitType: z.enum(['piece', 'pack']).default('piece'),
    piecesPerPack: z.coerce.number().int().min(1, 'Pieces per pack must be at least 1').default(1),
    quantity: z.coerce.number().int().min(0, 'Quantity must be 0 or greater'),
    reason: z.string().trim().min(3, 'Provide a clear reason for this adjustment'),
    referenceNumber: z.string().trim().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.unitType === 'pack' && data.piecesPerPack < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['piecesPerPack'],
        message: 'Enter at least 2 pieces per pack',
      });
    }
    if (data.adjustmentType !== 'correction' && data.quantity <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['quantity'],
        message: 'Quantity must be greater than zero',
      });
    }
  });

export const customerFormSchema = z.object({
  name: z.string().trim().min(2, 'Customer name is required'),
  phone: z.string().trim().optional(),
  email: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || z.string().email().safeParse(v).success, {
      message: 'Enter a valid email address',
    }),
  address: z.string().trim().optional(),
  notes: z.string().trim().optional(),
});

export const createUserSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required'),
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .regex(/^[a-zA-Z0-9._-]+$/, 'Letters, numbers, dots, dashes, and underscores only'),
  email: z.string().trim().email('Valid email address is required'),
  role: z.enum(['admin', 'user']),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  overridePin: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\d{4,6}$/.test(v), {
      message: 'Override PIN must be 4 to 6 digits',
    }),
});

export const updateUserSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required'),
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .regex(/^[a-zA-Z0-9._-]+$/, 'Letters, numbers, dots, dashes, and underscores only'),
  email: z.string().trim().email('Valid email address is required'),
  role: z.enum(['admin', 'user']),
  overridePin: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\d{4,6}$/.test(v), {
      message: 'Override PIN must be 4 to 6 digits',
    }),
});

export const resetPasswordSchema = z
  .object({
    password: z.string().min(6, 'New password must be at least 6 characters'),
    confirmPassword: z.string().min(6, 'Confirm the new password'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });
