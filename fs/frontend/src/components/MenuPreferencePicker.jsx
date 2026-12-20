import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { photo } from '../lib/foodAssets';
import { MENU_SHOWCASE_ITEMS } from '../data/landingData.js';

export const DEFAULT_MENU_OPTIONS = MENU_SHOWCASE_ITEMS.map((item) => ({
  id: item.id,
  title: item.title,
  category: item.tag.split(' / ')[0],
  meta: item.meta,
  slotId: item.slotId,
}));

export function normalizeMenuOptions(options) {
  return Array.isArray(options) && options.length ? options : DEFAULT_MENU_OPTIONS;
}

export function resolveMenuTitles(selectedIds, options) {
  if (!Array.isArray(selectedIds) || !selectedIds.length) return [];
  const list = normalizeMenuOptions(options);
  const byId = new Map(list.map((item) => [item.id, item.title]));
  return selectedIds.map((id) => byId.get(id)).filter(Boolean);
}

export function MenuShowcaseStrip({ options, todayMenu }) {
  const list = normalizeMenuOptions(options);
  const hasToday = Boolean(todayMenu?.morning || todayMenu?.afternoon);
  return (
    <section className="surface-card p-5 space-y-4" aria-label="Contoh menu dan opsi lauk">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-lg font-extrabold text-[#351513]">Contoh Menu & Opsi Lauk</h3>
          <p className="text-xs text-[#6a483c] mt-0.5">
            Menu bergantian Senin–Sabtu. Kamu bisa pilih preferensi menu saat Checkout.
          </p>
        </div>
      </div>

      {hasToday && (
        <div className="border-y border-[#ebd4b9] py-2.5 flex flex-wrap gap-x-6 gap-y-1 text-xs text-[#351513]">
          <span className="font-bold text-[#741422]">Menu hari ini:</span>
          {todayMenu.morning && <span><strong>Pagi:</strong> {todayMenu.morning}</span>}
          {todayMenu.afternoon && <span><strong>Sore:</strong> {todayMenu.afternoon}</span>}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {list.map((item) => (
          <div key={item.id} className="flex items-center gap-3 py-1">
            <img
              loading="lazy"
              className="w-14 h-14 rounded-xl object-contain shrink-0 bg-[#490c14] p-1"
              {...photo(item.slotId, '96px')}
              alt=""
            />
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#741422]">{item.category}</p>
              <p className="text-xs font-extrabold text-[#351513] leading-snug">{item.title}</p>
              <p className="text-[11px] text-[#6a483c] leading-snug mt-0.5">{item.meta}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function MenuPreferencePicker({
  options,
  todayMenu,
  selectedIds = [],
  onChange,
  disabled = false,
}) {
  const list = normalizeMenuOptions(options);
  const [customMode, setCustomMode] = useState(() => selectedIds.length > 0);
  const effectiveCustom = customMode || selectedIds.length > 0;
  const hasToday = Boolean(todayMenu?.morning || todayMenu?.afternoon);

  function chooseMode(nextCustom) {
    if (disabled) return;
    setCustomMode(nextCustom);
    if (!nextCustom && selectedIds.length) {
      onChange([]);
    }
  }

  function toggleMenu(id) {
    if (disabled) return;
    const exists = selectedIds.includes(id);
    const next = exists
      ? selectedIds.filter((item) => item !== id)
      : [...selectedIds, id];
    setCustomMode(next.length > 0 || effectiveCustom);
    onChange(next);
  }

  return (
    <div className="space-y-3 border-t border-[#ebd4b9] pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-xs font-bold text-[#56332a]">Preferensi opsi menu</p>
        <span className="text-[11px] text-[#73554a] tabular-nums">
          {selectedIds.length > 0 ? `${selectedIds.length} menu dipilih` : 'Pilihan dapur (bergantian)'}
        </span>
      </div>

      {hasToday && (
        <p className="text-[11px] text-[#56332a] border-l-2 border-[#ebd4b9] pl-2.5 leading-relaxed">
          <strong className="text-[#351513]">Menu hari ini:</strong>{' '}
          {[
            todayMenu.morning ? `Pagi: ${todayMenu.morning}` : '',
            todayMenu.afternoon ? `Sore: ${todayMenu.afternoon}` : '',
          ].filter(Boolean).join(' · ')}
        </p>
      )}

      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Mode pilihan menu">
        <button
          type="button"
          role="radio"
          aria-checked={!effectiveCustom}
          disabled={disabled}
          onClick={() => chooseMode(false)}
          className={`min-h-[38px] px-3.5 rounded-full text-xs font-bold border transition-colors ${
            !effectiveCustom
              ? 'bg-[#741422] border-[#741422] text-[#fff8ed]'
              : 'bg-white border-[#d7b99e] text-[#56332a] hover:border-[#741422]'
          }`}
        >
          Pilihan dapur (bergantian)
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={effectiveCustom}
          disabled={disabled}
          onClick={() => chooseMode(true)}
          className={`min-h-[38px] px-3.5 rounded-full text-xs font-bold border transition-colors ${
            effectiveCustom
              ? 'bg-[#741422] border-[#741422] text-[#fff8ed]'
              : 'bg-white border-[#d7b99e] text-[#56332a] hover:border-[#741422]'
          }`}
        >
          Pilih preferensi menu
        </button>
      </div>

      {effectiveCustom && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {list.map((item) => {
            const active = selectedIds.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                onClick={() => toggleMenu(item.id)}
                className={`w-full text-left flex items-center gap-3 p-2.5 rounded-xl border transition-colors ${
                  active
                    ? 'border-[#741422] bg-[#fff5eb]'
                    : 'border-[#e7d9ca] bg-[#fffdf8] hover:border-[#c9a98d]'
                }`}
              >
                <img
                  loading="lazy"
                  className="w-12 h-12 rounded-lg object-contain shrink-0 bg-[#490c14] p-1"
                  {...photo(item.slotId, '80px')}
                  alt=""
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-[#741422]">{item.category}</p>
                  <p className="text-xs font-extrabold text-[#351513] leading-snug">{item.title}</p>
                </div>
                <span
                  aria-hidden="true"
                  className={`w-5 h-5 rounded-full shrink-0 inline-flex items-center justify-center border ${
                    active
                      ? 'bg-[#741422] border-[#741422] text-[#fff8ed]'
                      : 'border-[#d7b99e] bg-white'
                  }`}
                >
                  {active && <Check className="w-3 h-3" strokeWidth={3} />}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <p className="text-[11px] text-[#73554a] leading-relaxed">
        Preferensi menjadi acuan rotasi dapur sesuai ketersediaan bahan; alergi dan catatan pantangan tetap diprioritaskan.
      </p>
    </div>
  );
}
