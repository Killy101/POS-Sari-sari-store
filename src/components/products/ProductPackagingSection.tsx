import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Boxes, FolderPlus, Package, Plus } from 'lucide-react';
import { toast } from 'sonner';
import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import type { CategoryWithCount, PackagingType, PublicUser } from '@/types/models';
import { repositories } from '@/data/repositories';
import { categoryFormSchema } from '@/lib/validation';
import { cn, findDuplicateByName, formatDecimalInput } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { SearchableSelect } from '@/components/ui/searchable-select';

interface PackagingModeSelectorProps {
  value: PackagingType;
  compact?: boolean;
  onSelect: (mode: PackagingType) => void;
}

// Shared By Piece vs By Pack packaging selector for product registration dialogs.
export function PackagingModeSelector({
  value,
  compact = false,
  onSelect,
}: PackagingModeSelectorProps) {
  const isPack = value === 'pack';
  return (
    <div className="space-y-1.5">
      <Label>{compact ? 'Packaging Mode' : 'Packaging Management Mode'}</Label>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onSelect('piece')}
          className={cn(
            'flex items-center gap-2 rounded-md border text-left transition-colors',
            compact ? 'px-2.5 py-2 text-xs' : 'px-3 py-2.5',
            !isPack
              ? 'border-primary bg-primary/5 font-semibold text-foreground ring-1 ring-primary'
              : 'border-border bg-card text-muted-foreground hover:bg-slate-50'
          )}
        >
          <Package className={cn('shrink-0', compact ? 'h-3.5 w-3.5' : 'h-4 w-4')} />
          {compact ? (
            'By Piece'
          ) : (
            <div>
              <p className="text-xs font-semibold text-foreground">By Piece</p>
              <p className="text-[11px] font-normal text-muted-foreground">Individual unit only</p>
            </div>
          )}
        </button>
        <button
          type="button"
          onClick={() => onSelect('pack')}
          className={cn(
            'flex items-center gap-2 rounded-md border text-left transition-colors',
            compact ? 'px-2.5 py-2 text-xs' : 'px-3 py-2.5',
            isPack
              ? 'border-primary bg-primary/5 font-semibold text-foreground ring-1 ring-primary'
              : 'border-border bg-card text-muted-foreground hover:bg-slate-50'
          )}
        >
          <Boxes className={cn('shrink-0', compact ? 'h-3.5 w-3.5' : 'h-4 w-4')} />
          {compact ? (
            'By Pack'
          ) : (
            <div>
              <p className="text-xs font-semibold text-foreground">By Pack</p>
              <p className="text-[11px] font-normal text-muted-foreground">
                Pack + piece pricing &amp; conversion
              </p>
            </div>
          )}
        </button>
      </div>
    </div>
  );
}

interface PackPricingFieldsProps {
  idPrefix: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  register: UseFormRegister<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  errors: FieldErrors<any>;
  compact?: boolean;
}

