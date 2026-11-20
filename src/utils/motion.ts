import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

let scrollTriggerRegistered = false;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Calm, studio-grade entrance + subtle pointer parallax on the Dashboard
 * (inspired by ArtCraft / Craft Launcher restraint — zero gimmicky bounce or sparks).
 */
export function mountDashboardMotion(root: HTMLElement | null): () => void {
  if (!root || prefersReducedMotion()) {
    return () => undefined;
  }

  if (!scrollTriggerRegistered) {
    gsap.registerPlugin(ScrollTrigger);
    scrollTriggerRegistered = true;
  }

  const cleanups: Array<() => void> = [];

  const ctx = gsap.context(() => {
    const heroTargets = root.querySelectorAll(
      '.dashboard-v2__hero-copy h1, .dashboard-v2__hero-copy > p, .dashboard-v2__hero-actions, .dashboard-v2__proof > span',
    );
    if (heroTargets.length > 0) {
      gsap.fromTo(
        heroTargets,
        { y: 14, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.52,
          stagger: 0.055,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
        },
      );
    }

    const stageCards = root.querySelectorAll(
      '.stage-file--main, .stage-file--back, .stage-file--side, .stage-security',
    );
    if (stageCards.length > 0) {
      gsap.fromTo(
        stageCards,
        { y: 18, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.6,
          stagger: 0.07,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
        },
      );
    }

    const metrics = root.querySelectorAll('.dashboard-v2__metrics > div');
    if (metrics.length > 0) {
      gsap.fromTo(
        metrics,
        { y: 10, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.42,
          stagger: 0.05,
          delay: 0.12,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
        },
      );
    }

    // Subtle 3D tilt parallax on hero stage
    const stage = root.querySelector<HTMLElement>('.dashboard-v2__stage');
    if (stage) {
      const rotX = gsap.quickTo(stage, 'rotationX', { duration: 0.5, ease: 'power2.out' });
      const rotY = gsap.quickTo(stage, 'rotationY', { duration: 0.5, ease: 'power2.out' });

      const onMove = (e: PointerEvent) => {
        const rect = stage.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const nx = (e.clientX - rect.left) / rect.width - 0.5;
        const ny = (e.clientY - rect.top) / rect.height - 0.5;
        rotY(nx * 6);
        rotX(-ny * 6);
      };

      const onLeave = () => {
        rotX(0);
        rotY(0);
      };

      stage.addEventListener('pointermove', onMove);
      stage.addEventListener('pointerleave', onLeave);
      cleanups.push(() => {
        stage.removeEventListener('pointermove', onMove);
        stage.removeEventListener('pointerleave', onLeave);
      });
    }

    // Scroll-triggered editorial section reveals (/ 01, / 02, / 03)
    const editorialSections = root.querySelectorAll(
      '.dashboard-v2__finder, .dashboard-v2__library, .dashboard-v2__privacy',
    );
    editorialSections.forEach((section) => {
      gsap.fromTo(
        section,
        { y: 16, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.48,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: section,
            start: 'top 90%',
            once: true,
          },
        },
      );
    });
  }, root);

  return () => {
    cleanups.forEach((fn) => fn());
    ctx.revert();
  };
}

/**
 * Smoothly staggers visible tool cards when filtering or expanding the library.
 */
export function animateToolCardsIn(grid: HTMLElement | null): void {
  if (!grid || prefersReducedMotion()) return;
  const cards = grid.querySelectorAll('.tool-card-v2');
  if (cards.length === 0) return;

  gsap.killTweensOf(cards);
  gsap.fromTo(
    cards,
    { y: 12, opacity: 0 },
    {
      y: 0,
      opacity: 1,
      duration: 0.32,
      stagger: { amount: 0.16, from: 'start' },
      ease: 'power2.out',
      clearProps: 'transform,opacity',
    },
  );
}

/**
 * Subtle studio entrance for tool page headers.
 */
export function animateToolHeaderEntrance(header: HTMLElement | null): () => void {
  if (!header || prefersReducedMotion()) return () => undefined;

  const ctx = gsap.context(() => {
    gsap.fromTo(
      header,
      { y: -6, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.26, ease: 'power2.out', clearProps: 'transform,opacity' },
    );
  }, header);

  return () => ctx.revert();
}

const HOVER_TARGET_SELECTOR = [
  '.tool-card-v2',
  '.dashboard-v2__hero-actions button',
  '.dashboard-v2__recent button',
  '.dashboard-v2__filters button',
  '.dashboard-v2__section-heading > button',
  '.upload-dropzone__primary',
  '.result-download-action',
].join(', ');

/**
 * Restrained studio hover micro-interactions (no click sparks, no jitter).
 */
export function mountSitewideGsapHovers(): () => void {
  if (typeof document === 'undefined' || prefersReducedMotion()) {
    return () => undefined;
  }

  let activeHoverEl: HTMLElement | null = null;

  const onPointerOver = (e: PointerEvent) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(HOVER_TARGET_SELECTOR);
    if (!target || target === activeHoverEl) return;
    activeHoverEl = target;

    if (target.classList.contains('tool-card-v2')) {
      gsap.to(target, { y: -2, duration: 0.2, ease: 'power2.out', overwrite: 'auto' });
      const arrow = target.querySelector('.tool-card-v2__arrow');
      if (arrow) gsap.to(arrow, { x: 2, y: -2, duration: 0.2, ease: 'power2.out' });
    } else {
      gsap.to(target, { y: -1, duration: 0.16, ease: 'power2.out', overwrite: 'auto' });
    }
  };

  const onPointerOut = (e: PointerEvent) => {
    if (!activeHoverEl) return;
    const related = e.relatedTarget as Node | null;
    if (related && activeHoverEl.contains(related)) return;

    const el = activeHoverEl;
    activeHoverEl = null;

    if (el.classList.contains('tool-card-v2')) {
      gsap.to(el, { y: 0, duration: 0.22, ease: 'power2.out', overwrite: 'auto' });
      const arrow = el.querySelector('.tool-card-v2__arrow');
      if (arrow) gsap.to(arrow, { x: 0, y: 0, duration: 0.2, ease: 'power2.out' });
    } else {
      gsap.to(el, { y: 0, duration: 0.16, ease: 'power2.out', overwrite: 'auto' });
    }
  };

  document.addEventListener('pointerover', onPointerOver);
  document.addEventListener('pointerout', onPointerOut);

  return () => {
    document.removeEventListener('pointerover', onPointerOver);
    document.removeEventListener('pointerout', onPointerOut);
  };
}

/**
 * Watches for newly mounted workbench panels, processing stages, and result cards
 * and transitions them in smoothly with restrained GSAP motion.
 */
export function mountWorkbenchMotionObserver(): () => void {
  if (
    typeof document === 'undefined' ||
    typeof MutationObserver === 'undefined' ||
    prefersReducedMotion()
  ) {
    return () => undefined;
  }

  const animatedSelector =
    '.result-hero-deck, .converter-result-panel, .tool-processing-stage, .command-palette, .audio-analysis-results';

  const animateNode = (el: HTMLElement) => {
    if (el.dataset.gsapEntered === '1') return;
    el.dataset.gsapEntered = '1';
    gsap.fromTo(
      el,
      { y: 10, opacity: 0 },
      {
        y: 0,
        opacity: 1,
        duration: 0.28,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
      },
    );
  };

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        if (node.matches(animatedSelector)) {
          animateNode(node);
        }
        node.querySelectorAll<HTMLElement>(animatedSelector).forEach(animateNode);
      }
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });

  return () => {
    observer.disconnect();
  };
}
