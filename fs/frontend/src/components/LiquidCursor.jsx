import React, { useEffect, useId, useRef, useState } from 'react';

// Originkit Liquid Carve physics adapted for a solid single-droplet desktop cursor follower
const GOO_STRENGTH = 5;
const FOLLOW_TAU = 0.065;
const SQUASH_TAU = 0.09;
const SQUASH_PER_PX_PER_SEC = 0.0011;
const SQUASH_MAX = 1.6;
const SCALE_TAU = 0.085;

const COLOR_RED = '#851827';
const COLOR_YELLOW = '#FCE130';
const COLOR_INK = '#240905';

function pickCursorColor(target) {
  if (!target || typeof target.closest !== 'function') return COLOR_RED;
  if (
    target.closest(
      '.lp-nav-wrap, .lp-nav-bar, .lp-band-dark, .lp-mission-stage, footer, .lp-dob-red, .lp-lsb-red, .lp-dob-dark, .lp-lsb-dark, .lp-lsb-dark-nav',
    )
  ) {
    return COLOR_YELLOW;
  }
  if (target.closest('.lp-locator-shell, .lp-dob-yellow, .lp-lsb-yellow, .lp-lsb-yellow-on-red')) {
    return COLOR_INK;
  }
  return COLOR_RED;
}

// Solid single-droplet liquid cursor follower scoped strictly to the Landing Page:
// - One solid gooey droplet with Originkit exponential follow + velocity squash-and-stretch.
// - Never goes hollow on button hover; subtly tightens so button labels remain legible.
// - Automatically sleeps when pointer is idle, and disables itself on touch or prefers-reduced-motion.
export function LiquidCursor({ reducedMotion = false }) {
  const [enabled, setEnabled] = useState(false);

  const rootSvgRef = useRef(null);
  const fillGroupRef = useRef(null);
  const followRef = useRef(null);
  const squashRef = useRef(null);

  const rawId = useId();
  const uid = rawId.replace(/[:]/g, '');
  const filterId = `lp-cursor-goo-${uid}`;

  useEffect(() => {
    if (reducedMotion || typeof window === 'undefined' || !window.matchMedia) {
      setEnabled(false);
      return undefined;
    }
    const mq = window.matchMedia('(pointer: fine) and (hover: hover)');
    const sync = () => setEnabled(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, [reducedMotion]);

  useEffect(() => {
    if (!enabled) return undefined;

    const st = {
      visible: false,
      interactive: false,
      pressed: false,
      color: COLOR_RED,
      tx: -120,
      ty: -120,
      x: -120,
      y: -120,
      squash: 1,
      angle: 0,
      sizeScale: 1,
      idleFrames: 0,
    };

    let rafId = 0;
    let lastTs = 0;

    function startLoop() {
      if (rafId) return;
      st.idleFrames = 0;
      lastTs = performance.now();
      rafId = window.requestAnimationFrame(tick);
    }

    function applyColor(nextColor) {
      if (st.color === nextColor) return;
      st.color = nextColor;
      if (fillGroupRef.current) {
        fillGroupRef.current.style.color = nextColor;
      }
    }

    function tick(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const kFollow = 1 - Math.exp(-dt / FOLLOW_TAU);
      const kSquash = 1 - Math.exp(-dt / SQUASH_TAU);
      const kScale = 1 - Math.exp(-dt / SCALE_TAU);

      const dx = (st.tx - st.x) * kFollow;
      const dy = (st.ty - st.y) * kFollow;
      st.x += dx;
      st.y += dy;

      const speed = Math.hypot(dx, dy) / dt;
      const wantSquash = Math.min(SQUASH_MAX, 1 + speed * SQUASH_PER_PX_PER_SEC);
      st.squash += (wantSquash - st.squash) * kSquash;
      if (speed > 8) {
        st.angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      }

      const targetScale = st.pressed ? 0.65 : st.interactive ? 0.8 : 1;
      st.sizeScale += (targetScale - st.sizeScale) * kScale;

      const sx = (st.squash * st.sizeScale).toFixed(3);
      const sy = ((1 / st.squash) * st.sizeScale).toFixed(3);

      if (followRef.current) {
        followRef.current.style.transform = `translate3d(${st.x.toFixed(2)}px, ${st.y.toFixed(2)}px, 0)`;
      }
      if (squashRef.current) {
        squashRef.current.style.transform = `rotate(${st.angle.toFixed(1)}deg) scale(${sx}, ${sy})`;
      }

      const settled =
        Math.hypot(st.tx - st.x, st.ty - st.y) < 0.08 &&
        Math.abs(st.squash - 1) < 0.005 &&
        Math.abs(st.sizeScale - targetScale) < 0.005;

      if (settled) {
        st.idleFrames += 1;
      } else {
        st.idleFrames = 0;
      }

      if (st.idleFrames > 10) {
        rafId = 0;
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    }

    function onMove(e) {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      const firstShow = !st.visible;
      st.tx = e.clientX;
      st.ty = e.clientY;
      if (firstShow) {
        st.visible = true;
        st.x = e.clientX;
        st.y = e.clientY;
        if (rootSvgRef.current) rootSvgRef.current.style.opacity = '1';
      }
      const target = e.target;
      st.interactive = Boolean(
        target &&
          typeof target.closest === 'function' &&
          target.closest('a, button, [role="button"], [role="tab"], input, select, summary'),
      );
      applyColor(pickCursorColor(target));
      startLoop();
    }

    function onDown() {
      st.pressed = true;
      startLoop();
    }

    function onUp() {
      st.pressed = false;
      startLoop();
    }

    function onLeaveWindow() {
      st.visible = false;
      st.interactive = false;
      st.pressed = false;
      if (rootSvgRef.current) rootSvgRef.current.style.opacity = '0';
    }

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    document.addEventListener('mouseleave', onLeaveWindow);
    window.addEventListener('blur', onLeaveWindow);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      document.removeEventListener('mouseleave', onLeaveWindow);
      window.removeEventListener('blur', onLeaveWindow);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <svg
      ref={rootSvgRef}
      aria-hidden="true"
      className="fixed inset-0 w-screen h-screen pointer-events-none z-[60] transition-opacity duration-200"
      style={{ opacity: 0 }}
    >
      <defs>
        <filter id={filterId} filterUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
          <feGaussianBlur in="SourceGraphic" stdDeviation={GOO_STRENGTH} result="blur" />
          <feColorMatrix
            in="blur"
            mode="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 19 -9"
          />
        </filter>
      </defs>

      <g
        ref={fillGroupRef}
        filter={`url(#${filterId})`}
        style={{ color: COLOR_RED, transition: 'color 180ms ease' }}
      >
        <g ref={followRef}>
          <g ref={squashRef} style={{ transformOrigin: '0px 0px' }}>
            <circle cx="0" cy="0" r="12" fill="currentColor" />
          </g>
        </g>
      </g>
    </svg>
  );
}
