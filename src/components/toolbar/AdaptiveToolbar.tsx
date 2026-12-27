import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { WarmTooltipGroup } from '../WarmTooltip';
import { ToolbarGroup, ToolbarSeparator } from './ToolbarPrimitives';
import { ToolbarOverflow } from './ToolbarDropdown';
import { computeOverflowGroups } from './overflowSolver';
import './toolbar.css';

export interface AdaptiveToolbarSection {
  id: string;
  /** Optional suffix appended to width-cache key so dynamic mode changes invalidate stale cached width. */
  cacheKey?: string;
  label?: string;
  /** Higher values remain inline longer (default 10). */
  priority?: number;
  /** Set false for primary controls that must never move into overflow. */
  overflowEligible?: boolean;
  /** Fallback width (px) used before the section has been measured inline. */
  minWidth?: number;
  muted?: boolean;
  alignEnd?: boolean;
  /** Inline toolbar content (also reused inside overflow when `overflowContent` is omitted). */
  content: React.ReactNode;
  /** Optional overflow-friendly layout rendered inside the overflow popover. */
  overflowContent?: React.ReactNode;
  className?: string;
}

export interface AdaptiveToolbarRowProps {
  sections: readonly AdaptiveToolbarSection[];
  ariaLabel?: string;
  overflowTitle?: string;
  className?: string;
  /** Horizontal gap allowance between adjacent sections (separator + gaps). */
  gap?: number;
  /** Extra width buffer (px) before restoring a previously overflowed section. */
  restoreBuffer?: number;
}

/**
 * Container-aware adaptive toolbar row.
 * Measures only the outer container (never shrinking children) to prevent ResizeObserver loops,
 * caches each inline section's measured width so restoration preserves order without flicker,
 * and groups overflowed sections cleanly inside `ToolbarOverflow`.
 */
export const AdaptiveToolbarRow: React.FC<AdaptiveToolbarRowProps> = ({
  sections,
  ariaLabel,
  overflowTitle = 'More tools',
  className,
  gap = 15,
  restoreBuffer = 10,
}) => {
  const rowRef = useRef<HTMLDivElement>(null);
  const sectionsRef = useRef(sections);
  sectionsRef.current = sections;
  const sectionRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const widthCacheRef = useRef<Map<string, number>>(new Map());
  const overflowIdsRef = useRef<string[]>([]);
  const [overflowIds, setOverflowIds] = useState<string[]>([]);

  const sectionIdsKey = sections.map(section => `${section.id}:${section.cacheKey ?? ''}`).join('\0');

  const recompute = useCallback(() => {
    const row = rowRef.current;
    if (!row) return;
    const currentSections = sectionsRef.current;
    const availableWidth = row.clientWidth;

    // Cache current inline measurements without mutating DOM or causing layout thrash loops.
    for (const section of currentSections) {
      const el = sectionRefs.current.get(section.id);
      const cacheKey = `${section.id}::${section.cacheKey ?? ''}`;
      if (el && el.offsetWidth > 0) {
        widthCacheRef.current.set(cacheKey, el.offsetWidth);
      }
    }

    const specs = currentSections.map(section => ({
      id: section.id,
      priority: section.priority,
      overflowEligible: section.overflowEligible,
      width: widthCacheRef.current.get(`${section.id}::${section.cacheKey ?? ''}`) ?? section.minWidth ?? 96,
    }));

    const result = computeOverflowGroups(specs, availableWidth, {
      gap,
      overflowTriggerWidth: 54,
      previousOverflowIds: overflowIdsRef.current,
      restoreBuffer,
    });

    const prevKey = overflowIdsRef.current.join('\0');
    const nextKey = result.overflowIds.join('\0');
    if (prevKey !== nextKey) {
      overflowIdsRef.current = result.overflowIds;
      setOverflowIds(result.overflowIds);
    }
  }, [gap, restoreBuffer]);

  // Re-evaluate when the set of sections or gap/buffer parameters changes.
  useLayoutEffect(() => {
    recompute();
  }, [recompute, sectionIdsKey]);

  // Observe container width once per mounted toolbar (no teardown/recreate churn on parent renders).
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row || typeof ResizeObserver === 'undefined') return;

    let rafId: number | null = null;
    const scheduleRecompute = () => {
      if (rafId !== null) return;
      let ranSync = false;
      const id = requestAnimationFrame(() => {
        ranSync = true;
        rafId = null;
        recompute();
      });
      if (!ranSync) rafId = id;
    };

    const observer = new ResizeObserver(scheduleRecompute);
    observer.observe(row);

    return () => {
      observer.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [recompute]);

  const overflowSet = useMemo(() => new Set(overflowIds), [overflowIds]);
  const visibleSections = useMemo(
    () => sections.filter(section => !overflowSet.has(section.id)),
    [sections, overflowSet],
  );
  const overflowSections = useMemo(
    () => sections.filter(section => overflowSet.has(section.id)),
    [sections, overflowSet],
  );

  const leadingVisible = useMemo(
    () => visibleSections.filter(section => !section.alignEnd),
    [visibleSections],
  );
  const trailingVisible = useMemo(
    () => visibleSections.filter(section => section.alignEnd),
    [visibleSections],
  );

  const registerSectionRef = (id: string) => (el: HTMLDivElement | null) => {
    if (el) sectionRefs.current.set(id, el);
    else sectionRefs.current.delete(id);
  };

  const renderOverflowTrigger = () => (
    <>
      {leadingVisible.length > 0 && <ToolbarSeparator />}
      <div className={cn('ctb-section', trailingVisible.length === 0 && 'ctb-group--end')}>
        <ToolbarOverflow title={overflowTitle} badgeCount={overflowSections.length}>
          <div className="ctb-overflow-list">
            {overflowSections.map(section => (
              <div
                key={section.id}
                className="ctb-overflow-section"
                role="group"
                aria-label={section.label ?? section.id}
              >
                {section.label && (
                  <span className="ctb-overflow-section__label">{section.label}</span>
                )}
                <div className="ctb-overflow-section__controls">
                  {section.overflowContent ?? section.content}
                </div>
              </div>
            ))}
          </div>
        </ToolbarOverflow>
      </div>
    </>
  );

  return (
    <WarmTooltipGroup delay={140} warmWindow={400}>
      <div className="ctb-row-host">
        <div ref={rowRef} className={cn('ctb-row', className)} aria-label={ariaLabel}>
          {leadingVisible.map((section, index) => (
            <React.Fragment key={section.id}>
              {index > 0 && <ToolbarSeparator />}
              <div ref={registerSectionRef(section.id)} className="ctb-section">
                <ToolbarGroup
                  label={section.label}
                  muted={section.muted}
                  className={section.className}
                >
                  {section.content}
                </ToolbarGroup>
              </div>
            </React.Fragment>
          ))}

          {overflowSections.length > 0 && renderOverflowTrigger()}

          {trailingVisible.map((section, index) => (
            <React.Fragment key={section.id}>
              <div
                ref={registerSectionRef(section.id)}
                className={cn('ctb-section', index === 0 && 'ctb-group--end')}
              >
                <ToolbarGroup
                  label={section.label}
                  muted={section.muted}
                  className={section.className}
                >
                  {section.content}
                </ToolbarGroup>
              </div>
            </React.Fragment>
          ))}
        </div>
      </div>
    </WarmTooltipGroup>
  );
};
