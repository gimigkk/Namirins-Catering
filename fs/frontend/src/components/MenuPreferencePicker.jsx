import React from 'react';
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

export function MenuShowcaseStrip({ options, todayMenu }) {
  const list = normalizeMenuOptions(options);
  const hasToday = Boolean(todayMenu?.morning || todayMenu?.afternoon);
  return (
    <section className="surface-card p-5 space-y-4" aria-label="Jadwal dan contoh menu harian dapur">
      <div>
        <h3 className="text-lg font-extrabold text-[#351513]">Menu Harian Sesuai Jadwal Dapur</h3>
        <p className="text-xs text-[#6a483c] mt-0.5 leading-relaxed">
          Menu mengikuti jadwal rotasi dapur Senin–Sabtu (bukan pilih menu sendiri). Catatan pantangan & alergi tetap disesuaikan oleh tim dapur.
        </p>
      </div>

      {hasToday && (
        <div className="border-y border-[#ebd4b9] py-2.5 flex flex-wrap gap-x-6 gap-y-1 text-xs text-[#351513]">
          <span className="font-bold text-[#741422]">Jadwal menu hari ini:</span>
          {todayMenu.morning && <span><strong>Pagi:</strong> {todayMenu.morning}</span>}
          {todayMenu.afternoon && <span><strong>Sore:</strong> {todayMenu.afternoon}</span>}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-3 gap-3.5 sm:gap-4">
        {list.map((item) => (
          <article
            key={item.id}
            className="overflow-hidden rounded-xl border border-[#e7d9ca] bg-[#fffdf8] flex flex-col"
          >
            <div className="aspect-[4/3] w-full overflow-hidden bg-[#f6eadb]">
              <img
                loading="lazy"
                className="w-full h-full object-cover"
                {...photo(item.slotId, '(max-width: 767px) 46vw, 320px')}
                alt={item.title}
              />
            </div>
            <div className="p-3 flex-1">
              <p className="text-[11px] font-semibold text-[#741422]">{item.category}</p>
              <p className="text-xs sm:text-[13px] font-extrabold text-[#351513] leading-snug mt-0.5">
                {item.title}
              </p>
              <p className="text-[11px] text-[#6a483c] leading-snug mt-1">
                {item.meta}
              </p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function MenuScheduleNotice({ options, todayMenu }) {
  const list = normalizeMenuOptions(options);
  const hasToday = Boolean(todayMenu?.morning || todayMenu?.afternoon);
  return (
    <div className="space-y-3 border-t border-[#ebd4b9] pt-4">
      <div>
        <p className="text-xs font-bold text-[#56332a]">Menu makanan</p>
        <p className="text-[11px] text-[#6a483c] mt-0.5 leading-relaxed">
          Menu mengikuti jadwal harian dapur (Senin–Sabtu, tidak dipilih sendiri). Bila ada pantangan atau alergi, isi catatan di bawah agar disesuaikan tim dapur.
        </p>
      </div>

      {hasToday && (
        <div className="rounded-xl bg-[#faf5f2] border border-[#e8dfd9] px-3 py-2 text-xs text-[#351513] space-y-0.5">
          <p className="font-bold text-[#741422]">Menu hari ini</p>
          {todayMenu.morning && <p><strong>Pagi:</strong> {todayMenu.morning}</p>}
          {todayMenu.afternoon && <p><strong>Sore:</strong> {todayMenu.afternoon}</p>}
        </div>
      )}

      <details className="group">
        <summary className="text-xs font-bold text-[#741422] underline underline-offset-4 cursor-pointer list-none">
          Lihat contoh menu harian dapur ({list.length})
        </summary>
        <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {list.map((item) => (
            <div
              key={item.id}
              className="overflow-hidden rounded-xl border border-[#e7d9ca] bg-[#fffdf8]"
            >
              <div className="aspect-[4/3] w-full overflow-hidden bg-[#f6eadb]">
                <img
                  loading="lazy"
                  className="w-full h-full object-cover"
                  {...photo(item.slotId, '(max-width: 639px) 44vw, 220px')}
                  alt={item.title}
                />
              </div>
              <div className="p-2">
                <p className="text-[10px] font-semibold text-[#741422]">{item.category}</p>
                <p className="text-[11px] font-extrabold text-[#351513] leading-snug mt-0.5">
                  {item.title}
                </p>
              </div>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
