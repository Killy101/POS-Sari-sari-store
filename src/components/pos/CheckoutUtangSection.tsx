import { Plus } from 'lucide-react';
import type { CustomerWithStats } from '@/types/models';
import { formatCurrency, roundCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { SearchableSelect } from '@/components/ui/searchable-select';

interface CheckoutUtangSectionProps {
  customers: CustomerWithStats[];
  selectedCustomer: CustomerWithStats | null;
  utangCharged: number;
  symbol: string;
  onSelectCustomer: (customer: CustomerWithStats | null) => void;
  onOpenAddCustomer: () => void;
}

// Customer account picker and balance preview shown whenever utang credit is charged.
export function CheckoutUtangSection({
  customers,
  selectedCustomer,
  utangCharged,
  symbol,
  onSelectCustomer,
  onOpenAddCustomer,
}: CheckoutUtangSectionProps) {
  return (
    <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-amber-900">Customer Utang Account</span>
        {selectedCustomer && (
          <span className="font-mono text-[11px] text-amber-800">
            Current: {formatCurrency(selectedCustomer.utangBalance, symbol)} -&gt; New:{' '}
            <strong>
              {formatCurrency(roundCurrency(selectedCustomer.utangBalance + utangCharged), symbol)}
            </strong>
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <SearchableSelect
            value={selectedCustomer?.id ?? 'none'}
            onValueChange={(id) => {
              const found = customers.find((c) => c.id === id) ?? null;
              onSelectCustomer(found);
            }}
            options={customers.map((c) => ({
              value: c.id,
              label:
                c.utangBalance > 0
                  ? `${c.name} (Bal: ${formatCurrency(c.utangBalance, symbol)})`
                  : c.name,
              description: c.phone ?? undefined,
              keywords: `${c.phone ?? ''} ${c.email ?? ''}`,
            }))}
            placeholder="Search or select customer for Utang..."
            searchPlaceholder="Search customer name or phone..."
            emptyText="No matching customer found."
            clearLabel="-- Select Registered Customer --"
            clearValue="none"
            triggerClassName="h-9 bg-white text-xs"
            ariaLabel="Select customer for Utang"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          title="Add new customer"
          aria-label="Add new customer"
          className="h-9 w-9 shrink-0 bg-white"
          onClick={onOpenAddCustomer}
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>
      {customers.length === 0 && (
        <p className="text-[11px] text-amber-800">
          No customers registered yet. Click the <span className="font-semibold">+</span> button
          beside the dropdown to add a customer right now.
        </p>
      )}
    </div>
  );
}
