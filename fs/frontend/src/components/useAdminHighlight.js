import { useCallback, useRef } from 'react';

// Keep the active control readable immediately. Move only its decorative layer.
export function useAdminHighlight() {
  const previous = useRef(null);

  return useCallback((layer) => {
    if (!layer) return;
    const target = layer.parentElement;
    const source = previous.current;
    previous.current = null;
    if (source?.target?.isConnected && source.target !== target && source.rect.width &&
        target.offsetWidth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      moveHighlight(layer, source.rect, layer.getBoundingClientRect());
    }

    // React 19 detaches the ref before removal, even midway through a reversal.
    return () => {
      previous.current = { target, rect: layer.getBoundingClientRect() };
    };
  }, []);
}

function moveHighlight(layer, from, to) {
  const dx = from.left - to.left + (from.width - to.width) / 2;
  const dy = from.top - to.top + (from.height - to.height) / 2;
  const stretchX = 1 + Math.min(Math.abs(dx) / to.width, 1) * 0.25;
  const stretchY = 1 + Math.min(Math.abs(dy) / to.height, 1) * 0.25;
  layer.animate([
    { transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width}, ${from.height / to.height})`, opacity: 0.65 },
    { transform: `translate(${dx / 2}px, ${dy / 2}px) scale(${stretchX}, ${stretchY})`, opacity: 0.38, offset: 0.38 },
    { transform: 'none', opacity: 0 },
  ], { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
}
