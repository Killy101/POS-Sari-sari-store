import { useState } from 'react';
import { Percent, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { DiscountPreset, DiscountType, StoreSettings } from '@/types/models';
import { formatCurrency, generateId, roundCurrency } from '@/lib/utils';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface DiscountSettingsSectionProps {
  draft: StoreSettings;
  onChange: (next: StoreSettings) => void;
}

// Configures store-wide POS discount rules, user limits, and quick checkout presets.
export function DiscountSettingsSection({ draft, onChange }: DiscountSettingsSectionProps) {
  const symbol = draft.general.currencySymbol || '₱';
  const presets = draft.pos.discountPresets ?? [];

  const [newLabel, setNewLabel] = useState('');
  const [newType, setNewType] = useState<DiscountType>('percent');
  const [newValue, setNewValue] = useState('');

  const updatePos = (patch: Partial<StoreSettings['pos']>) => {
    onChange({ ...draft, pos: { ...draft.pos, ...patch } });
  };

  const handleAddPreset = () => {
    const label = newLabel.trim();
    const numeric = roundCurrency(parseFloat(newValue));
    if (!label) {
      toast.error('Enter a preset label (for example: Senior / PWD 20%).');
      return;
    }
    if (!Number.isFinite(numeric) || numeric <= 0) {
      toast.error('Enter a discount value greater than zero.');
      return;
    }
    if (newType === 'percent' && numeric > 100) {
      toast.error('Percentage preset cannot exceed 100%.');
      return;
    }

    const created: DiscountPreset = {
      id: generateId('disc'),
      label,
      type: newType,
      value: numeric,
      isActive: true,
    };
    updatePos({ discountPresets: [...presets, created] });
    setNewLabel('');
    setNewValue('');
  };

  const handleTogglePreset = (id: string, isActive: boolean) => {
    updatePos({
      discountPresets: presets.map((p) => (p.id === id ? { ...p, isActive } : p)),
    });
  };

  const handleRemovePreset = (id: string) => {
    updatePos({
      discountPresets: presets.filter((p) => p.id !== id),
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Percent className="h-4 w-4 text-primary" />
          Discount Rules &amp; Checkout Presets
        </CardTitle>
        <CardDescription>
          Configure Admin POS discount behavior and manage one-click discount presets for the
          Checkout modal. Standard users cannot apply discounts.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            {
              key: 'allowDiscounts' as const,
              label: 'Allow Admin POS Discounts',
              desc: 'Show the inline discount input box for Admins in Checkout.',
            },
            {
              key: 'requireDiscountReason' as const,
              label: 'Require Discount Reason',
              desc: 'Require a note whenever a discount is applied to a sale.',
            },
          ].map((item) => (
            <div
              key={item.key}
              className="flex items-center justify-between gap-3 rounded-md border border-border bg-slate-50 px-3.5 py-2.5"
            >
              <div>
                <p className="text-xs font-medium">{item.label}</p>
                <p className="text-[11px] text-muted-foreground">{item.desc}</p>
              </div>
              <Switch
                checked={Boolean(draft.pos[item.key])}
                onCheckedChange={(checked) => updatePos({ [item.key]: checked })}
              />
            </div>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Default Checkout Input Mode</Label>
            <Select
              value={draft.pos.defaultDiscountType ?? 'percent'}
              onValueChange={(v) => updatePos({ defaultDiscountType: v as DiscountType })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="percent">Percent (%)</SelectItem>
                <SelectItem value="fixed">Peso ({symbol})</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center rounded-md border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
            Standard users can only transact products and cannot add products, delete records, or
            apply discounts.
          </div>
        </div>

        <div className="space-y-3 rounded-md border border-border bg-slate-50/70 p-3.5">
          <div>
            <p className="text-xs font-semibold text-foreground">Quick Discount Presets</p>
            <p className="text-[11px] text-muted-foreground">
              Active presets appear as one-click buttons inside the Checkout modal discount editor.
            </p>
          </div>

          {presets.length === 0 ? (
            <p className="rounded-md border border-dashed border-border bg-card px-3 py-2 text-xs text-muted-foreground">
              No discount presets configured yet. Add one below for faster checkout.
            </p>
          ) : (
            <div className="divide-y divide-border rounded-md border border-border bg-card">
              {presets.map((preset) => (
                <div
                  key={preset.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-foreground">{preset.label}</span>
                    <Badge variant="secondary" className="font-mono text-[11px]">
                      {preset.type === 'percent'
                        ? `${preset.value}%`
                        : formatCurrency(preset.value, symbol)}
                    </Badge>
                    {!preset.isActive && (
                      <Badge variant="outline" className="text-[10px] text-muted-foreground">
                        Hidden
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={preset.isActive}
                      onCheckedChange={(checked) => handleTogglePreset(preset.id, checked)}
                      aria-label={`Toggle ${preset.label}`}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-red-600"
                      onClick={() => handleRemovePreset(preset.id)}
                      aria-label={`Remove ${preset.label}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-12">
            <div className="sm:col-span-5">
              <Input
                placeholder="Preset name (e.g. Senior / PWD 20%)"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                className="h-8 bg-card text-xs"
              />
            </div>
            <div className="sm:col-span-3">
              <Select value={newType} onValueChange={(v) => setNewType(v as DiscountType)}>
                <SelectTrigger className="h-8 bg-card text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="percent">Percent (%)</SelectItem>
                  <SelectItem value="fixed">Peso ({symbol})</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Input
                type="number"
                min="0.01"
                step="0.01"
                placeholder={newType === 'percent' ? '20' : '15.00'}
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                className="h-8 bg-card font-mono text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 w-full bg-card text-xs"
                onClick={handleAddPreset}
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </Button>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
