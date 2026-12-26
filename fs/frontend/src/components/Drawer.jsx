import React, { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

const DrawerContext = createContext(null);

export function DrawerProvider({ children }) {
  const [panel, setPanel] = useState(null);
  return (
    <DrawerContext.Provider value={setPanel}>
      {children}
      {panel && <DrawerHost {...panel} clear={() => setPanel(null)} />}
    </DrawerContext.Provider>
  );
}

// Keep the last content mounted through exit, even if its source form unmounts.
export function Drawer({ open, ...content }) {
  const id = useId();
  const setPanel = useContext(DrawerContext);
  useLayoutEffect(() => {
    if (open) setPanel({ ...content, id, open });
  });
  useLayoutEffect(() => {
    if (!open) return;
    return () => setPanel(panel => panel?.id === id ? { ...panel, open: false } : panel);
  }, [id, open, setPanel]);
  return null;
}

function DrawerHost({ id, open, clear, onClose, children, className, onCancel, view, ...props }) {
  const ref = useRef(null);
  const drag = useRef(null);
  const previous = useRef(null);
  const pushedToken = useRef(null);
  const closedByPop = useRef(false);
  const pendingBack = useRef(null);
  const callbacks = useRef({ onClose, onCancel });
  callbacks.current = { onClose, onCancel };

  // Close drawer/modal cleanly on browser or mobile back gesture instead of leaving the page.
  useEffect(() => {
    if (!open || typeof window === 'undefined') return undefined;
    if (pendingBack.current) {
      window.clearTimeout(pendingBack.current);
      pendingBack.current = null;
    }
    if (!pushedToken.current) {
      const token = `drawer-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      window.history.pushState({ ...(window.history.state || {}), __drawerId: token }, '', window.location.href);
      pushedToken.current = token;
      closedByPop.current = false;
    }
    const handlePop = (event) => {
      const token = pushedToken.current;
      if (!token || event.state?.__drawerId === token) return;
      const synthetic = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
      callbacks.current.onCancel?.(synthetic);
      if (synthetic.defaultPrevented) {
        window.history.pushState({ ...(event.state || {}), __drawerId: token }, '', window.location.href);
        return;
      }
      closedByPop.current = true;
      pushedToken.current = null;
      callbacks.current.onClose?.();
    };
    window.addEventListener('popstate', handlePop);
    return () => {
      window.removeEventListener('popstate', handlePop);
      const token = pushedToken.current;
      if (!token) return;
      if (closedByPop.current) {
        pushedToken.current = null;
        closedByPop.current = false;
        return;
      }
      pendingBack.current = window.setTimeout(() => {
        pendingBack.current = null;
        if (pushedToken.current === token && window.history.state?.__drawerId === token) {
          pushedToken.current = null;
          window.history.back();
        } else {
          pushedToken.current = null;
        }
      }, 0);
    };
  }, [open]);

  useLayoutEffect(() => {
    const node = ref.current;
    const opener = document.activeElement;
    node.showModal();
    if (opener?.closest('.kitchen-bar') &&
        window.matchMedia('(min-width: 1024px) and (prefers-reduced-motion: no-preference)').matches) {
      const from = opener.getBoundingClientRect();
      const to = node.getBoundingClientRect();
      const x = from.left - to.left + (from.width - to.width) / 2;
      const y = from.top - to.top + (from.height - to.height) / 2;
      node.animate([
        { transform: `translate(${x}px, ${y}px) scale(${from.width / to.width}, ${from.height / to.height})`, borderRadius: '50px' },
        { transform: 'none', borderRadius: '24px' },
      ], { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    }
    return () => {
      node.close();
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!open) {
      let cancelled = false;
      const slides = node.getAnimations().filter(a => a.transitionProperty === 'transform');
      Promise.allSettled(slides.map(a => a.finished)).then(() => {
        if (!cancelled) clear();
      });
      return () => { cancelled = true; };
    }
    const last = previous.current;
    const changed = last && (last.id !== id || last.view !== view);
    if (changed) {
      node.getAnimations().filter(a => a.id === 'resize').forEach(a => a.cancel());
      node.scrollTop = 0;
      node.focus({ preventScroll: true });
    }
    const height = node.offsetHeight;
    previous.current = { id, view, height };
    const isDesktopModal =
      /(modal-panel|review-sheet)/.test(className || '') &&
      window.matchMedia('(min-width: 1024px)').matches;
    if (changed && !isDesktopModal && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      node.animate([{ height: last.height + 'px' }, { height: height + 'px' }],
        { id: 'resize', duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
      for (const child of node.children) {
        child.animate([{ opacity: .35, scale: '.98' }, { opacity: 1, scale: '1' }],
          { duration: 200, easing: 'ease-out' });
      }
    }
  });

  function start(e) {
    if (!open || !e.isPrimary || e.button !== 0) return;
    if (!window.matchMedia('(max-width: 1023px)').matches) return;
    if (e.target.closest('button, a, input, select, textarea, details, [role="slider"], .recharts-wrapper')) return;
    const node = ref.current;
    const fromHeader = Boolean(e.target.closest('.drawer-header'));
    if (!fromHeader && node.scrollTop > 0) return;
    const offset = node.getBoundingClientRect().bottom - window.innerHeight;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, offset, active: fromHeader };
    if (fromHeader) {
      node.style.setProperty('--pull', Math.max(0, offset) + 'px');
      node.dataset.dragging = '';
      node.setPointerCapture(e.pointerId);
    }
  }

  function move(e) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dy = e.clientY - d.y;
    const dx = e.clientX - d.x;
    if (!d.active) {
      if (dy < -8 || Math.abs(dx) > 14) { drag.current = null; return; }
      if (dy <= 10 || dy <= Math.abs(dx) * 1.5) return;
      d.active = true;
      d.y = e.clientY;
      ref.current.dataset.dragging = '';
      ref.current.setPointerCapture(e.pointerId);
    }
    ref.current.style.setProperty('--pull', Math.max(0, d.offset + e.clientY - d.y) + 'px');
  }

  function end(e) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const distance = e.clientY - d.y;
    drag.current = null;
    if (!d.active) return;
    const node = ref.current;
    delete node.dataset.dragging;
    node.style.removeProperty('--pull');
    if (e.type === 'pointerup' && distance > Math.min(100, node.offsetHeight * .3)) onClose();
  }

  return (
    <dialog {...props} ref={ref} className={'drawer ' + className} inert={!open}
      onCancel={e => {
        onCancel?.(e);
        if (!e.defaultPrevented) { e.preventDefault(); onClose(); }
      }}
      onClick={e => {
        if (!open || e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose();
      }}
      onPointerDownCapture={start}
      onPointerMove={move}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
      <React.Fragment key={id}>{children}</React.Fragment>
    </dialog>
  );
}
