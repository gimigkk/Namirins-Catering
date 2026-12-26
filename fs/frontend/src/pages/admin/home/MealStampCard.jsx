import React, { useEffect, useMemo, useRef, useState } from 'react';
import namirimsLogo from '../../../generated/namirims-marun-372.avif';
import stampBatikCrest from '../../../generated/stamp-batik-crest-720.avif';
import stampBatikCrestBlur from '../../../generated/stamp-batik-crest-blur-720.avif';
import { Avatar } from '../../../components/Avatar.jsx';
import { IconChevronRight } from '../../../components/Icons.jsx';
import { PREVIEW_TODAY_ISO, todayWibIso } from '../../../lib/wib.js';
import { buildStampPath } from './stampUtils.js';

export function MealStampCard({
  uiState,
  isPreviewMode,
  todayStats,
  totalToday,
  showBuildings,
  buildings,
  customers,
  todayUnavailable,
  onOpenManifest,
}) {
  const stampRef = useRef(null);
  const [stampSize, setStampSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = stampRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const update = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (!w || !h) return;
      setStampSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [uiState]);

  const stampPath = useMemo(
    () => buildStampPath(stampSize.w, stampSize.h),
    [stampSize.w, stampSize.h],
  );

  return (
          <div className="meal-stamp-wrap home-card">
            <section
              ref={stampRef}
              aria-label="Total porsi disetujui hari ini"
              className="hero-blue-card meal-stamp"
              style={stampPath ? { clipPath: `path("${stampPath}")` } : undefined}
            >
              {stampPath && (
                <svg
                  className="meal-stamp-stroke"
                  viewBox={`0 0 ${stampSize.w} ${stampSize.h}`}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <path
                    d={stampPath}
                    fill="none"
                    stroke="#821422"
                    strokeWidth={2.5}
                    strokeLinejoin="miter"
                    shapeRendering="geometricPrecision"
                  />
                </svg>
              )}
              <div className="meal-overview">
                <div>
                  <h2>Disetujui hari ini</h2>
                  <p className="meal-total">{todayUnavailable ? 'Gagal dimuat' : `${totalToday} porsi`}</p>
                </div>
                {!todayUnavailable && (
                  <dl className="meal-breakdown">
                    <dt>Pagi</dt><dd>{todayStats.morning}</dd>
                    <dt>Sore</dt><dd>{todayStats.afternoon}</dd>
                    <dt>Skip</dt><dd>{todayStats.skipsApproved}</dd>
                  </dl>
                )}
              </div>
              <div className="meal-stamp-body">
                <img
                  src={stampBatikCrest}
                  alt=""
                  aria-hidden="true"
                  width={720}
                  height={728}
                  decoding="async"
                  className="meal-stamp-art"
                />
                <img
                  src={stampBatikCrestBlur}
                  alt=""
                  aria-hidden="true"
                  width={720}
                  height={728}
                  decoding="async"
                  className="meal-stamp-art meal-stamp-art-blur"
                />
                {showBuildings && (
                  <div className="meal-buildings">
                    <table aria-label="Porsi terjadwal per gedung hari ini">
                      <thead>
                        <tr><th>Gedung</th><th>Pagi</th><th>Sore</th><th>Total</th></tr>
                      </thead>
                      <tbody>
                        {buildings.map(({ name, morning, afternoon }) => (
                          <tr key={name}>
                            <th scope="row">{name}</th>
                            <td>{morning || '–'}</td>
                            <td>{afternoon || '–'}</td>
                            <td>{morning + afternoon}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="meal-footer">
                  <div className="meal-headcount">
                    {customers.length > 0 && (
                      <span className="flex -space-x-2" aria-hidden="true">
                        {customers.slice(0, 3).map((customer) => (
                          <Avatar key={customer.id} name={customer.full_name} size="sm" />
                        ))}
                        {customers.length > 3 && (
                          <span className="grid size-8 place-items-center rounded-full bg-[#5b1019] text-xs font-bold text-white">
                            +{customers.length - 3}
                          </span>
                        )}
                      </span>
                    )}
                    <span className="sr-only">{customers.length} pelanggan</span>
                  </div>
                  <button type="button" onClick={() => onOpenManifest(isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso())}>
                    Daftar Masak <IconChevronRight />
                  </button>
                </div>
              </div>
            </section>
          </div>
  );
}
