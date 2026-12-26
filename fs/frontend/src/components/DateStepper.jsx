import React, { useMemo, useState } from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { shiftIsoDays, startOfIsoWeek } from '../lib/menuWeek.js';
import './DateStepper.css';

const DOW_LABELS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

function buildCalendarGrid(year, monthIndex) {
  const firstIso = `${year}-${String(monthIndex + 1).padStart(2, '0')}-01`;
  const gridStart = startOfIsoWeek(firstIso);
  return Array.from({ length: 42 }, (_, i) => {
    const iso = shiftIsoDays(gridStart, i);
    const [y, m, d] = iso.split('-').map(Number);
    return { iso, day: d, outside: y !== year || m - 1 !== monthIndex };
  });
}

export function DateStepper({
  mode = 'day', // 'day' | 'week'
  value,
  todayIso,
  label,
  mobileLabel,
  prevLabel,
  nextLabel,
  onPrev,
  onNext,
  onSelect,
}) {
  const [open, setOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState(() => {
    const [y, m] = (value || todayIso).split('-').map(Number);
    return { year: y, month: m - 1 };
  });

  function handleOpenChange(next) {
    if (next) {
      const [y, m] = (value || todayIso).split('-').map(Number);
      setViewMonth({ year: y, month: m - 1 });
    }
    setOpen(next);
  }

  function shiftMonth(delta) {
    setViewMonth((prev) => {
      const d = new Date(Date.UTC(prev.year, prev.month + delta, 1));
      return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
    });
  }

  const cells = useMemo(() => buildCalendarGrid(viewMonth.year, viewMonth.month), [viewMonth]);
  const selectedWeekStart = mode === 'week' ? startOfIsoWeek(value) : null;
  const selectedWeekEnd = mode === 'week' ? shiftIsoDays(selectedWeekStart, 6) : null;

  function pickDate(iso) {
    onSelect(mode === 'week' ? startOfIsoWeek(iso) : iso);
    setOpen(false);
  }

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={handleOpenChange}>
      <div className="date-stepper">
        <button
          type="button"
          className="date-stepper-nav"
          aria-label={prevLabel || (mode === 'week' ? 'Minggu sebelumnya' : 'Tanggal sebelumnya')}
          onClick={onPrev}
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
        </button>

        <PopoverPrimitive.Trigger asChild>
          <button
            type="button"
            className="date-stepper-trigger"
            data-value={value}
            aria-label={mode === 'week' ? `Pilih minggu, ${label}` : `Pilih tanggal, ${label}`}
          >
            {mobileLabel ? (
              <>
                <span className="sm:hidden">{mobileLabel}</span>
                <span className="hidden sm:inline">{label}</span>
              </>
            ) : (
              <span>{label}</span>
            )}
          </button>
        </PopoverPrimitive.Trigger>

        <button
          type="button"
          className="date-stepper-nav"
          aria-label={nextLabel || (mode === 'week' ? 'Minggu berikutnya' : 'Tanggal berikutnya')}
          onClick={onNext}
        >
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content align="start" sideOffset={8} className="date-stepper-pop">
          <div className="date-cal-head">
            <button type="button" className="date-stepper-nav" aria-label="Bulan sebelumnya" onClick={() => shiftMonth(-1)}>
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <span className="date-cal-title">
              {MONTH_NAMES[viewMonth.month]} {viewMonth.year}
            </span>
            <button type="button" className="date-stepper-nav" aria-label="Bulan berikutnya" onClick={() => shiftMonth(1)}>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div
            className="date-cal-grid"
            role="grid"
            aria-label="Kalender"
            data-month={`${viewMonth.year}-${String(viewMonth.month + 1).padStart(2, '0')}`}
          >
            {DOW_LABELS.map((dow) => (
              <span key={dow} className="date-cal-dow">{dow}</span>
            ))}
            {cells.map((cell) => {
              const isSelected = mode === 'day' && cell.iso === value;
              const isInWeek = mode === 'week' && cell.iso >= selectedWeekStart && cell.iso <= selectedWeekEnd;
              const isWeekStart = mode === 'week' && cell.iso === selectedWeekStart;
              const isWeekEnd = mode === 'week' && cell.iso === selectedWeekEnd;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  className="date-cal-day"
                  data-date={cell.iso}
                  data-outside={cell.outside ? 'true' : undefined}
                  data-today={cell.iso === todayIso ? 'true' : undefined}
                  data-selected={isSelected || undefined}
                  data-in-week={isInWeek || undefined}
                  data-week-start={isWeekStart || undefined}
                  data-week-end={isWeekEnd || undefined}
                  onClick={() => pickDate(cell.iso)}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          <div className="date-cal-foot">
            <button type="button" className="date-cal-jump" onClick={() => pickDate(todayIso)}>
              {mode === 'week' ? 'Minggu ini' : 'Hari ini'}
            </button>
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
