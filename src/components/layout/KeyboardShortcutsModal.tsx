import { Keyboard } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

interface KeyboardShortcutsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const SHORTCUT_ITEMS = [
  {
    keys: ['1'],
    title: 'Open POS / Checkout',
    description: 'Navigate immediately to the POS / Checkout terminal from any page.',
  },
  {
    keys: ['C'],
    title: 'Proceed to Checkout',
    description: 'Open the Complete Checkout modal when items are in the POS cart.',
  },
  {
    keys: ['G'],
    title: 'Complete Sale & Receipt Preview',
    description: 'Finalize the transaction inside Complete Checkout and slide into the receipt preview.',
  },
  {
    keys: ['Ctrl', 'K'],
    title: 'Global Search',
    description: 'Search across all permitted modules, products, customers, and transactions.',
  },
];

export function KeyboardShortcutsModal({ open, onOpenChange }: KeyboardShortcutsModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-primary" />
            Keyboard Shortcuts
          </DialogTitle>
          <DialogDescription>
            Speed up POS navigation and checkout. Available to both Admin and Cashier users.
          </DialogDescription>
        </DialogHeader>

        <div className="divide-y divide-border rounded-md border border-border">
          {SHORTCUT_ITEMS.map((item) => (
            <div key={item.title} className="flex items-start justify-between gap-3 p-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground">{item.title}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{item.description}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {item.keys.map((key) => (
                  <kbd
                    key={key}
                    className="inline-flex min-w-[2rem] items-center justify-center rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-800 shadow-sm"
                  >
                    {key}
                  </kbd>
                ))}
              </div>
            </div>
          ))}
        </div>

        <p className="text-[11px] text-muted-foreground">
          Shortcuts automatically pause while typing in regular input fields and textareas to avoid
          interfering with form entry.
        </p>

        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
