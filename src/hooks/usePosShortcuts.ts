import { useEffect } from 'react';
import { hasOpenDialog, isEditableElement } from '@/lib/shortcuts';

interface UsePosShortcutsOptions {
  disabled: boolean;
  onOpenCheckout: () => void;
}

// Registers POS page keyboard shortcuts while ignoring editable controls and active dialogs.
export function usePosShortcuts({
  disabled,
  onOpenCheckout,
}: UsePosShortcutsOptions) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (disabled || hasOpenDialog() || isEditableElement(e.target)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;

      if (e.key.toLowerCase() === 'c') {
        e.preventDefault();
        onOpenCheckout();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [disabled, onOpenCheckout]);
}
