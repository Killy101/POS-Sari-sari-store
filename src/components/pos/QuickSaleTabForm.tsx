import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import { formatDecimalInput } from '@/lib/utils';
import { quickSaleSchema } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface QuickSaleTabFormProps {
  open: boolean;
  canQuickSale: boolean;
  scannedCode: string;
  onCancel: () => void;
  onQuickSaleAdded: (item: {
    name: string;
    unitPrice: number;
    quantity: number;
    scannedCode: string;
  }) => void;
}

// Temporary Quick Sale form tab used inside UnknownBarcodeDialog.
export function QuickSaleTabForm({
  open,
  canQuickSale,
  scannedCode,
  onCancel,
  onQuickSaleAdded,
}: QuickSaleTabFormProps) {
  const quickForm = useForm({
    resolver: zodResolver(quickSaleSchema),
    defaultValues: {
      name: '',
      sellingPrice: 0,
      quantity: 1,
    },
  });

  useEffect(() => {
    if (open) {
      quickForm.reset({ name: '', sellingPrice: '0.00' as unknown as number, quantity: 1 });
    }
  }, [open, scannedCode, quickForm]);

  const quickPriceField = quickForm.register('sellingPrice');

  const handleQuickSaleSubmit = quickForm.handleSubmit((values) => {
    onQuickSaleAdded({
      name: values.name,
      unitPrice: values.sellingPrice,
      quantity: values.quantity,
      scannedCode,
    });
    toast.success(`Added Quick Sale item "${values.name}" to cart.`);
    onCancel();
  });

  if (!canQuickSale) {
    return (
      <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
        Quick Sale is currently disabled in Store Settings.
      </p>
    );
  }

  return (
    <form onSubmit={handleQuickSaleSubmit} className="space-y-3">
      <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
        Quick Sale adds a temporary item to this transaction only. No catalog record is created and
        catalog inventory is not deducted.
      </p>

      <div className="space-y-1">
        <Label htmlFor="qs-name">Temporary Item Name</Label>
        <Input
          id="qs-name"
          placeholder="e.g., Seasonal Local Pastry"
          {...quickForm.register('name')}
        />
        {quickForm.formState.errors.name && (
          <p className="text-xs text-red-600">{quickForm.formState.errors.name.message}</p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="qs-price">Selling Price</Label>
          <Input
            id="qs-price"
            type="number"
            step="0.01"
            min="0.01"
            placeholder="0.00"
            className="font-mono"
            {...quickPriceField}
            onBlur={(e) => {
              const formatted = formatDecimalInput(e.currentTarget.value, { min: 0 });
              if (formatted) {
                e.currentTarget.value = formatted;
                void quickPriceField.onChange(e);
              }
              void quickPriceField.onBlur(e);
            }}
          />
          {quickForm.formState.errors.sellingPrice && (
            <p className="text-xs text-red-600">{quickForm.formState.errors.sellingPrice.message}</p>
          )}
        </div>
        <div className="space-y-1">
          <Label htmlFor="qs-qty">Quantity</Label>
          <Input id="qs-qty" type="number" min="1" {...quickForm.register('quantity')} />
          {quickForm.formState.errors.quantity && (
            <p className="text-xs text-red-600">{quickForm.formState.errors.quantity.message}</p>
          )}
        </div>
      </div>

      <DialogFooter className="pt-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={quickForm.formState.isSubmitting}>
          {quickForm.formState.isSubmitting ? 'Adding...' : 'Add Quick Sale Item'}
        </Button>
      </DialogFooter>
    </form>
  );
}
