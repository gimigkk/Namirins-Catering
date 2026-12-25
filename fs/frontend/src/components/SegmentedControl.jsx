import React, { useEffect, useLayoutEffect, useRef } from 'react';
import './SegmentedControl.css';

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * Reusable fit-content segmented control with a single sliding dark pill bubble.
 * - Animates left/right on the same frame so edges never desync or fly past container bounds
 *   and the pill keeps native CSS border-radius + corner-shape: squircle.
 * - Reserves bold (700) width per button via an invisible grid sizer so labels never shift.
 * - mode: 'tabs' (tablist/tab/aria-selected) | 'radio' (radiogroup/radio/aria-checked) | 'group' (group/aria-pressed)
 * - options: [{ id, label, tone?, title?, ariaLabel?, ariaControls?, domId?, disabled? }]
 */
export function SegmentedControl({
  options = [],
  value,
  onChange,
  ariaLabel,
  mode = 'tabs',
  size = 'md',
  className = '',
  onKeyDown,
}) {
  const trackRef = useRef(null);
  const bubbleRef = useRef(null);
  const itemRefs = useRef(new Map());
  const readyRef = useRef(false);
  const lastGeomRef = useRef({ left: -1, right: -1 });
  const optionsIdKey = options.map((o) => o.id).join('|');
  const activeOption = options.find((o) => o.id === value);

  const measureGeometry = () => {
    const track = trackRef.current;
    const activeEl = itemRefs.current.get(value);
    if (!track || !activeEl) return null;

    const pad = size === 'sm' ? 3 : 4;
    const left = activeEl.offsetLeft;
    const width = activeEl.offsetWidth;
    if (width <= 0) return null;

    let contentEnd = left + width;
    itemRefs.current.forEach((el) => {
      if (!el) return;
      const end = el.offsetLeft + el.offsetWidth;
      if (end > contentEnd) contentEnd = end;
    });
    const trackW = Math.max(track.clientWidth, contentEnd + pad);
    const right = Math.max(0, trackW - (left + width));
    return { left, right };
  };

  const placeBubble = (immediate = false) => {
    const track = trackRef.current;
    const bubbleEl = bubbleRef.current;
    if (!track || !bubbleEl) return;

    const geom = measureGeometry();
    if (!geom) return;
    const { left, right } = geom;

    if (immediate) {
      track.dataset.animated = 'false';
      bubbleEl.style.left = `${left}px`;
      bubbleEl.style.right = `${right}px`;
      track.dataset.ready = 'true';
      lastGeomRef.current = { left, right };
      // Flush styles so transitions are already live before the very first user click
      void bubbleEl.offsetWidth;
      track.dataset.animated = 'true';
      return;
    }

    const prev = lastGeomRef.current;
    if (prev.left === left && prev.right === right) return;
    track.dataset.animated = 'true';
    bubbleEl.style.left = `${left}px`;
    bubbleEl.style.right = `${right}px`;
    lastGeomRef.current = { left, right };
  };

  useIsoLayoutEffect(() => {
    if (!readyRef.current || trackRef.current?.dataset.ready !== 'true') {
      placeBubble(true);
      readyRef.current = true;
      return;
    }
    placeBubble(false);
  }, [value, optionsIdKey, size]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const track = trackRef.current;
    if (!track) return undefined;

    const syncIfChanged = () => {
      const geom = measureGeometry();
      if (!geom) return;
      const prev = lastGeomRef.current;
      if (prev.left === geom.left && prev.right === geom.right) return;
      placeBubble(true);
    };

    let ro;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncIfChanged);
      ro.observe(track);
      itemRefs.current.forEach((el) => {
        if (el) ro.observe(el);
      });
    }
    window.addEventListener('resize', syncIfChanged);
    let active = true;
    if (document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (active) syncIfChanged();
      }).catch(() => {});
    }
    return () => {
      active = false;
      if (ro) ro.disconnect();
      window.removeEventListener('resize', syncIfChanged);
    };
  }, [value, optionsIdKey, size]);

  function handleKeyDown(e) {
    if (onKeyDown) onKeyDown(e);
    if (e.defaultPrevented) return;
    const enabled = options.filter((o) => !o.disabled);
    if (enabled.length < 2) return;
    const idx = enabled.findIndex((o) => o.id === value);
    let next = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      next = enabled[(idx + 1) % enabled.length];
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      next = enabled[(idx - 1 + enabled.length) % enabled.length];
    } else if (e.key === 'Home') {
      next = enabled[0];
    } else if (e.key === 'End') {
      next = enabled[enabled.length - 1];
    }
    if (!next) return;
    e.preventDefault();
    onChange(next.id);
    const el = itemRefs.current.get(next.id);
    if (el) el.focus();
  }

  const groupRole = mode === 'radio' ? 'radiogroup' : mode === 'group' ? 'group' : 'tablist';

  return (
    <div
      ref={trackRef}
      role={groupRole}
      aria-label={ariaLabel}
      data-size={size}
      data-tone={activeOption?.tone || 'default'}
      onKeyDown={handleKeyDown}
      className={`seg-control ${className}`.trim()}
    >
      <span ref={bubbleRef} aria-hidden="true" className="seg-bubble" />
      {options.map((opt) => {
        const active = opt.id === value;
        const ariaProps =
          mode === 'radio'
            ? { role: 'radio', 'aria-checked': active, tabIndex: active ? 0 : -1 }
            : mode === 'group'
              ? { 'aria-pressed': active }
              : {
                  role: 'tab',
                  'aria-selected': active,
                  tabIndex: active ? 0 : -1,
                  ...(opt.ariaControls ? { 'aria-controls': opt.ariaControls } : {}),
                };

        return (
          <button
            key={opt.id}
            id={opt.domId}
            ref={(node) => {
              if (node) itemRefs.current.set(opt.id, node);
              else itemRefs.current.delete(opt.id);
            }}
            type="button"
            disabled={opt.disabled}
            title={opt.title}
            aria-label={opt.ariaLabel}
            data-active={active ? 'true' : 'false'}
            onClick={() => {
              if (!opt.disabled) onChange(opt.id);
            }}
            className="seg-btn"
            {...ariaProps}
          >
            <span className="seg-content">
              <span className="seg-content-sizer" aria-hidden="true">
                <span className="seg-label">{opt.label}</span>
              </span>
              <span className="seg-content-live">
                <span className="seg-label">{opt.label}</span>
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
