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
 * Runs the playful staggered entrance + floating hero stage + interactive 3D pointer parallax
 * on the Dashboard. Returns a cleanup function for React `useEffect`.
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
    // 1. Hero copy stagger
    const heroTargets = root.querySelectorAll(
      '.dashboard-v2__hero-copy h1, .dashboard-v2__hero-copy > p, .dashboard-v2__hero-actions, .dashboard-v2__proof > span',
    );
    if (heroTargets.length > 0) {
      gsap.fromTo(
        heroTargets,
        { y: 20, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.65,
          stagger: 0.07,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
        },
      );
    }

    // 2. Orbital hero stage pop-in
    const stageCards = root.querySelectorAll(
      '.stage-file--main, .stage-file--back, .stage-file--side, .stage-security',
    );
    if (stageCards.length > 0) {
      gsap.fromTo(
        stageCards,
        { y: 26, scale: 0.92, opacity: 0 },
        {
          y: 0,
          scale: 1,
          opacity: 1,
          duration: 0.75,
          stagger: 0.09,
          ease: 'back.out(1.45)',
          clearProps: 'transform,opacity',
        },
      );
    }

    // 3. Gentle continuous ambient float on background cards & orbits
    const backCard = root.querySelector('.stage-file--back');
    if (backCard) {
      gsap.to(backCard, {
        y: -8,
        rotation: 1.5,
        duration: 3.1,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      });
    }

    const sideCard = root.querySelector('.stage-file--side');
    if (sideCard) {
      gsap.to(sideCard, {
        y: 7,
        rotation: -1.5,
        duration: 3.6,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      });
    }

    const securityPill = root.querySelector('.stage-security');
    if (securityPill) {
      gsap.to(securityPill, {
        y: -5,
        duration: 2.7,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      });
    }

    // 4. Metrics strip stagger
    const metrics = root.querySelectorAll('.dashboard-v2__metrics > div');
    if (metrics.length > 0) {
      gsap.fromTo(
        metrics,
        { y: 14, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.5,
          stagger: 0.06,
          delay: 0.15,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
        },
      );
    }

    // 5. Interactive 3D tilt parallax on the hero stage
    const stage = root.querySelector<HTMLElement>('.dashboard-v2__stage');
    if (stage) {
      const rotX = gsap.quickTo(stage, 'rotationX', { duration: 0.45, ease: 'power2.out' });
      const rotY = gsap.quickTo(stage, 'rotationY', { duration: 0.45, ease: 'power2.out' });

      const onMove = (e: PointerEvent) => {
        const rect = stage.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const nx = (e.clientX - rect.left) / rect.width - 0.5;
        const ny = (e.clientY - rect.top) / rect.height - 0.5;
        rotY(nx * 10);
        rotX(-ny * 10);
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

    // 6. Scroll-triggered editorial section reveals (/ 01, / 02, / 03)
    const editorialSections = root.querySelectorAll(
      '.dashboard-v2__finder, .dashboard-v2__library, .dashboard-v2__privacy',
    );
    editorialSections.forEach((section) => {
      gsap.fromTo(
        section,
        { y: 22, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.55,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: section,
            start: 'top 88%',
            once: true,
          },
        },
      );
    });

    // 7. Playful interactive hardware pad click bounce in hero stage
    const pads = root.querySelectorAll<HTMLElement>('.stage-file');
    pads.forEach((pad) => {
      const onPadDown = () => {
        gsap.fromTo(
          pad,
          { scale: 0.94 },
          { scale: 1, duration: 0.42, ease: 'elastic.out(1.2, 0.45)', clearProps: 'scale' },
        );
      };
      pad.addEventListener('pointerdown', onPadDown);
      cleanups.push(() => pad.removeEventListener('pointerdown', onPadDown));
    });
  }, root);

  return () => {
    cleanups.forEach((fn) => fn());
    ctx.revert();
  };
}

