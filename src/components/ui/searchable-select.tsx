import { useEffect, useId, useMemo, useRef, useState } from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SearchableSelectOption {
  value: string;
  label: string;
  description?: string;
  keywords?: string;
  disabled?: boolean;
}

interface SearchableSelectProps {
  options: SearchableSelectOption[];
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  clearLabel?: string;
  clearValue?: string;
  triggerClassName?: string;
  showTriggerSearchIcon?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}

// Filters searchable dropdown options across label, description, and extra keywords.
export function filterSearchableOptions(
  options: SearchableSelectOption[],
  query: string
): SearchableSelectOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options.filter((opt) => {
    const haystack = `${opt.label} ${opt.description ?? ''} ${opt.keywords ?? ''}`.toLowerCase();
    return haystack.includes(q);
  });
}

// Searchable dropdown built on Radix Popover with full keyboard navigation and listbox semantics.
export function SearchableSelect({
  options,
  value,
  onValueChange,
  placeholder = 'Select an option...',
  searchPlaceholder = 'Search...',
  emptyText = 'No matching results.',
  clearLabel,
  clearValue = '',
  triggerClassName,
  showTriggerSearchIcon = true,
  disabled = false,
  ariaLabel,
}: SearchableSelectProps) {
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const keyboardNavRef = useRef(false);

  const selected = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  const filtered = useMemo(() => filterSearchableOptions(options, query), [options, query]);
  const showClearOption = Boolean(clearLabel && !query.trim());

  const navigableItems = useMemo(() => {
    const items: Array<{ value: string; disabled?: boolean; isClear?: boolean }> = [];
    if (showClearOption) {
      items.push({ value: clearValue, isClear: true });
    }
    for (const opt of filtered) {
      items.push({ value: opt.value, disabled: opt.disabled });
    }
    return items;
  }, [showClearOption, clearValue, filtered]);

  useEffect(() => {
    if (open) {
      setQuery('');
      keyboardNavRef.current = false;
      const selectedIdx = navigableItems.findIndex((item) => !item.disabled && item.value === value);
      const firstEnabledIdx = navigableItems.findIndex((item) => !item.disabled);
      setActiveIndex(selectedIdx >= 0 ? selectedIdx : firstEnabledIdx);
      const id = window.requestAnimationFrame(() => inputRef.current?.focus());
      return () => window.cancelAnimationFrame(id);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    keyboardNavRef.current = false;
    const selectedIdx = navigableItems.findIndex((item) => !item.disabled && item.value === value);
    const firstEnabledIdx = navigableItems.findIndex((item) => !item.disabled);
    setActiveIndex(selectedIdx >= 0 ? selectedIdx : firstEnabledIdx);
  }, [navigableItems, open, value]);

  useEffect(() => {
    if (activeIndex >= 0 && keyboardNavRef.current) {
      optionRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
      keyboardNavRef.current = false;
    }
  }, [activeIndex]);

  const selectOption = (nextValue: string) => {
    onValueChange(nextValue);
    setOpen(false);
  };

  const moveHighlight = (delta: 1 | -1) => {
    const count = navigableItems.length;
    if (count === 0) return;
    keyboardNavRef.current = true;
    let idx = activeIndex < 0 ? (delta === 1 ? -1 : count) : activeIndex;
    for (let step = 0; step < count; step++) {
      idx = (idx + delta + count) % count;
      if (!navigableItems[idx].disabled) {
        setActiveIndex(idx);
        return;
      }
    }
  };

  const activeDescendantId =
    activeIndex >= 0 && activeIndex < navigableItems.length
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen} modal>
      <PopoverPrimitive.Trigger asChild disabled={disabled}>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={listboxId}
          aria-label={ariaLabel}
          disabled={disabled}
          className={cn(
            'flex h-9 w-full items-center justify-between gap-2 whitespace-nowrap rounded-md border border-input bg-card px-3 py-2 text-left text-sm shadow-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
            triggerClassName
          )}
        >
          <span className="flex min-w-0 flex-1 items-center gap-2">
            {showTriggerSearchIcon && (
              <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className={cn('truncate', !selected && 'text-muted-foreground')}>
              {selected ? selected.label : placeholder}
            </span>
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={4}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            inputRef.current?.focus();
          }}
          className="z-[60] w-[var(--radix-popover-trigger-width)] min-w-[14rem] overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-md outline-none"
        >
          <div className="flex items-center gap-2 border-b border-border px-2.5 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-expanded={open}
              aria-controls={listboxId}
              aria-activedescendant={activeDescendantId}
              aria-label={searchPlaceholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setOpen(false);
                  return;
                }
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  e.stopPropagation();
                  moveHighlight(1);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  e.stopPropagation();
                  moveHighlight(-1);
                  return;
                }
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  const target =
                    (activeIndex >= 0 && !navigableItems[activeIndex]?.disabled
                      ? navigableItems[activeIndex]
                      : navigableItems.find((item) => !item.disabled)) ?? null;
                  if (target) {
                    selectOption(target.value);
                  }
                }
              }}
              placeholder={searchPlaceholder}
              className="w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                className="rounded p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div
            id={listboxId}
            role="listbox"
            className="max-h-56 overflow-y-auto p-1"
          >
            {showClearOption && (
              <button
                id={`${listboxId}-opt-0`}
                ref={(el) => {
                  optionRefs.current[0] = el;
                }}
                type="button"
                role="option"
                aria-selected={value === clearValue}
                onMouseEnter={() => {
                  keyboardNavRef.current = false;
                  setActiveIndex(0);
                }}
                onClick={() => selectOption(clearValue)}
                className={cn(
                  'relative flex min-h-8 w-full cursor-pointer items-center rounded-sm py-1.5 pl-2 pr-8 text-left text-xs text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground',
                  activeIndex === 0 && 'bg-accent text-accent-foreground',
                  value === clearValue && 'bg-accent/60 font-medium text-foreground'
                )}
              >
                <span className="truncate">{clearLabel}</span>
                {value === clearValue && (
                  <Check className="absolute right-2 h-3.5 w-3.5 text-primary" />
                )}
              </button>
            )}

            {filtered.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-muted-foreground">{emptyText}</p>
            ) : (
              filtered.map((opt, idx) => {
                const navIdx = showClearOption ? idx + 1 : idx;
                const isSelected = opt.value === value;
                const isHighlighted = navIdx === activeIndex;
                return (
                  <button
                    key={opt.value}
                    id={`${listboxId}-opt-${navIdx}`}
                    ref={(el) => {
                      optionRefs.current[navIdx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onMouseEnter={() => {
                      keyboardNavRef.current = false;
                      setActiveIndex(navIdx);
                    }}
                    onClick={() => selectOption(opt.value)}
                    className={cn(
                      'relative flex min-h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-sm py-1.5 pl-2 pr-8 text-left text-xs outline-none hover:bg-accent hover:text-accent-foreground disabled:pointer-events-none disabled:opacity-50',
                      isHighlighted && 'bg-accent text-accent-foreground',
                      isSelected && 'bg-accent/70 font-medium text-foreground'
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate">{opt.label}</p>
                      {opt.description && (
                        <p className="truncate text-[11px] text-muted-foreground">
                          {opt.description}
                        </p>
                      )}
                    </div>
                    {isSelected && <Check className="absolute right-2 h-3.5 w-3.5 text-primary" />}
                  </button>
                );
              })
            )}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
