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