/**
 * Staggers visible tool cards whenever the filter or library expansion changes.
 */
export function animateToolCardsIn(grid: HTMLElement | null): void {
  if (!grid || prefersReducedMotion()) return;
  const cards = grid.querySelectorAll('.tool-card-v2');
  if (cards.length === 0) return;

  gsap.killTweensOf(cards);
  gsap.fromTo(
    cards,
    { y: 16, opacity: 0, scale: 0.98 },
    {
      y: 0,
      opacity: 1,
      scale: 1,
      duration: 0.36,
      stagger: { amount: 0.22, from: 'start' },
      ease: 'power2.out',
      clearProps: 'transform,opacity',
    },
  );
}

/**
 * Crisp entrance for individual tool page headers.
 */
export function animateToolHeaderEntrance(header: HTMLElement | null): () => void {
  if (!header || prefersReducedMotion()) return () => undefined;

  const ctx = gsap.context(() => {
    gsap.fromTo(
      header,
      { y: -10, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.35, ease: 'power2.out', clearProps: 'transform,opacity' },
    );
    const icon = header.querySelector('.tool-layout__icon');
    if (icon) {
      gsap.fromTo(
        icon,
        { scale: 0.85, rotate: -6 },
        { scale: 1, rotate: 0, duration: 0.45, ease: 'back.out(1.7)', clearProps: 'transform' },
      );
    }
  }, header);

  return () => ctx.revert();
}

const HOVER_TARGET_SELECTOR = [
  '.tool-card-v2',
  '.dashboard-v2__hero-actions button',
  '.dashboard-v2__recent button',
  '.dashboard-v2__filters button',
  '.dashboard-v2__section-heading > button',
  '#simple-nav .nav-desktop__trigger',
  '#simple-nav .app-nav__search',
  '#simple-nav .nav-private',
  '.upload-dropzone__primary',
  '.tool-layout__back',
  '.result-download-action',
].join(', ');

