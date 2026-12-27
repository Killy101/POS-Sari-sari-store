import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import type {
  CategoryWithCount,
  PackagingType,
  ProductWithInventory,
  PublicUser,
} from '@/types/models';
import { repositories } from '@/data/repositories';
import { hasPermission } from '@/services/authService';
import { useAppStore } from '@/store/useAppStore';
import {
  cn,
  findDuplicateByName,
  formatCurrency,
  formatDecimalInput,
  generateSkuFromProductAndCategory,
} from '@/lib/utils';
import { productFormSchema, UNIT_OF_MEASUREMENT_OPTIONS } from '@/lib/validation';
import { useBarcodeFieldGuard } from '@/hooks/useBarcodeFieldGuard';
import type { BarcodeProductCandidate } from '@/lib/barcode';
import {
  InlineCategorySelect,
  PackagingModeSelector,
  PackPricingFields,
} from '@/components/products/ProductPackagingSection';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface ProductFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: ProductWithInventory | null;
  categories: CategoryWithCount[];
  defaultReorderLevel: number;
  actor: PublicUser;
  onSaved: () => void;
  onCategoryCreated?: () => void;
}

export function ProductFormDialog({
  open,
  onOpenChange,
  product,
  categories,
  defaultReorderLevel,
  actor,
  onSaved,
  onCategoryCreated,
}: ProductFormDialogProps) {
  const symbol = useAppStore((s) => s.settings?.general.currencySymbol ?? '₱');
  const isEdit = Boolean(product);
  const canCreateCategory = hasPermission(actor, 'manage_categories');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [categoryList, setCategoryList] = useState<CategoryWithCount[]>(categories);
  const [existingSkus, setExistingSkus] = useState<string[]>([]);
  const [existingProducts, setExistingProducts] = useState<BarcodeProductCandidate[]>([]);
  const [skuManuallyEdited, setSkuManuallyEdited] = useState(false);

  const form = useForm({
    resolver: zodResolver(productFormSchema),
    defaultValues: {
      name: '',
      sku: '',
      barcode: '',
      categoryId: categories[0]?.id ?? '',
      description: '',
      packagingType: 'piece' as PackagingType,
      piecesPerPack: 1,
      costPrice: 0,
      sellingPrice: 0,
      wholesalePackPrice: null as number | null,
      retailPackPrice: null as number | null,
      initialStock: 0,
      initialStockUnit: 'piece' as PackagingType,
      reorderLevel: defaultReorderLevel,
      unitOfMeasurement: 'pcs',
      isActive: true,
      priceChangeReason: '',
    },
  });

  const {
    barcodeNotice,
    resetGuard,
    handleBarcodeChange,
    handleBarcodeKeyDown,
    validateBeforeSubmit,
  } = useBarcodeFieldGuard({
    existingProducts,
    excludeProductId: product?.id,
    setBarcodeValue: (val) => form.setValue('barcode', val, { shouldValidate: true }),
  });

  useEffect(() => {
    setCategoryList(categories);
  }, [categories]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setErrorMsg(null);
    setSkuManuallyEdited(false);
    resetGuard(product?.barcode ?? '');
    void repositories.products
      .getAll()
      .then((list) => {
        if (!active) return;
        setExistingProducts(list.map((p) => ({ id: p.id, name: p.name, barcode: p.barcode })));
        setExistingSkus(list.filter((p) => p.id !== product?.id).map((p) => p.sku));
      })
      .catch(() => {
        if (!active) return;
        setExistingProducts([]);
        setExistingSkus([]);
      });
    if (product) {
        form.reset({
          name: product.name,
          sku: product.sku,
          barcode: product.barcode ?? '',
          categoryId: product.categoryId,
          description: product.description ?? '',
          packagingType: product.packagingType ?? 'piece',
          piecesPerPack: product.packagingType === 'pack' ? Math.max(2, product.piecesPerPack) : 1,
          costPrice: formatDecimalInput(product.costPrice, { min: 0 }) as unknown as number,
          sellingPrice: formatDecimalInput(product.sellingPrice, { min: 0 }) as unknown as number,
          wholesalePackPrice:
            product.wholesalePackPrice !== null && product.wholesalePackPrice !== undefined
              ? (formatDecimalInput(product.wholesalePackPrice, { min: 0 }) as unknown as number)
              : null,
          retailPackPrice:
            product.retailPackPrice !== null && product.retailPackPrice !== undefined
              ? (formatDecimalInput(product.retailPackPrice, { min: 0 }) as unknown as number)
              : null,
          initialStock: product.quantityOnHand,
          initialStockUnit: 'piece',
          reorderLevel: product.reorderLevel,
          unitOfMeasurement: product.unitOfMeasurement,
          isActive: product.isActive,
          priceChangeReason: '',
        });
      } else {
        form.reset({
          name: '',
          sku: '',
          barcode: '',
          categoryId: categories.find((c) => c.isActive)?.id ?? categories[0]?.id ?? '',
          description: '',
          packagingType: 'piece',
          piecesPerPack: 1,
          costPrice: '0.00' as unknown as number,
          sellingPrice: '0.00' as unknown as number,
          wholesalePackPrice: null,
          retailPackPrice: null,
          initialStock: 0,
          initialStockUnit: 'piece',
          reorderLevel: defaultReorderLevel,
          unitOfMeasurement: 'pcs',
          isActive: true,
          priceChangeReason: '',
        });
      }
    return () => {
      active = false;
    };
    // Reset only when opening or switching product so inline category creation preserves typed inputs.
  }, [open, product, defaultReorderLevel]);

  const watchedName = form.watch('name');
  const watchedCategoryId = form.watch('categoryId');
  const watchedBarcode = form.watch('barcode');
  const watchedPackagingType = form.watch('packagingType') as PackagingType;
  const watchedPiecesPerPack = Math.max(1, Number(form.watch('piecesPerPack')) || 1);
  const watchedInitialStock = Math.max(0, Math.floor(Number(form.watch('initialStock')) || 0));
  const watchedInitialStockUnit = form.watch('initialStockUnit') as PackagingType;
  const watchedCost = Number(form.watch('costPrice')) || 0;
  const watchedPrice = Number(form.watch('sellingPrice')) || 0;
  const watchedUnit = form.watch('unitOfMeasurement');

  const isPack = watchedPackagingType === 'pack';
  const equivalentInitialPieces =
    isPack && watchedInitialStockUnit === 'pack'
      ? watchedInitialStock * watchedPiecesPerPack
      : watchedInitialStock;

  const priceChanged =
    isEdit &&
    product &&
    (watchedCost !== product.costPrice || watchedPrice !== product.sellingPrice);

  const hasCustomUnit =
    Boolean(watchedUnit) && !UNIT_OF_MEASUREMENT_OPTIONS.some((u) => u.value === watchedUnit);

  const duplicateProductName = findDuplicateByName(existingProducts, watchedName, product?.id);

  // Auto-generate SKU from product and category when no barcode is entered.
  useEffect(() => {
    if (!open || isEdit || skuManuallyEdited) return;
    if (watchedBarcode?.trim()) {
      form.setValue('sku', '', { shouldValidate: false });
      return;
    }
    const nameTrimmed = watchedName.trim();
    const selectedCategory = categoryList.find((c) => c.id === watchedCategoryId);
    if (nameTrimmed.length >= 2 && selectedCategory) {
      const generated = generateSkuFromProductAndCategory(
        nameTrimmed,
        selectedCategory.name,
        existingSkus
      );
      form.setValue('sku', generated, { shouldValidate: false });
    } else {
      form.setValue('sku', '', { shouldValidate: false });
    }
  }, [open, isEdit, skuManuallyEdited, watchedName, watchedCategoryId, watchedBarcode, categoryList, existingSkus, form]);

  const handleSelectPackaging = (mode: PackagingType) => {
    form.setValue('packagingType', mode, { shouldValidate: true });
    if (mode === 'pack') {
      if ((Number(form.getValues('piecesPerPack')) || 1) < 2) {
        form.setValue('piecesPerPack', 12, { shouldValidate: true });
      }
      form.setValue('unitOfMeasurement', 'pack', { shouldValidate: true });
      if (!isEdit) {
        form.setValue('initialStockUnit', 'pack', { shouldValidate: true });
      }
    } else {
      form.setValue('piecesPerPack', 1, { shouldValidate: true });
      form.setValue('wholesalePackPrice', null, { shouldValidate: true });
      form.setValue('retailPackPrice', null, { shouldValidate: true });
      form.setValue('initialStockUnit', 'piece', { shouldValidate: true });
      if (form.getValues('unitOfMeasurement') === 'pack') {
        form.setValue('unitOfMeasurement', 'pcs', { shouldValidate: true });
      }
    }
  };

  const handleRegenerateSku = () => {
    const selectedCategory = categoryList.find((c) => c.id === watchedCategoryId);
    const generated = generateSkuFromProductAndCategory(
      watchedName.trim() || 'Product',
      selectedCategory?.name ?? 'General',
      existingSkus
    );
    setSkuManuallyEdited(false);
    form.setValue('sku', generated, { shouldValidate: true });
  };

  const skuField = form.register('sku');
  const barcodeField = form.register('barcode');
  const costPriceField = form.register('costPrice');
  const sellingPriceField = form.register('sellingPrice');

  const onSubmit = form.handleSubmit(async (values) => {
    setErrorMsg(null);
    const nameDup = findDuplicateByName(existingProducts, values.name, product?.id);
    if (nameDup) {
      const msg = `A product named "${nameDup.name}" already exists.`;
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }
    const barcodeConflict = validateBeforeSubmit(values.barcode ?? '');
    if (barcodeConflict) {
      setErrorMsg(barcodeConflict);
      toast.error(barcodeConflict);
      return;
    }
    setSubmitting(true);
    try {
      const normalizedBarcode = values.barcode?.trim() || null;
      let resolvedSku = values.sku?.trim() || '';
      if (!resolvedSku) {
        if (normalizedBarcode) {
          resolvedSku = normalizedBarcode;
        } else {
          const allProducts = await repositories.products.getAll();
          const usedSkus = allProducts
            .filter((p) => p.id !== product?.id)
            .map((p) => p.sku);
          const selectedCategory = categoryList.find((c) => c.id === values.categoryId);
          resolvedSku = generateSkuFromProductAndCategory(
            values.name,
            selectedCategory?.name ?? 'General',
            usedSkus
          );
        }
      }

      const packMode: PackagingType = values.packagingType === 'pack' ? 'pack' : 'piece';
      const piecesPerPack = packMode === 'pack' ? values.piecesPerPack : 1;
      const wholesalePackPrice = packMode === 'pack' ? (values.wholesalePackPrice ?? null) : null;
      const retailPackPrice = packMode === 'pack' ? (values.retailPackPrice ?? null) : null;

      if (isEdit && product) {
        await repositories.products.update(
          product.id,
          {
            name: values.name,
            sku: resolvedSku,
            barcode: normalizedBarcode,
            categoryId: values.categoryId,
            description: values.description?.trim() || null,
            costPrice: values.costPrice,
            sellingPrice: values.sellingPrice,
            packagingType: packMode,
            piecesPerPack,
            wholesalePackPrice,
            retailPackPrice,
            reorderLevel: values.reorderLevel,
            unitOfMeasurement: values.unitOfMeasurement,
            isActive: values.isActive,
            priceChangeReason: values.priceChangeReason?.trim() || null,
          },
          actor
        );
        toast.success(`Updated product "${values.name}".`);
      } else {
        await repositories.products.create(
          {
            name: values.name,
            sku: resolvedSku,
            barcode: normalizedBarcode,
            categoryId: values.categoryId,
            description: values.description?.trim() || null,
            costPrice: values.costPrice,
            sellingPrice: values.sellingPrice,
            packagingType: packMode,
            piecesPerPack,
            wholesalePackPrice,
            retailPackPrice,
            initialStock: values.initialStock,
            initialStockUnit: packMode === 'pack' ? values.initialStockUnit : 'piece',
            reorderLevel: values.reorderLevel,
            unitOfMeasurement: values.unitOfMeasurement,
            isActive: values.isActive,
          },
          actor
        );
        toast.success(`Registered product "${values.name}".`);
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save product.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit Product' : 'Add New Product'}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? 'Modify catalog details, packaging configuration, or pricing. Stock quantities are adjusted in Inventory.'
              : 'Register a product by individual piece or by pack. Inventory is always tracked in individual pieces.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-3.5">
          {errorMsg && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          <PackagingModeSelector value={watchedPackagingType} onSelect={handleSelectPackaging} />

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="pf-name">Product Name</Label>
              <Input id="pf-name" placeholder="e.g., Bottled Water 500ml" {...form.register('name')} />
              {duplicateProductName ? (
                <p className="text-xs text-red-600">
                  A product named "{duplicateProductName.name}" already exists.
                </p>
              ) : (
                form.formState.errors.name && (
                  <p className="text-xs text-red-600">{form.formState.errors.name.message}</p>
                )
              )}
            </div>

            <div className="space-y-1">
              <Label htmlFor="pf-barcode">Barcode (Scan or Enter)</Label>
              <Input
                id="pf-barcode"
                className="font-mono"
                placeholder="Scan or enter EAN/UPC"
                {...barcodeField}
                onKeyDown={handleBarcodeKeyDown}
                onChange={(e) => {
                  void barcodeField.onChange(e);
                  handleBarcodeChange(e.target.value, e.currentTarget);
                }}
              />
              {barcodeNotice ? (
                <p
                  className={cn(
                    'text-xs',
                    barcodeNotice.type === 'error' ? 'text-red-600' : 'text-amber-700'
                  )}
                >
                  {barcodeNotice.message}
                </p>
              ) : (
                form.formState.errors.barcode && (
                  <p className="text-xs text-red-600">{form.formState.errors.barcode.message}</p>
                )
              )}
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="pf-sku">
                  {watchedBarcode?.trim() ? 'SKU (Optional)' : 'SKU (Auto-Generated)'}
                </Label>
                {!watchedBarcode?.trim() && (
                  <button
                    type="button"
                    onClick={handleRegenerateSku}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Generate
                  </button>
                )}
              </div>
              <Input
                id="pf-sku"
                className="font-mono uppercase"
                placeholder={
                  watchedBarcode?.trim()
                    ? 'Auto-uses barcode if blank'
                    : 'Auto-generated from product & category'
                }
                {...skuField}
                onChange={(e) => {
                  setSkuManuallyEdited(Boolean(e.target.value.trim()));
                  void skuField.onChange(e);
                }}
              />
              {form.formState.errors.sku && (
                <p className="text-xs text-red-600">{form.formState.errors.sku.message}</p>
              )}
            </div>

            <InlineCategorySelect
              categories={categoryList}
              value={form.watch('categoryId')}
              canCreate={canCreateCategory}
              actor={actor}
              errorMessage={form.formState.errors.categoryId?.message}
              onChange={(v) => form.setValue('categoryId', v, { shouldValidate: true })}
              onCreated={(created) => {
                setCategoryList((prev) =>
                  [...prev, created].sort((a, b) => a.name.localeCompare(b.name))
                );
                onCategoryCreated?.();
              }}
              onError={setErrorMsg}
            />

            <div className="space-y-1">
              <Label>Unit Label</Label>
              <Select
                value={watchedUnit}
                onValueChange={(v) => form.setValue('unitOfMeasurement', v, { shouldValidate: true })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select unit" />
                </SelectTrigger>
                <SelectContent>
                  {UNIT_OF_MEASUREMENT_OPTIONS.map((unit) => (
                    <SelectItem key={unit.value} value={unit.value}>
                      {unit.label}
                    </SelectItem>
                  ))}
                  {hasCustomUnit && (
                    <SelectItem value={watchedUnit}>{watchedUnit}</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>

            {isPack && (
              <PackPricingFields
                idPrefix="pf"
                register={form.register}
                errors={form.formState.errors}
              />
            )}

            <div className="space-y-1">
              <Label htmlFor="pf-cost">
                {isPack ? 'Cost Price / Piece (Puhonan)' : 'Cost Price (Puhonan)'}
              </Label>
              <Input
                id="pf-cost"
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                className="font-mono"
                {...costPriceField}
                onBlur={(e) => {
                  const formatted = formatDecimalInput(e.currentTarget.value, { min: 0 });
                  if (formatted) {
                    e.currentTarget.value = formatted;
                    void costPriceField.onChange(e);
                  }
                  void costPriceField.onBlur(e);
                }}
              />
              {isPack && watchedCost > 0 && (
                <p className="text-[11px] text-muted-foreground">
                  Pack cost ({watchedPiecesPerPack} pcs):{' '}
                  {formatCurrency(watchedCost * watchedPiecesPerPack, symbol)}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <Label htmlFor="pf-sell">
                {isPack ? 'Retail Price / Piece' : 'Selling Price'}
              </Label>
              <Input
                id="pf-sell"
                type="number"
                step="0.01"
                min="0.01"
                placeholder="0.00"
                className="font-mono"
                {...sellingPriceField}
                onBlur={(e) => {
                  const formatted = formatDecimalInput(e.currentTarget.value, { min: 0 });
                  if (formatted) {
                    e.currentTarget.value = formatted;
                    void sellingPriceField.onChange(e);
                  }
                  void sellingPriceField.onBlur(e);
                }}
              />
              {form.formState.errors.sellingPrice && (
                <p className="text-xs text-red-600">{form.formState.errors.sellingPrice.message}</p>
              )}
            </div>

            {priceChanged && (
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="pf-reason">Price Change Reason (Recorded in Price History)</Label>
                <Input
                  id="pf-reason"
                  placeholder="e.g., Supplier cost increase"
                  {...form.register('priceChangeReason')}
                />
              </div>
            )}

            {!isEdit && (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="pf-stock">Initial Stock</Label>
                  {isPack && (
                    <div className="flex gap-1">
                      {(['pack', 'piece'] as const).map((unit) => (
                        <button
                          key={unit}
                          type="button"
                          onClick={() => form.setValue('initialStockUnit', unit)}
                          className={cn(
                            'rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors',
                            watchedInitialStockUnit === unit
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          )}
                        >
                          {unit === 'pack' ? 'Packs' : 'Pieces'}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <Input id="pf-stock" type="number" min="0" {...form.register('initialStock')} />
                {isPack && (
                  <p className="text-[11px] text-muted-foreground">
                    {watchedInitialStockUnit === 'pack'
                      ? `${watchedInitialStock} packs x ${watchedPiecesPerPack} pcs = ${equivalentInitialPieces} pcs total`
                      : `${watchedInitialStock} pcs stored in base inventory`}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-1">
              <Label htmlFor="pf-reorder">Reorder Level (Pieces)</Label>
              <Input id="pf-reorder" type="number" min="0" {...form.register('reorderLevel')} />
            </div>

            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="pf-desc">Description</Label>
              <Textarea id="pf-desc" placeholder="Optional product details..." {...form.register('description')} />
            </div>

            <div className="flex items-center justify-between rounded-md border border-border bg-slate-50 px-3 py-2 sm:col-span-2">
              <div>
                <p className="text-xs font-medium">Active Status</p>
                <p className="text-[11px] text-muted-foreground">
                  Inactive products cannot be scanned or sold at POS.
                </p>
              </div>
              <Switch
                checked={form.watch('isActive')}
                onCheckedChange={(v) => form.setValue('isActive', v)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : isEdit ? 'Save Changes' : 'Register Product'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
