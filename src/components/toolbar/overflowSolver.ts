export interface AdaptiveToolbarItemSpec {
  id: string;
  /** Higher values stay visible longer. Defaults to 10. */
  priority?: number;
  /** Controls marked false stay inline and never move into overflow. */
  overflowEligible?: boolean;
  /** Measured or minimum width in pixels required when visible inline. */
  width: number;
}

export interface AdaptiveToolbarResolution {
  visibleIds: string[];
  overflowIds: string[];
}

export interface AdaptiveToolbarOptions {
  /** Reserved width (px) for the overflow trigger button when at least one item overflows. */
  overflowTriggerWidth?: number;
  /** Horizontal gap (px) between adjacent visible sections (separator + row gap). */
  gap?: number;
  /** Currently overflowed IDs used to apply restoration hysteresis and avoid flicker. */
  previousOverflowIds?: readonly string[];
  /** Extra width (px) required before restoring a previously overflowed item. */
  restoreBuffer?: number;
}

/**
 * Pure priority-based overflow solver preserving group integrity and original declaration order.
 * Ties in priority collapse right-to-left (later items overflow before earlier ones).
 * When `availableWidth <= 0` (e.g. SSR, hidden tab, jsdom), all items remain inline.
 */
export function computeOverflowGroups(
  items: readonly AdaptiveToolbarItemSpec[],
  availableWidth: number,
  options: AdaptiveToolbarOptions = {},
): AdaptiveToolbarResolution {
  if (items.length === 0 || !Number.isFinite(availableWidth) || availableWidth <= 0) {
    return { visibleIds: items.map(item => item.id), overflowIds: [] };
  }

  const {
    overflowTriggerWidth = 54,
    gap = 15,
    previousOverflowIds = [],
    restoreBuffer = 10,
  } = options;

  const previousOverflow = new Set(previousOverflowIds);

  const widthOf = (item: AdaptiveToolbarItemSpec): number => {
    const base = Math.max(0, Number.isFinite(item.width) ? item.width : 0);
    return previousOverflow.has(item.id) ? base + restoreBuffer : base;
  };

  const totalInlineWidth = (list: readonly AdaptiveToolbarItemSpec[]): number => {
    if (list.length === 0) return 0;
    const content = list.reduce((sum, item) => sum + widthOf(item), 0);
    return content + gap * (list.length - 1);
  };

  if (totalInlineWidth(items) <= availableWidth) {
    return { visibleIds: items.map(item => item.id), overflowIds: [] };
  }

  const reserved = overflowTriggerWidth + gap;
  const budget = Math.max(0, availableWidth - reserved);
  const overflowSet = new Set<string>();

  // Sort eligible items ascending by priority; on equal priority collapse rightmost items first.
  const candidates = items
    .map((item, index) => ({ item, index, priority: item.priority ?? 10 }))
    .filter(entry => entry.item.overflowEligible !== false)
    .sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : b.index - a.index));

  const remainingWidth = (): number => {
    const visible = items.filter(item => !overflowSet.has(item.id));
    return totalInlineWidth(visible);
  };

  for (const candidate of candidates) {
    if (remainingWidth() <= budget) break;
    overflowSet.add(candidate.item.id);
  }

  const visibleIds: string[] = [];
  const overflowIds: string[] = [];
  for (const item of items) {
    if (overflowSet.has(item.id)) overflowIds.push(item.id);
    else visibleIds.push(item.id);
  }

  return { visibleIds, overflowIds };
}
