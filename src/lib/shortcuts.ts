// Determines whether a keyboard event originated inside an editable or dropdown control.
export function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  if (
    target.closest(
      '[contenteditable="true"], [role="listbox"], [role="combobox"], [role="menu"]'
    )
  ) {
    return true;
  }
  return Boolean(
    document.querySelector('[role="listbox"][data-state="open"], [role="menu"][data-state="open"]')
  );
}

// Detects whether any Radix or ARIA modal dialog is currently mounted and open.
export function hasOpenDialog(): boolean {
  return Boolean(document.querySelector('[role="dialog"][data-state="open"], [aria-modal="true"]'));
}