// Shared pack conversion and wholesale/retail pack pricing inputs.
export function PackPricingFields({
  idPrefix,
  register,
  errors,
  compact = false,
}: PackPricingFieldsProps) {
  const wholesaleField = register('wholesalePackPrice');
  const retailField = register('retailPackPrice');

  return (
    <div
      className={cn(
        'grid gap-3 rounded-md border border-slate-200 bg-slate-50/80 sm:col-span-2 sm:grid-cols-3',
        compact ? 'p-2.5' : 'p-3'
      )}
    >
      {!compact && (
        <div className="sm:col-span-3">
          <p className="text-xs font-semibold text-foreground">Pack Conversion &amp; Pack Pricing</p>
          <p className="text-[11px] text-muted-foreground">
            Configure how many pieces make 1 pack, plus wholesale and optional retail pack prices.
          </p>
        </div>
      )}
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-ppp`}>{compact ? 'Pieces / Pack' : 'Pieces per Pack'}</Label>
        <Input
          id={`${idPrefix}-ppp`}
          type="number"
          min="2"
          placeholder="e.g., 12"
          {...register('piecesPerPack')}
        />
        {errors.piecesPerPack && (
          <p className="text-xs text-red-600">{String(errors.piecesPerPack.message)}</p>
        )}
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-wpack`}>
          {compact ? 'Wholesale / Pack' : 'Wholesale Price / Pack'}
        </Label>
        <Input
          id={`${idPrefix}-wpack`}
          type="number"
          step="0.01"
          min="0.01"
          placeholder="e.g., 140.00"
          className="font-mono"
          {...wholesaleField}
          onBlur={(e) => {
            const formatted = formatDecimalInput(e.currentTarget.value, { min: 0 });
            if (formatted) {
              e.currentTarget.value = formatted;
              void wholesaleField.onChange(e);
            }
            void wholesaleField.onBlur(e);
          }}
        />
        {errors.wholesalePackPrice && (
          <p className="text-xs text-red-600">{String(errors.wholesalePackPrice.message)}</p>
        )}
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-rpack`}>
          {compact ? 'Retail / Pack' : 'Retail Price / Pack (Optional)'}
        </Label>
        <Input
          id={`${idPrefix}-rpack`}
          type="number"
          step="0.01"
          min="0.01"
          placeholder="Optional"
          className="font-mono"
          {...retailField}
          onBlur={(e) => {
            const formatted = formatDecimalInput(e.currentTarget.value, { min: 0 });
            if (formatted) {
              e.currentTarget.value = formatted;
              void retailField.onChange(e);
            }
            void retailField.onBlur(e);
          }}
        />
        {errors.retailPackPrice && (
          <p className="text-xs text-red-600">{String(errors.retailPackPrice.message)}</p>
        )}
      </div>
    </div>
  );
}

interface InlineCategorySelectProps {
  categories: CategoryWithCount[];
  value: string;
  canCreate: boolean;
  actor: PublicUser;
  errorMessage?: string;
  onChange: (categoryId: string) => void;
  onCreated: (created: CategoryWithCount) => void;
  onError?: (msg: string) => void;
}

// Shared category selector with modal quick-add category creation.
export function InlineCategorySelect({
  categories,
  value,
  canCreate,
  actor,
  errorMessage,
  onChange,
  onCreated,
  onError,
}: InlineCategorySelectProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const form = useForm({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: { name: '', description: '', isActive: true },
  });

  const watchedQuickCatName = form.watch('name');
  const duplicateQuickCat = findDuplicateByName(categories, watchedQuickCatName);

  useEffect(() => {
    if (modalOpen) {
      setModalError(null);
      form.reset({ name: '', description: '', isActive: true });
    }
  }, [modalOpen, form]);

  const handleCreate = form.handleSubmit(async (values) => {
    setModalError(null);
    const nameDup = findDuplicateByName(categories, values.name);
    if (nameDup) {
      const msg = `A category named "${nameDup.name}" already exists.`;
      setModalError(msg);
      toast.error(msg);
      return;
    }
    setCreating(true);
    try {
      const created = await repositories.categories.create(
        {
          name: values.name,
          description: values.description || null,
          isActive: values.isActive,
        },
        actor
      );
      const nextEntry: CategoryWithCount = { ...created, productCount: 0, activeProductCount: 0 };
      onCreated(nextEntry);
      if (created.isActive) {
        onChange(created.id);
      }
      setModalOpen(false);
      toast.success(`Added category "${created.name}".`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create category.';
      setModalError(msg);
      onError?.(msg);
      toast.error(msg);
    } finally {
      setCreating(false);
    }
  });

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <Label>Category</Label>
        {canCreate && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-0.5 text-[11px] font-medium text-primary hover:underline"
          >
            <Plus className="h-3 w-3" />
            Add Category
          </button>
        )}
      </div>
      <SearchableSelect
        value={value}
        onValueChange={onChange}
        options={categories.map((c) => ({
          value: c.id,
          label: c.isActive ? c.name : `${c.name} (Inactive)`,
          description: c.description ?? undefined,
        }))}
        placeholder={categories.length === 0 ? 'No categories yet' : 'Search or select category'}
        searchPlaceholder="Search category..."
        emptyText="No matching category found."
        ariaLabel="Select product category"
      />
      {errorMessage && <p className="text-xs text-red-600">{errorMessage}</p>}

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FolderPlus className="h-4 w-4 text-primary" />
              Add Category
            </DialogTitle>
            <DialogDescription>
              Create a new retail category and select it for this product without losing your typed details.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              // Prevent nested form submission from bubbling to the parent product form.
              e.stopPropagation();
              void handleCreate(e);
            }}
            className="space-y-3.5"
          >
            {modalError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {modalError}
              </div>
            )}

            <div className="space-y-1">
              <Label htmlFor="quick-cat-name">Category Name</Label>
              <Input
                id="quick-cat-name"
                placeholder="e.g., Bakery & Bread"
                autoFocus
                {...form.register('name')}
              />
              {duplicateQuickCat ? (
                <p className="text-xs text-red-600">
                  A category named "{duplicateQuickCat.name}" already exists.
                </p>
              ) : (
                form.formState.errors.name && (
                  <p className="text-xs text-red-600">{form.formState.errors.name.message}</p>
                )
              )}
            </div>

            <div className="space-y-1">
              <Label htmlFor="quick-cat-desc">Description (Optional)</Label>
              <Textarea
                id="quick-cat-desc"
                placeholder="Optional category description..."
                {...form.register('description')}
              />
            </div>

            <div className="flex items-center justify-between rounded-md border border-border bg-slate-50 px-3 py-2">
              <span className="text-xs font-medium">Active Category</span>
              <Switch
                checked={form.watch('isActive')}
                onCheckedChange={(v) => form.setValue('isActive', v)}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={creating}
                onClick={() => setModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={creating}>
                {creating ? 'Saving...' : 'Create & Select'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
