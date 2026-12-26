export function isInsideToolbarPortal(node: Node | null): boolean {
  if (!(node instanceof Element)) return false;
  return Boolean(
    node.closest('[data-toolbar-portal="true"]') ||
      node.closest('[data-slot="select-content"]') ||
      node.closest('[role="listbox"]'),
  );
}

/**
 * Returns true only when `el` is the topmost open toolbar portal layer so nested
 * Escape presses dismiss the innermost dropdown/color-picker before its parent popover.
 */
export function isTopmostToolbarPortal(el: Element | null): boolean {
  if (!el || typeof document === 'undefined') return false;
  if (document.querySelector('[data-slot="select-content"]')) return false;
  const hasExternalListbox = Array.from(document.querySelectorAll('[role="listbox"]')).some(
    node => !el.contains(node),
  );
  if (hasExternalListbox) return false;
  const portals = document.querySelectorAll('[data-toolbar-portal="true"]');
  return portals.length > 0 && portals[portals.length - 1] === el;
}
