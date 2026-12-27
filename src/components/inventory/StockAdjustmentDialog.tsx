import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Boxes, Package } from 'lucide-react';
import { toast } from 'sonner';
import type { PackagingType, ProductWithInventory, PublicUser } from '@/types/models';
import { repositories } from '@/data/repositories';
import { cn, formatStockWithPacks } from '@/lib/utils';
import { stockAdjustmentSchema } from '@/lib/validation';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';

interface StockAdjustmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: ProductWithInventory[];
  initialProductId?: string | null;
  lockProduct?: boolean;
  addStockOnly?: boolean;
  initialType?: 'stock_in' | 'adjustment_add' | 'adjustment_deduct' | 'correction';
  actor: PublicUser;
  onCompleted: () => void;
}

export function StockAdjustmentDialog({
  open,
  onOpenChange,
  products,
  initialProductId,
  lockProduct = false,
  addStockOnly = false,
  initialType = 'stock_in',
  actor,
  onCompleted,
}: StockAdjustmentDialogProps) {
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showProductPicker, setShowProductPicker] = useState(!lockProduct);

  const form = useForm({
    resolver: zodResolver(stockAdjustmentSchema),
    defaultValues: {
      productId: initialProductId ?? products[0]?.id ?? '',
      adjustmentType: initialType,
      unitType: 'piece' as PackagingType,
      piecesPerPack: 1,
      quantity: 1,
      reason: '',
      referenceNumber: '',
    },
  });

  const productsRef = useRef(products);
  productsRef.current = products;

  useEffect(() => {
    if (open) {
      setErrorMsg(null);
      const list = productsRef.current;
      const selectedProd = list.find((p) => p.id === initialProductId) ?? list[0];
      setShowProductPicker(!(lockProduct && Boolean(selectedProd)));
      const isPackProd = selectedProd?.packagingType === 'pack' && selectedProd.piecesPerPack > 1;
      const defaultUnit: PackagingType =
        isPackProd && initialType === 'stock_in' ? 'pack' : 'piece';
      form.reset({
        productId: selectedProd?.id ?? '',
        adjustmentType: initialType,
        unitType: defaultUnit,
        piecesPerPack: isPackProd ? selectedProd.piecesPerPack : 1,
        quantity:
          initialType === 'correction'
            ? (selectedProd?.quantityOnHand ?? 0)
            : defaultUnit === 'pack'
              ? 1
              : 10,
        reason: '',
        referenceNumber: '',
      });
    }
  }, [open, initialProductId, lockProduct, initialType]);

  const selectedProductId = form.watch('productId');
  const selectedProduct = products.find((p) => p.id === selectedProductId);
  const adjType = form.watch('adjustmentType');
  const unitType = form.watch('unitType') as PackagingType;
  const piecesPerPack = Math.max(1, Math.floor(Number(form.watch('piecesPerPack')) || 1));
  const enteredQty = Math.max(0, Math.floor(Number(form.watch('quantity')) || 0));

  const effectivePiecesPerPack = unitType === 'pack' ? piecesPerPack : 1;
  const convertedPieces = enteredQty * effectivePiecesPerPack;

  const projectedStock = selectedProduct
    ? adjType === 'stock_in' || adjType === 'adjustment_add'
      ? selectedProduct.quantityOnHand + convertedPieces
      : adjType === 'adjustment_deduct'
        ? selectedProduct.quantityOnHand - convertedPieces
        : convertedPieces
    : 0;

  const handleProductChange = (nextProductId: string) => {
    form.setValue('productId', nextProductId, { shouldValidate: true });
    const nextProd = products.find((p) => p.id === nextProductId);
    if (!nextProd) return;
    if (adjType === 'correction') {
      form.setValue('unitType', 'piece', { shouldValidate: true });
      form.setValue('piecesPerPack', 1, { shouldValidate: true });
      form.setValue('quantity', nextProd.quantityOnHand, { shouldValidate: true });
      return;
    }
    if (nextProd.packagingType === 'pack' && nextProd.piecesPerPack > 1) {
      form.setValue('piecesPerPack', nextProd.piecesPerPack, { shouldValidate: true });
      if (adjType === 'stock_in') {
        form.setValue('unitType', 'pack', { shouldValidate: true });
      }
    } else {
      form.setValue('unitType', 'piece', { shouldValidate: true });
      form.setValue('piecesPerPack', 1, { shouldValidate: true });
    }
  };

  const handleSelectUnitType = (nextUnit: PackagingType) => {
    form.setValue('unitType', nextUnit, { shouldValidate: true });
    if (nextUnit === 'pack') {
      const configuredPack =
        selectedProduct?.packagingType === 'pack' && selectedProduct.piecesPerPack > 1
          ? selectedProduct.piecesPerPack
          : Math.max(2, Number(form.getValues('piecesPerPack')) || 12);
      form.setValue('piecesPerPack', configuredPack, { shouldValidate: true });
      if (adjType !== 'correction' && enteredQty > 5) {
        form.setValue('quantity', 1, { shouldValidate: false });
      }
    } else {
      form.setValue('piecesPerPack', 1, { shouldValidate: true });
    }
  };

  const onSubmit = form.handleSubmit(async (values) => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await repositories.inventory.adjustStock(
        {
          productId: values.productId,
          adjustmentType: values.adjustmentType,
          unitType: values.unitType,
          piecesPerPack: values.unitType === 'pack' ? values.piecesPerPack : 1,
          quantity: values.quantity,
          reason: values.reason,
          referenceNumber: values.referenceNumber || undefined,
        },
        actor
      );
      toast.success(
        `Updated "${res.product.name}" stock to ${formatStockWithPacks(
          res.product.quantityOnHand,
          res.product.packagingType,
          res.product.piecesPerPack,
          res.product.unitOfMeasurement
        )} (${res.movement.referenceNumber}).`
      );
      onCompleted();
      onOpenChange(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save stock adjustment.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{addStockOnly ? 'Add Product Stock' : 'Record Stock Movement'}</DialogTitle>
          <DialogDescription>
            {addStockOnly
              ? `Admin-authorized restock by ${actor.fullName}. Add stock by individual pieces or by packs.`
              : 'Add or adjust stock by individual pieces or by packs. Pack entries automatically convert into pieces.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-3.5">
          {errorMsg && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <Label>Product</Label>
              {!showProductPicker && !addStockOnly && !lockProduct && products.length > 1 && (
                <button
                  type="button"
                  onClick={() => setShowProductPicker(true)}
                  className="text-[11px] font-medium text-primary hover:underline"
                >
                  Change product
                </button>
              )}
            </div>
            {!showProductPicker && selectedProduct ? (
              <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-slate-50 px-3 py-2 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-foreground">{selectedProduct.name}</p>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {selectedProduct.sku}
                    {selectedProduct.barcode && selectedProduct.barcode !== selectedProduct.sku
                      ? ` · ${selectedProduct.barcode}`
                      : ''}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-xs font-semibold text-foreground">
                  {formatStockWithPacks(
                    selectedProduct.quantityOnHand,
                    selectedProduct.packagingType,
                    selectedProduct.piecesPerPack,
                    selectedProduct.unitOfMeasurement
                  )}
                </span>
              </div>
            ) : (
              <SearchableSelect
                value={selectedProductId}
                onValueChange={handleProductChange}
                options={products.map((p) => ({
                  value: p.id,
                  label: p.name,
                  description: `${p.sku} · ${formatStockWithPacks(
                    p.quantityOnHand,
                    p.packagingType,
                    p.piecesPerPack,
                    p.unitOfMeasurement
                  )}`,
                  keywords: `${p.sku} ${p.barcode ?? ''} ${p.categoryName}`,
                }))}
                placeholder="Search or select product..."
                searchPlaceholder="Search by name, SKU, or barcode..."
                emptyText="No matching products found."
                ariaLabel="Select product to adjust"
              />
            )}
            {form.formState.errors.productId && (
              <p className="text-xs text-red-600">{form.formState.errors.productId.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label>Stock Entry Unit</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleSelectUnitType('piece')}
                className={cn(
                  'flex items-center gap-2 rounded-md border px-3 py-2 text-left text-xs transition-colors',
                  unitType === 'piece'
                    ? 'border-primary bg-primary/5 font-semibold text-foreground ring-1 ring-primary'
                    : 'border-border bg-card text-muted-foreground hover:bg-slate-50'
                )}
              >
                <Package className="h-3.5 w-3.5 shrink-0" />
                <div>
                  <p className="font-semibold text-foreground">By Piece</p>
                  <p className="text-[10px] text-muted-foreground">Individual units</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => handleSelectUnitType('pack')}
                className={cn(
                  'flex items-center gap-2 rounded-md border px-3 py-2 text-left text-xs transition-colors',
                  unitType === 'pack'
                    ? 'border-primary bg-primary/5 font-semibold text-foreground ring-1 ring-primary'
                    : 'border-border bg-card text-muted-foreground hover:bg-slate-50'
                )}
              >
                <Boxes className="h-3.5 w-3.5 shrink-0" />
                <div>
                  <p className="font-semibold text-foreground">By Pack</p>
                  <p className="text-[10px] text-muted-foreground">
                    {selectedProduct?.packagingType === 'pack'
                      ? `1 pack = ${selectedProduct.piecesPerPack} pcs`
                      : 'Auto-converts to pieces'}
                  </p>
                </div>
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Adjustment Type</Label>
              {addStockOnly ? (
                <div className="flex h-9 items-center rounded-md border border-border bg-slate-50 px-3 text-xs font-medium text-foreground">
                  Stock In (Delivery / Restock)
                </div>
              ) : (
                <Select
                  value={adjType}
                  onValueChange={(v) => {
                    const nextType = v as
                      | 'stock_in'
                      | 'adjustment_add'
                      | 'adjustment_deduct'
                      | 'correction';
                    form.setValue('adjustmentType', nextType, { shouldValidate: true });
                    if (nextType === 'correction' && selectedProduct) {
                      form.setValue('unitType', 'piece', { shouldValidate: true });
                      form.setValue('piecesPerPack', 1, { shouldValidate: true });
                      form.setValue('quantity', selectedProduct.quantityOnHand, {
                        shouldValidate: true,
                      });
                    }
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="stock_in">Stock In (Delivery / Restock)</SelectItem>
                    <SelectItem value="adjustment_add">Adjustment (Add Units)</SelectItem>
                    <SelectItem value="adjustment_deduct">Adjustment (Deduct / Spoilage)</SelectItem>
                    <SelectItem value="correction">Stock Correction (Set Exact Count)</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="space-y-1">
              <Label htmlFor="sa-qty">
                {adjType === 'correction'
                  ? `New Physical Count (${unitType === 'pack' ? 'Packs' : 'Pieces'})`
                  : `Quantity (${unitType === 'pack' ? 'Packs' : 'Pieces'})`}
              </Label>
              <Input id="sa-qty" type="number" min="0" autoFocus={!showProductPicker} {...form.register('quantity')} />
              {form.formState.errors.quantity && (
                <p className="text-xs text-red-600">{form.formState.errors.quantity.message}</p>
              )}
            </div>
          </div>

          {unitType === 'pack' && (
            <div className="grid items-center gap-3 rounded-md border border-sky-200 bg-sky-50/70 px-3 py-2.5 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="sa-ppp" className="text-xs">
                  Pieces per Pack
                </Label>
                <Input
                  id="sa-ppp"
                  type="number"
                  min="2"
                  className="h-8 bg-card font-mono text-xs"
                  {...form.register('piecesPerPack')}
                />
                {form.formState.errors.piecesPerPack && (
                  <p className="text-xs text-red-600">
                    {form.formState.errors.piecesPerPack.message}
                  </p>
                )}
              </div>
              <div className="text-xs text-sky-900">
                <p className="font-semibold">Automatic Pack Conversion</p>
                <p className="mt-0.5 font-mono">
                  {enteredQty} {enteredQty === 1 ? 'pack' : 'packs'} x {piecesPerPack} pcs ={' '}
                  <span className="font-bold">{convertedPieces} pcs</span>
                </p>
              </div>
            </div>
          )}

          {selectedProduct && (
            <div className="grid gap-2 rounded-md border border-border bg-slate-50 px-3.5 py-2.5 text-xs sm:grid-cols-2">
              <div>
                <span className="text-muted-foreground">Current Stock: </span>
                <span className="font-mono font-semibold">
                  {formatStockWithPacks(
                    selectedProduct.quantityOnHand,
                    selectedProduct.packagingType,
                    selectedProduct.piecesPerPack,
                    selectedProduct.unitOfMeasurement
                  )}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">Projected Stock: </span>
                <span
                  className={`font-mono font-bold ${
                    projectedStock < 0 ? 'text-red-700' : 'text-emerald-700'
                  }`}
                >
                  {formatStockWithPacks(
                    projectedStock,
                    selectedProduct.packagingType,
                    selectedProduct.piecesPerPack,
                    selectedProduct.unitOfMeasurement
                  )}
                </span>
              </div>
            </div>
          )}

          <div className="space-y-1">
            <Label htmlFor="sa-ref">Reference Number (Optional — auto-generated if blank)</Label>
            <Input
              id="sa-ref"
              placeholder="e.g., PO-2026-041 or Supplier Invoice #"
              {...form.register('referenceNumber')}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="sa-reason">Reason (Required)</Label>
            <Textarea
              id="sa-reason"
              placeholder="e.g., Weekly supplier restock delivery, damaged packaging write-off, physical cycle count..."
              {...form.register('reason')}
            />
            {form.formState.errors.reason && (
              <p className="text-xs text-red-600">{form.formState.errors.reason.message}</p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Recording...' : 'Save Stock Movement'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
