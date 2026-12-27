import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getVisiblePageNumbers } from '@/lib/pagination';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

interface TablePaginationProps {
  page: number;
  totalPages: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
  onPageChange: (page: number) => void;
  compact?: boolean;
  className?: string;
}

// Reusable 1-20 pagination bar displaying active range and page controls.
export function TablePagination({
  page,
  totalPages,
  totalItems,
  startIndex,
  endIndex,
  onPageChange,
  compact = false,
  className,
}: TablePaginationProps) {
  if (totalItems === 0) return null;

  const pageNumbers = getVisiblePageNumbers(page, totalPages);

  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground',
        compact && 'pt-2.5 text-[11px]',
        className
      )}
    >
      <span>
        Showing{' '}
        <span className="font-mono font-semibold text-foreground">
          {startIndex}-{endIndex}
        </span>{' '}
        of <span className="font-mono font-semibold text-foreground">{totalItems}</span>
      </span>

      <div className="flex flex-wrap items-center gap-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="Previous page"
          className={cn('h-8 gap-1 px-2.5 text-xs', compact && 'h-8 px-2 text-xs')}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          {!compact && <span>Prev</span>}
        </Button>

        {pageNumbers.map((num, idx) =>
          num === null ? (
            <span key={`gap-${idx}`} className="px-1 text-muted-foreground">
              ...
            </span>
          ) : (
            <Button
              key={num}
              type="button"
              variant={num === page ? 'default' : 'outline'}
              size="sm"
              onClick={() => onPageChange(num)}
              aria-label={`Page ${num}`}
              aria-current={num === page ? 'page' : undefined}
              className={cn(
                'h-8 min-w-8 px-2 font-mono text-xs',
                compact && 'h-8 min-w-8 px-2 text-xs'
              )}
            >
              {num}
            </Button>
          )
        )}

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label="Next page"
          className={cn('h-8 gap-1 px-2.5 text-xs', compact && 'h-8 px-2 text-xs')}
        >
          {!compact && <span>Next</span>}
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
