import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Barcode, PackagePlus, RefreshCw, Zap } from 'lucide-react';
import { toast } from 'sonner';
import type {
  CategoryWithCount,
  PackagingType,
  ProductWithInventory,
  PublicUser,
  StoreSettings,
} from '@/types/models';
import { repositories } from '@/data/repositories';
import { hasPermission } from '@/services/authService';
import { cn, findDuplicateByName, formatDecimalInput, generateSkuFromProductAndCategory } from '@/lib/utils';
import { productFormSchema, UNIT_OF_MEASUREMENT_OPTIONS } from '@/lib/validation';
import { useBarcodeFieldGuard } from '@/hooks/useBarcodeFieldGuard';
import type { BarcodeProductCandidate } from '@/lib/barcode';
import {
  InlineCategorySelect,
  PackagingModeSelector,
  PackPricingFields,
} from '@/components/products/ProductPackagingSection';
import { QuickSaleTabForm } from '@/components/pos/QuickSaleTabForm';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface UnknownBarcodeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scannedCode: string;
  categories: CategoryWithCount[];
  user: PublicUser;
  settings: StoreSettings;
  onProductRegistered: (product: ProductWithInventory) => void;
  onQuickSaleAdded: (item: { name: string; unitPrice: number; quantity: number; scannedCode: string }) => void;
  onCategoryCreated?: () => void;
}

