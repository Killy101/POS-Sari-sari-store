import { Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface BulkActionBarProps {
  selectedCount: number;
  itemLabel: string;
  onClear: () => void;
  onBulkDelete: () => void;
  disabled?: boolean;
}

function pluralizeLabel(label: string, count: number): string {
  if (count === 1) return label;
  return label.endsWith('y') ? `${label.slice(0, -1)}ies` : `${label}s`;
}

// Displays selection count and bulk Move to Trash action above module tables.
export function BulkActionBar({
  selectedCount,
  itemLabel,
  onClear,
  onBulkDelete,
  disabled = false,
}: BulkActionBarProps) {
  if (selectedCount <= 0) return null;

  return (
    <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50/70 px-3 py-2 text-xs">
      <div className="flex items-center gap-2">
        <span className="font-semibold text-red-900">
          {selectedCount} {pluralizeLabel(itemLabel, selectedCount)} selected
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-[11px] text-red-800 hover:bg-red-100 hover:text-red-950"
          onClick={onClear}
          disabled={disabled}
        >
          <X className="h-3 w-3" />
          Clear
        </Button>
      </div>
      <Button
        type="button"
        variant="destructive"
        size="sm"
        className="h-7 px-2.5 text-xs"
        onClick={onBulkDelete}
        disabled={disabled}
      >
        <Trash2 className="h-3.5 w-3.5" />
        Move to Trash ({selectedCount})
      </Button>
    </div>
  );
}