/**
 * Delegated sitewide GSAP hover & press micro-interactions across buttons, cards, and nav triggers.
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
      gsap.to(target, { y: -4, duration: 0.24, ease: 'power2.out', overwrite: 'auto' });
      const icon = target.querySelector('.tool-card-v2__icon');
      const arrow = target.querySelector('.tool-card-v2__arrow');
      if (icon) gsap.to(icon, { scale: 1.08, rotate: -4, duration: 0.28, ease: 'back.out(2)' });
      if (arrow) gsap.to(arrow, { x: 3, y: -3, duration: 0.22, ease: 'power2.out' });
    } else {
      gsap.to(target, { y: -1.5, duration: 0.18, ease: 'power2.out', overwrite: 'auto' });
    }
  };

  const onPointerOut = (e: PointerEvent) => {
    if (!activeHoverEl) return;
    const related = e.relatedTarget as Node | null;
    if (related && activeHoverEl.contains(related)) return;

    const el = activeHoverEl;
    activeHoverEl = null;

    if (el.classList.contains('tool-card-v2')) {
      gsap.to(el, { y: 0, duration: 0.28, ease: 'power2.out', overwrite: 'auto' });
      const icon = el.querySelector('.tool-card-v2__icon');
      const arrow = el.querySelector('.tool-card-v2__arrow');
      if (icon) gsap.to(icon, { scale: 1, rotate: 0, duration: 0.26, ease: 'power2.out' });
      if (arrow) gsap.to(arrow, { x: 0, y: 0, duration: 0.22, ease: 'power2.out' });
    } else {
      gsap.to(el, { y: 0, scale: 1, duration: 0.2, ease: 'power2.out', overwrite: 'auto' });
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(HOVER_TARGET_SELECTOR);
    if (!target) return;
    gsap.to(target, { scale: 0.97, duration: 0.1, ease: 'power2.out', overwrite: 'auto' });
  };

  const onPointerUp = (e: PointerEvent) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(HOVER_TARGET_SELECTOR);
    if (!target) return;
    gsap.to(target, { scale: 1, duration: 0.26, ease: 'back.out(2.2)', overwrite: 'auto' });
  };

  document.addEventListener('pointerover', onPointerOver);
  document.addEventListener('pointerout', onPointerOut);
  document.addEventListener('pointerdown', onPointerDown);
  document.addEventListener('pointerup', onPointerUp);

  return () => {
    document.removeEventListener('pointerover', onPointerOver);
    document.removeEventListener('pointerout', onPointerOut);
    document.removeEventListener('pointerdown', onPointerDown);
    document.removeEventListener('pointerup', onPointerUp);
  };
}

function spawnHardwareClickSpark(x: number, y: number): void {
  if (typeof document === 'undefined' || prefersReducedMotion()) return;
  const container = document.createElement('div');
  container.setAttribute('aria-hidden', 'true');
  container.style.cssText = `
    position: fixed;
    left: ${x}px;
    top: ${y}px;
    width: 0;
    height: 0;
    pointer-events: none;
    z-index: 99999;
  `;

  // Crisp expanding hardware reticle
  const ring = document.createElement('span');
  ring.style.cssText = `
    position: absolute;
    left: -6px;
    top: -6px;
    width: 12px;
    height: 12px;
    border: 1px solid rgba(255, 77, 46, 0.85);
    border-radius: 1px;
  `;
  container.appendChild(ring);

  const colors = ['#ff4d2e', '#f5b82e', '#2ce583', '#f2f2f3'];
  const dots: HTMLElement[] = [];
  for (let i = 0; i < 6; i += 1) {
    const dot = document.createElement('span');
    dot.style.cssText = `
      position: absolute;
      left: -1.5px;
      top: -1.5px;
      width: 3px;
      height: 3px;
      background: ${colors[i % colors.length]};
    `;
    container.appendChild(dot);
    dots.push(dot);
  }

  document.body.appendChild(container);

  gsap.to(ring, {
    scale: 2.8,
    opacity: 0,
    rotation: 45,
    duration: 0.36,
    ease: 'power2.out',
  });

  dots.forEach((dot, idx) => {
    const angle = (Math.PI * 2 * idx) / dots.length + Math.random() * 0.3;
    const dist = 14 + Math.random() * 14;
    gsap.to(dot, {
      x: Math.cos(angle) * dist,
      y: Math.sin(angle) * dist,
      opacity: 0,
      scale: 0.4,
      duration: 0.34,
      ease: 'power3.out',
    });
  });

  window.setTimeout(() => {
    container.remove();
  }, 400);
}

/**
 * Watches for newly mounted workbench panels, processing stages, and result cards
 * and animates them in cleanly with GSAP.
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
    '.result-hero-deck, .converter-result-panel, .tool-processing-stage, .command-palette, .audio-analysis-results, .image-batch-results__card';

  const animateNode = (el: HTMLElement) => {
    if (el.dataset.gsapEntered === '1') return;
    el.dataset.gsapEntered = '1';
    gsap.fromTo(
      el,
      { y: 16, opacity: 0, scale: 0.985 },
      {
        y: 0,
        opacity: 1,
        scale: 1,
        duration: 0.38,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      },
    );
    if (el.classList.contains('result-hero-deck') || el.classList.contains('converter-result-panel')) {
      const rect = el.getBoundingClientRect();
      spawnHardwareClickSpark(rect.left + rect.width * 0.5, Math.max(80, rect.top + 28));
    }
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

  const onClickSpark = (e: MouseEvent) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(
      'button:not([role="switch"]), .tool-card-v2, .result-download-action',
    );
    if (!target || e.clientX === 0 && e.clientY === 0) return;
    spawnHardwareClickSpark(e.clientX, e.clientY);
  };

  document.addEventListener('click', onClickSpark);

  return () => {
    observer.disconnect();
    document.removeEventListener('click', onClickSpark);
  };
}
