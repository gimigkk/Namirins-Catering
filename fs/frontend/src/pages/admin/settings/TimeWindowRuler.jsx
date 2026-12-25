import React from 'react';
import { formatDurationLabel, parseMinutes } from './scheduleUtils.js';

export function TimeWindowRuler({ start, end }) {
  const startMin = parseMinutes(start);
  const endMin = parseMinutes(end);
  const isOvernight = startMin > endMin;
  const isEmpty = startMin === endMin;

  const bands = isEmpty
    ? []
    : isOvernight
      ? [
          { left: 0, width: (endMin / 1440) * 100 },
          { left: (startMin / 1440) * 100, width: ((1440 - startMin) / 1440) * 100 },
        ]
      : [{ left: (startMin / 1440) * 100, width: ((endMin - startMin) / 1440) * 100 }];

  const handlePositions = isEmpty ? [] : [(startMin / 1440) * 100, (endMin / 1440) * 100];

  return (
    <div className="rounded-[12px] border border-[#e5e5e5] bg-[#f5f5f5] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-[#241715]">Pratinjau rentang aktif</span>
        <span
          className={`inline-flex items-center rounded-full px-3 py-1 text-[11px] font-semibold tracking-[0.01em] tabular-nums whitespace-nowrap ${
            isEmpty ? 'bg-[#fae9e7] text-[#9e1c14]' : 'bg-[#361413] text-white'
          }`}
        >
          {formatDurationLabel(start, end)}
        </span>
      </div>

      <div className="relative h-10 flex items-center" aria-hidden="true">
        {bands.map((b, i) => (
          <span
            key={i}
            style={{ left: `${b.left}%`, width: `${b.width}%` }}
            className={`absolute inset-y-1 ${
              isOvernight
                ? 'bg-gradient-to-b from-[#9c2d35]/20 via-[#821422]/14 to-[#9c2d35]/20'
                : 'bg-gradient-to-b from-[#d9693b]/24 via-[#c8542a]/16 to-[#d9693b]/24'
            }`}
          />
        ))}
        <div className="relative z-10 w-full flex items-center justify-between px-px">
          {Array.from({ length: 49 }, (_, i) => {
            const major = i % 12 === 0;
            const hour = i % 2 === 0;
            return (
              <span
                key={i}
                className={`w-px shrink-0 ${
                  major ? 'h-7 bg-[#6d594e]/55' : hour ? 'h-[18px] bg-[#8c786d]/40' : 'h-2.5 bg-[#b5a396]/50'
                }`}
              />
            );
          })}
        </div>
        {handlePositions.map((pct, i) => (
          <span
            key={i}
            style={{ left: `calc(${pct}% - 1.25px)` }}
            className={`absolute inset-y-0 z-20 w-[2.5px] rounded-full shadow-[0_0_0_1px_rgba(245,245,245,0.85)] ${
              isOvernight ? 'bg-[#7b1d22]' : 'bg-[#c8542a]'
            }`}
          />
        ))}
      </div>

      <div className="flex items-center justify-between text-[11px] font-medium text-[#7c6a60] tabular-nums">
        <span>00.00</span>
        <span>06.00</span>
        <span>12.00</span>
        <span>18.00</span>
        <span>24.00 WIB</span>
      </div>
    </div>
  );
}
