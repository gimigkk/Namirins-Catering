import React, { useEffect, useRef, useState } from 'react';

// Originkit Click Effects ("sniper" mode):
// - 4 cardinal reticle lines (0, 90, 180, 270 deg) shoot outward and collapse tail-to-tip.
// - 8 crisp square sparks burst radially at 30/60/120/150/210/240/300/330 deg and shrink away.
// - Pure GPU keyframes + auto-cleanup, zero external dependencies, adaptive Namirims palette.

const CARDINAL_ANGLES = [0, 90, 180, 270];
const SPARK_ANGLES = [
  Math.PI / 6,
  Math.PI / 3,
  (2 * Math.PI) / 3,
  (5 * Math.PI) / 6,
  (7 * Math.PI) / 6,
  (4 * Math.PI) / 3,
  (5 * Math.PI) / 3,
  (11 * Math.PI) / 6,
];

const COLOR_RED = '#851827';
const COLOR_YELLOW = '#FCE130';
const COLOR_INK = '#240905';

function pickClickColor(target) {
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

export function ClickEffects({
  effectSize = 90,
  strokeWidth = 2.5,
  duration = 320,
  reducedMotion = false,
}) {
  const [bursts, setBursts] = useState([]);
  const timersRef = useRef(new Set());

  useEffect(() => {
    if (reducedMotion) return undefined;

    function handleClick(e) {
      if (e.clientX === 0 && e.clientY === 0) return; // Skip synthetic keyboard 0,0 clicks
      const id = `${e.timeStamp}-${Math.random().toString(36).slice(2, 7)}`;
      const color = pickClickColor(e.target);

      setBursts((prev) => [...prev.slice(-10), { id, x: e.clientX, y: e.clientY, color }]);

      const timer = window.setTimeout(() => {
        timersRef.current.delete(timer);
        setBursts((prev) => prev.filter((item) => item.id !== id));
      }, duration + 60);
      timersRef.current.add(timer);
    }

    document.addEventListener('click', handleClick, { passive: true });
    return () => {
      document.removeEventListener('click', handleClick);
      timersRef.current.forEach((t) => window.clearTimeout(t));
      timersRef.current.clear();
    };
  }, [duration, reducedMotion]);

  if (reducedMotion || bursts.length === 0) return null;

  const lineLen = Math.round(effectSize * 0.2);
  const lineTravel = 5 + lineLen;
  const sparkDist = effectSize * 0.4;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-[65] overflow-hidden"
    >
      {bursts.map((burst) => (
        <div
          key={burst.id}
          style={{
            position: 'absolute',
            left: burst.x,
            top: burst.y,
            '--ce-dur': `${duration}ms`,
            '--ce-color': burst.color,
          }}
        >
          {/* 4 cardinal sniper reticle lines */}
          {CARDINAL_ANGLES.map((deg) => (
            <span
              key={`line-${deg}`}
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                transform: `rotate(${-deg}deg)`,
                transformOrigin: '0 0',
              }}
            >
              <span
                className="lp-ce-line"
                style={{
                  width: lineLen,
                  height: strokeWidth,
                  '--ce-travel': `${lineTravel}px`,
                }}
              />
            </span>
          ))}

          {/* 8 radial square spark particles */}
          {SPARK_ANGLES.map((rad, idx) => (
            <span
              key={`spark-${idx}`}
              className="lp-ce-spark"
              style={{
                width: Math.max(3, strokeWidth + 0.5),
                height: Math.max(3, strokeWidth + 0.5),
                '--ce-tx': `${(Math.cos(rad) * sparkDist).toFixed(2)}px`,
                '--ce-ty': `${(Math.sin(rad) * sparkDist).toFixed(2)}px`,
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