export function UnknownBarcodeDialog({
  open,
  onOpenChange,
  scannedCode,
  categories,
  user,
  settings,
  onProductRegistered,
  onQuickSaleAdded,
  onCategoryCreated,
}: UnknownBarcodeDialogProps) {
  const canRegister = user.role === 'admin';
  const canCreateCategory = hasPermission(user, 'manage_categories');
  const canQuickSale = settings.pos.enableQuickSale;
  const [tab, setTab] = useState<'register' | 'quicksale'>(canRegister ? 'register' : 'quicksale');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [categoryList, setCategoryList] = useState<CategoryWithCount[]>(categories);
  const [existingSkus, setExistingSkus] = useState<string[]>([]);
  const [existingProducts, setExistingProducts] = useState<BarcodeProductCandidate[]>([]);
  const [skuManuallyEdited, setSkuManuallyEdited] = useState(false);

  const activeCategories = categoryList.filter((c) => c.isActive);

  const registerForm = useForm({
    resolver: zodResolver(productFormSchema),
    defaultValues: {
      name: '',
      sku: '',
      barcode: scannedCode,
      categoryId: activeCategories[0]?.id ?? '',
      description: '',
      packagingType: 'piece' as PackagingType,
      piecesPerPack: 1,
      costPrice: 0,
      sellingPrice: 0,
      wholesalePackPrice: null as number | null,
      retailPackPrice: null as number | null,
      initialStock: 10,
      initialStockUnit: 'piece' as PackagingType,
      reorderLevel: settings.inventory.defaultReorderLevel,
      unitOfMeasurement: 'pcs',
      isActive: true,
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
    setBarcodeValue: (val) => registerForm.setValue('barcode', val, { shouldValidate: true }),
  });

  useEffect(() => {
    setCategoryList(categories);
  }, [categories]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setSubmitError(null);
    setSkuManuallyEdited(false);
    resetGuard(scannedCode);
    void repositories.products
      .getAll()
      .then((list) => {
        if (!active) return;
        setExistingProducts(list.map((p) => ({ id: p.id, name: p.name, barcode: p.barcode })));
        setExistingSkus(list.map((p) => p.sku));
      })
      .catch(() => {
        // Allow form entry even if duplicate-lookup preload fails.
      });
    const isManualQuickSale = !scannedCode.trim() && canQuickSale;
    setTab(isManualQuickSale ? 'quicksale' : canRegister ? 'register' : 'quicksale');
    registerForm.reset({
      name: '',
      sku: '',
      barcode: scannedCode,
      categoryId: activeCategories[0]?.id ?? '',
      description: '',
      packagingType: 'piece',
      piecesPerPack: 1,
      costPrice: '0.00' as unknown as number,
      sellingPrice: '0.00' as unknown as number,
      wholesalePackPrice: null,
      retailPackPrice: null,
      initialStock: 10,
      initialStockUnit: 'piece',
      reorderLevel: settings.inventory.defaultReorderLevel,
      unitOfMeasurement: 'pcs',
      isActive: true,
    });
    return () => {
      active = false;
    };
  }, [open, scannedCode]);

  const watchedName = registerForm.watch('name');
  const watchedCategoryId = registerForm.watch('categoryId');
  const watchedBarcode = registerForm.watch('barcode');
  const watchedPackagingType = registerForm.watch('packagingType') as PackagingType;
  const watchedPiecesPerPack = Math.max(1, Number(registerForm.watch('piecesPerPack')) || 1);
  const watchedInitialStock = Math.max(0, Math.floor(Number(registerForm.watch('initialStock')) || 0));
  const watchedInitialStockUnit = registerForm.watch('initialStockUnit') as PackagingType;
  const isPack = watchedPackagingType === 'pack';
  const duplicateProductName = findDuplicateByName(existingProducts, watchedName);

  const handleSelectPackaging = (mode: PackagingType) => {
    registerForm.setValue('packagingType', mode, { shouldValidate: true });
    if (mode === 'pack') {
      if ((Number(registerForm.getValues('piecesPerPack')) || 1) < 2) {
        registerForm.setValue('piecesPerPack', 12, { shouldValidate: true });
      }
      registerForm.setValue('unitOfMeasurement', 'pack', { shouldValidate: true });
      registerForm.setValue('initialStockUnit', 'pack', { shouldValidate: true });
      registerForm.setValue('initialStock', 1, { shouldValidate: false });
    } else {
      registerForm.setValue('piecesPerPack', 1, { shouldValidate: true });
      registerForm.setValue('wholesalePackPrice', null, { shouldValidate: true });
      registerForm.setValue('retailPackPrice', null, { shouldValidate: true });
      registerForm.setValue('initialStockUnit', 'piece', { shouldValidate: true });
      registerForm.setValue('unitOfMeasurement', 'pcs', { shouldValidate: true });
    }
  };

  // Auto-generate SKU from product and category when barcode is empty.
  useEffect(() => {
    if (!open || skuManuallyEdited) return;
    if (watchedBarcode?.trim()) {
      registerForm.setValue('sku', '', { shouldValidate: false });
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
      registerForm.setValue('sku', generated, { shouldValidate: false });
    } else {
      registerForm.setValue('sku', '', { shouldValidate: false });
    }
  }, [open, skuManuallyEdited, watchedName, watchedCategoryId, watchedBarcode, categoryList, existingSkus, registerForm]);

  const handleRegenerateSku = () => {
    const selectedCategory = categoryList.find((c) => c.id === watchedCategoryId);
    const generated = generateSkuFromProductAndCategory(
      watchedName.trim() || 'Product',
      selectedCategory?.name ?? 'General',
      existingSkus
    );
    setSkuManuallyEdited(false);
    registerForm.setValue('sku', generated, { shouldValidate: true });
  };

  const skuField = registerForm.register('sku');
  const barcodeField = registerForm.register('barcode');
  const costPriceField = registerForm.register('costPrice');
  const sellingPriceField = registerForm.register('sellingPrice');

  const handleRegisterSubmit = registerForm.handleSubmit(async (values) => {
    setSubmitError(null);
    const nameDup = findDuplicateByName(existingProducts, values.name);
    if (nameDup) {
      const msg = `A product named "${nameDup.name}" already exists.`;
      setSubmitError(msg);
      toast.error(msg);
      return;
    }
    const barcodeConflict = validateBeforeSubmit(values.barcode ?? '');
    if (barcodeConflict) {
      setSubmitError(barcodeConflict);
      toast.error(barcodeConflict);
      return;
    }
    try {
      const resolvedBarcode = values.barcode?.trim() || null;
      let resolvedSku = values.sku?.trim() || '';
      if (!resolvedSku) {
        if (resolvedBarcode) {
          resolvedSku = resolvedBarcode;
        } else {
          const allProducts = await repositories.products.getAll();
          const selectedCategory = categoryList.find((c) => c.id === values.categoryId);
          resolvedSku = generateSkuFromProductAndCategory(
            values.name,
            selectedCategory?.name ?? 'General',
            allProducts.map((p) => p.sku)
          );
        }
      }
      const packMode: PackagingType = values.packagingType === 'pack' ? 'pack' : 'piece';
      const created = await repositories.products.create(
        {
          name: values.name,
          sku: resolvedSku,
          barcode: resolvedBarcode,
          categoryId: values.categoryId,
          description: values.description || null,
          costPrice: values.costPrice,
          sellingPrice: values.sellingPrice,
          packagingType: packMode,
          piecesPerPack: packMode === 'pack' ? values.piecesPerPack : 1,
          wholesalePackPrice: packMode === 'pack' ? (values.wholesalePackPrice ?? null) : null,
          retailPackPrice: packMode === 'pack' ? (values.retailPackPrice ?? null) : null,
          initialStock: values.initialStock,
          initialStockUnit: packMode === 'pack' ? values.initialStockUnit : 'piece',
          reorderLevel: values.reorderLevel,
          unitOfMeasurement: values.unitOfMeasurement,
          isActive: true,
        },
        user
      );
      const canAutoAdd = created.quantityOnHand > 0 || !settings.pos.preventNegativeInventory;
      toast.success(
        canAutoAdd
          ? `Registered "${created.name}" and added to cart.`
          : `Registered "${created.name}" in catalog (0 stock).`
      );
      onProductRegistered(created);
      onOpenChange(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to register product.';
      setSubmitError(msg);
      toast.error(msg);
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Barcode className="h-4 w-4" />
            {scannedCode.trim() ? 'Unregistered Barcode Detected' : 'Quick Sale & Product Entry'}
          </DialogTitle>
          <DialogDescription>
            {scannedCode.trim() ? (
              <>
                Code{' '}
                <span className="font-mono font-semibold text-foreground">{scannedCode}</span> is
                not in the product catalog. Register it permanently or sell as a temporary Quick
                Sale.
              </>
            ) : (
              'Add a temporary Quick Sale item to this cart or register a new catalog product.'
            )}
          </DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(v) => setTab(v as 'register' | 'quicksale')}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="register" disabled={!canRegister} className="gap-1.5">
              <PackagePlus className="h-3.5 w-3.5" />
              Option A: Register Product
            </TabsTrigger>
            <TabsTrigger value="quicksale" disabled={!canQuickSale} className="gap-1.5">
              <Zap className="h-3.5 w-3.5" />
              Option B: Quick Sale
            </TabsTrigger>
          </TabsList>

          <TabsContent value="register">
            {!canRegister ? (
              <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                Only admins can add new catalog products. Use Quick Sale or ask an admin to register this item.
              </p>
            ) : (
              <form onSubmit={handleRegisterSubmit} className="space-y-3">
                {submitError && (
                  <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                    {submitError}
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <PackagingModeSelector
                      value={watchedPackagingType}
                      compact
                      onSelect={handleSelectPackaging}
                    />
                  </div>

                  <div className="space-y-1 sm:col-span-2">
                    <Label htmlFor="ub-name">Product Name</Label>
                    <Input id="ub-name" placeholder="e.g., Bottled Iced Coffee 250ml" {...registerForm.register('name')} />
                    {duplicateProductName ? (
                      <p className="text-xs text-red-600">
                        A product named "{duplicateProductName.name}" already exists.
                      </p>
                    ) : (
                      registerForm.formState.errors.name && (
                        <p className="text-xs text-red-600">{registerForm.formState.errors.name.message}</p>
                      )
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="ub-barcode">Barcode (From Scanner)</Label>
                    <Input
                      id="ub-barcode"
                      className="font-mono"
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
                      registerForm.formState.errors.barcode && (
                        <p className="text-xs text-red-600">
                          {registerForm.formState.errors.barcode.message}
                        </p>
                      )
                    )}
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="ub-sku">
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
                      id="ub-sku"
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
                    {registerForm.formState.errors.sku && (
                      <p className="text-xs text-red-600">{registerForm.formState.errors.sku.message}</p>
                    )}
                  </div>

                  <InlineCategorySelect
                    categories={activeCategories}
                    value={registerForm.watch('categoryId')}
                    canCreate={canCreateCategory}
                    actor={user}
                    errorMessage={registerForm.formState.errors.categoryId?.message}
                    onChange={(v) => registerForm.setValue('categoryId', v, { shouldValidate: true })}
                    onCreated={(created) => {
                      setCategoryList((prev) =>
                        [...prev, created].sort((a, b) => a.name.localeCompare(b.name))
                      );
                      onCategoryCreated?.();
                    }}
                    onError={setSubmitError}
                  />

                  <div className="space-y-1">
                    <Label>Unit of Measurement</Label>
                    <Select
                      value={registerForm.watch('unitOfMeasurement')}
                      onValueChange={(v) =>
                        registerForm.setValue('unitOfMeasurement', v, { shouldValidate: true })
                      }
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
                      </SelectContent>
                    </Select>
                  </div>

                  {isPack && (
                    <PackPricingFields
                      idPrefix="ub"
                      register={registerForm.register}
                      errors={registerForm.formState.errors}
                      compact
                    />
                  )}

                  <div className="space-y-1">
                    <Label htmlFor="ub-cost">{isPack ? 'Cost / Piece (Puhonan)' : 'Cost Price (Puhonan)'}</Label>
                    <Input
                      id="ub-cost"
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
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="ub-price">{isPack ? 'Retail Price / Piece' : 'Selling Price'}</Label>
                    <Input
                      id="ub-price"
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
                    {registerForm.formState.errors.sellingPrice && (
                      <p className="text-xs text-red-600">{registerForm.formState.errors.sellingPrice.message}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <Label htmlFor="ub-stock">Initial Stock</Label>
                      {isPack && (
                        <div className="flex gap-1">
                          {(['pack', 'piece'] as const).map((unit) => (
                            <button
                              key={unit}
                              type="button"
                              onClick={() => registerForm.setValue('initialStockUnit', unit)}
                              className={cn(
                                'rounded px-1.5 py-0.5 text-[10px] font-medium',
                                watchedInitialStockUnit === unit
                                  ? 'bg-primary text-primary-foreground'
                                  : 'bg-slate-100 text-slate-600'
                              )}
                            >
                              {unit === 'pack' ? 'Packs' : 'Pcs'}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <Input id="ub-stock" type="number" min="0" {...registerForm.register('initialStock')} />
                    {isPack && watchedInitialStockUnit === 'pack' && (
                      <p className="text-[11px] text-muted-foreground">
                        = {watchedInitialStock * watchedPiecesPerPack} pcs total
                      </p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="ub-reorder">Reorder Level</Label>
                    <Input id="ub-reorder" type="number" min="0" {...registerForm.register('reorderLevel')} />
                  </div>
                </div>

                <DialogFooter className="pt-2">
                  <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={registerForm.formState.isSubmitting}>
                    {registerForm.formState.isSubmitting ? 'Saving...' : 'Register & Add to Cart'}
                  </Button>
                </DialogFooter>
              </form>
            )}
          </TabsContent>

          <TabsContent value="quicksale">
            <QuickSaleTabForm
              open={open}
              canQuickSale={canQuickSale}
              scannedCode={scannedCode}
              onCancel={() => onOpenChange(false)}
              onQuickSaleAdded={onQuickSaleAdded}
            />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
