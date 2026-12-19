import React, { useMemo, useState } from 'react';
import toolboxIllustration from '../../assets/illustrations/ops-toolbox.png';
import { Modal } from '../../components/Modal.jsx';
import { IconArrowLeft, IconPlus } from '../../components/Icons.jsx';

const DAYS = [
  { key: 'MON', label: 'Sen' },
  { key: 'TUE', label: 'Sel' },
  { key: 'WED', label: 'Rab' },
  { key: 'THU', label: 'Kam' },
  { key: 'FRI', label: 'Jum' },
  { key: 'SAT', label: 'Sab' },
  { key: 'SUN', label: 'Min' },
];

const HOURS_AXIS = ['00:00', '04:00', '08:00', '12:00', '16:00', '20:00', '24:00'];

function parseMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function formatHour(minutes) {
  const clamped = Math.max(0, Math.min(1440, minutes));
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function formatDaysIndonesian(dayKeys) {
  if (dayKeys.length === 7) return 'Setiap hari';
  const weekdays = ['MON', 'TUE', 'WED', 'THU', 'FRI'];
  if (weekdays.every((d) => dayKeys.includes(d)) && dayKeys.length === 5) {
    return 'Senin - Jumat';
  }
  const map = {
    MON: 'Senin',
    TUE: 'Selasa',
    WED: 'Rabu',
    THU: 'Kamis',
    FRI: 'Jumat',
    SAT: 'Sabtu',
    SUN: 'Minggu',
  };
  return dayKeys.map((k) => map[k] || k).join(', ');
}

// Compute merged active [startMin, endMin] segments for each day from enabled rules
function buildWeeklySegments(rules) {
  const byDay = Object.fromEntries(DAYS.map((d) => [d.key, []]));

  rules
    .filter((r) => r.enabled)
    .forEach((rule) => {
      const start = parseMinutes(rule.start);
      const end = parseMinutes(rule.end);
      rule.days.forEach((dayKey) => {
        if (!byDay[dayKey]) return;
        if (start < end) {
          byDay[dayKey].push([start, end]);
        } else if (start > end) {
          // Overnight wrap (e.g. 21:00 -> 08:00): [0, end] and [start, 1440]
          byDay[dayKey].push([0, end]);
          byDay[dayKey].push([start, 1440]);
        }
      });
    });

  DAYS.forEach(({ key }) => {
    const sorted = byDay[key].sort((a, b) => a[0] - b[0]);
    const merged = [];
    sorted.forEach(([s, e]) => {
      if (!merged.length || s > merged[merged.length - 1][1]) {
        merged.push([s, e]);
      } else {
        merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e);
      }
    });
    byDay[key] = merged;
  });

  return byDay;
}

// Crisp deterministic SVG QR matrix for preview mode (replaced by real WAHA base64 PNG when live)
function PreviewQrSvg() {
  const size = 21;
  const cells = [];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const inTL = r < 7 && c < 7;
      const inTR = r < 7 && c >= size - 7;
      const inBL = r >= size - 7 && c < 7;
      let fill = false;
      if (inTL || inTR || inBL) {
        const lr = inBL ? r - (size - 7) : r;
        const lc = inTR ? c - (size - 7) : c;
        fill =
          lr === 0 ||
          lr === 6 ||
          lc === 0 ||
          lc === 6 ||
          (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4);
      } else {
        fill = ((r * 17 + c * 31 + r * c * 7) % 11) < 5;
      }
      if (fill) cells.push(<rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#111827" />);
    }
  }
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={208}
      height={208}
      className="w-[208px] h-[208px] mx-auto block"
      role="img"
      aria-label="Kode QR tautan WhatsApp WAHA"
    >
      <rect width={size} height={size} fill="#ffffff" />
      {cells}
    </svg>
  );
}

export function AgenticSettingsPage({
  config,
  waQrData,
  isPreviewMode,
  onBack,
  onUpdateConfig,
  onRequestPairCode,
  onRefreshWaStatus,
}) {
  const [addRuleOpen, setAddRuleOpen] = useState(false);
  const [waTab, setWaTab] = useState('qr'); // 'qr' | 'pair'
  const [pairPhone, setPairPhone] = useState('');
  const [pairCode, setPairCode] = useState('');
  const [pairLoading, setPairLoading] = useState(false);
  const [pairCopied, setPairCopied] = useState(false);

  // Add schedule form state
  const [newLabel, setNewLabel] = useState('');
  const [newStart, setNewStart] = useState('12:00');
  const [newEnd, setNewEnd] = useState('15:00');
  const [newDays, setNewDays] = useState(['MON', 'TUE', 'WED', 'THU', 'FRI']);

  // Menu & SOP inline editor state
  const [menuLunch, setMenuLunch] = useState(config.today_menu?.lunch || '');
  const [menuDinner, setMenuDinner] = useState(config.today_menu?.dinner || '');
  const [sopFaq, setSopFaq] = useState(config.sop_faq || '');
  const [menuSaved, setMenuSaved] = useState(false);

  const weeklySegments = useMemo(
    () => buildWeeklySegments(config.bot_schedule || []),
    [config.bot_schedule],
  );

  // Highlight Wednesday ("Rab") in preview to match wireframe, or actual WIB weekday live
  const todayKey = isPreviewMode
    ? 'WED'
    : ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][new Date().getDay()];

  function handleModeChange(mode) {
    onUpdateConfig({ ...config, bot_mode_override: mode });
  }

  function handleToggleRule(id) {
    const next = (config.bot_schedule || []).map((rule) =>
      rule.id === id ? { ...rule, enabled: !rule.enabled } : rule,
    );
    onUpdateConfig({ ...config, bot_schedule: next });
  }

  function handleDeleteRule(id) {
    const next = (config.bot_schedule || []).filter((rule) => rule.id !== id);
    onUpdateConfig({ ...config, bot_schedule: next });
  }

  function handleAddRule(e) {
    e.preventDefault();
    if (!newLabel.trim() || newDays.length === 0) return;
    const nextRule = {
      id: `rule-${Date.now()}`,
      label: newLabel.trim(),
      days: newDays,
      start: newStart,
      end: newEnd,
      enabled: true,
    };
    onUpdateConfig({
      ...config,
      bot_schedule: [...(config.bot_schedule || []), nextRule],
    });
    setNewLabel('');
    setAddRuleOpen(false);
  }

  function toggleNewDay(dayKey) {
    setNewDays((prev) =>
      prev.includes(dayKey) ? prev.filter((d) => d !== dayKey) : [...prev, dayKey],
    );
  }

  function handleSaveMenuSop(e) {
    e.preventDefault();
    onUpdateConfig({
      ...config,
      today_menu: { lunch: menuLunch, dinner: menuDinner },
      sop_faq: sopFaq,
    });
    setMenuSaved(true);
    window.setTimeout(() => setMenuSaved(false), 2500);
  }

  async function handlePairSubmit(e) {
    e.preventDefault();
    if (!pairPhone.trim()) return;
    setPairLoading(true);
    try {
      const code = await onRequestPairCode(pairPhone);
      setPairCode(code);
    } finally {
      setPairLoading(false);
    }
  }

  async function handleCopyCode() {
    if (!pairCode) return;
    try {
      await navigator.clipboard.writeText(pairCode);
      setPairCopied(true);
      window.setTimeout(() => setPairCopied(false), 2000);
    } catch {
      setPairCopied(false);
    }
  }

  const waWorking = config.wa_status?.status === 'WORKING';

  return (
    <div className="space-y-5">
      {/* Header matching Wireframe Screen 5 */}
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Kembali ke Beranda"
            className="w-11 h-11 -ml-2.5 rounded-full hover:bg-white/80 text-[#26110B] inline-flex items-center justify-center"
          >
            <IconArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="mt-1 text-[30px] sm:text-[34px] font-extrabold text-[#24140B] leading-[1.08] tracking-[-0.025em]">
            Bot &amp; Jadwal
            <br />
            operasional.
          </h1>
        </div>
        <img
          src={toolboxIllustration}
          alt=""
          width={120}
          height={102}
          fetchPriority="high"
          className="hidden sm:block w-[122px] h-auto shrink-0 select-none pointer-events-none mt-2"
        />
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left column on desktop: Mode + Timeline + Schedule Rules */}
        <div className="lg:col-span-7 space-y-5">
          {/* Card 1: Mode Operasional Bot */}
          <section aria-labelledby="bot-mode-heading" className="surface-card p-5 space-y-3.5">
            <div>
              <h2 id="bot-mode-heading" className="text-[16px] font-extrabold text-[#26110B]">
                Mode Operasional Bot
              </h2>
              <p className="text-xs text-[#745042] mt-0.5">
                Pilih kendali eksekusi balasan otomatis &amp; manifes:
              </p>
            </div>

            <div
              className="grid grid-cols-3 gap-1.5 p-1.5 rounded-[16px] bg-[#FCF4D9]"
              role="radiogroup"
              aria-label="Mode operasional bot"
            >
              {[
                { id: 'AGENTIC', title: 'Otomatis', sub: 'Auto-reply' },
                { id: 'PASSIVE', title: 'Manual', sub: '100% Admin' },
                { id: 'AUTO', title: 'Terjadwal', sub: 'Ikut Jam' },
              ].map((opt) => {
                const active = config.bot_mode_override === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleModeChange(opt.id)}
                    className={`min-h-[54px] rounded-[12px] px-2 py-2 text-center transition-all ${
                      active
                        ? 'bg-[#FCE130] text-[#24140B] shadow-[0_2px_8px_rgba(36,20,11,0.1)]'
                        : 'text-[#705543] hover:text-[#24140B]'
                    }`}
                  >
                    <span className="block text-sm font-extrabold leading-tight">{opt.title}</span>
                    <span className={`block text-[11px] font-medium mt-0.5 ${active ? 'text-[#4A3121]' : 'text-[#705543]'}`}>
                      {opt.sub}
                    </span>
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-[#745042] leading-relaxed">
              Perhatian: Master switch mengabaikan jadwal operasional secara instan tanpa konfirmasi ulang.
            </p>
          </section>

          {/* Card 2: Jadwal Mingguan Bot (Data-driven 7-day vertical timeline) */}
          <section aria-labelledby="weekly-timeline-heading" className="surface-card p-5 space-y-4">
            <div>
              <h2 id="weekly-timeline-heading" className="text-[16px] font-extrabold text-[#26110B]">
                Jadwal mingguan bot
              </h2>
              <p className="text-xs text-[#745042] mt-0.5">
                Visualisasi jam aktif agentic 7 hari
              </p>
            </div>

            <div className="overflow-x-auto">
              <div className="min-w-[300px]">
                {/* Day labels */}
                <div className="grid grid-cols-[44px_repeat(7,minmax(0,1fr))] mb-2 text-center">
                  <div />
                  {DAYS.map((d) => {
                    const isToday = d.key === todayKey;
                    return (
                      <span
                        key={d.key}
                        className={`text-xs ${
                          isToday ? 'font-extrabold text-[#26110B]' : 'font-semibold text-[#745042]'
                        }`}
                      >
                        {d.label}
                      </span>
                    );
                  })}
                </div>

                {/* Vertical timeline body (280px tall = 24 hours) */}
                <div className="grid grid-cols-[44px_repeat(7,minmax(0,1fr))] relative h-[288px]">
                  {/* Horizontal hour grid lines + Y labels */}
                  <div className="relative h-full">
                    {HOURS_AXIS.map((label, idx) => (
                      <span
                        key={label}
                        style={{ top: `${(idx / 6) * 100}%` }}
                        className="absolute left-0 -translate-y-1/2 text-[10px] font-semibold text-[#745042] tabular-nums"
                      >
                        {label}
                      </span>
                    ))}
                  </div>

                  {DAYS.map((day) => {
                    const isToday = day.key === todayKey;
                    const segments = weeklySegments[day.key] || [];
                    return (
                      <div key={day.key} className="relative h-full flex justify-center">
                        {/* Subtle horizontal reference ticks */}
                        {HOURS_AXIS.map((h, idx) => (
                          <span
                            key={h}
                            style={{ top: `${(idx / 6) * 100}%` }}
                            className="absolute inset-x-0 border-t border-[#F7EDE0] pointer-events-none"
                            aria-hidden="true"
                          />
                        ))}

                        {/* Passive center line */}
                        <span
                          className={`w-[1.5px] h-full ${
                            isToday ? 'bg-[#24140B]/60' : 'bg-[#E5C542]'
                          }`}
                          aria-hidden="true"
                        />

                        {/* Active schedule blocks */}
                        {segments.map(([startMin, endMin]) => {
                          const topPct = (startMin / 1440) * 100;
                          const heightPct = Math.max(2, ((endMin - startMin) / 1440) * 100);
                          return (
                            <React.Fragment key={`${startMin}-${endMin}`}>
                              <span
                                style={{ top: `${topPct}%`, height: `${heightPct}%` }}
                                title={`${day.label}: ${formatHour(startMin)} - ${formatHour(endMin)} WIB`}
                                className={`absolute w-2.5 rounded-full ${
                                  isToday ? 'bg-[#24140B]' : 'bg-[#E5C542]'
                                }`}
                              />
                              {endMin < 1440 && (
                                <span
                                  style={{ top: `${topPct + heightPct}%` }}
                                  className={`absolute translate-y-1 px-1 rounded bg-white/95 text-[9px] font-bold tabular-nums ${
                                    isToday ? 'text-[#26110B]' : 'text-[#745042]'
                                  }`}
                                >
                                  {formatHour(endMin)}
                                </span>
                              )}
                              {startMin > 0 && (
                                <span
                                  style={{ top: `${topPct}%` }}
                                  className={`absolute -translate-y-3.5 px-1 rounded bg-white/95 text-[9px] font-bold tabular-nums ${
                                    isToday ? 'text-[#26110B]' : 'text-[#745042]'
                                  }`}
                                >
                                  {formatHour(startMin)}
                                </span>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Legend */}
            <div className="pt-2 border-t border-[#EFE4BE] flex flex-wrap items-center justify-center gap-4 text-[11px] font-semibold text-[#705543]">
              <span className="inline-flex items-center gap-1.5 text-[#24140B]">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#24140B]" aria-hidden="true" />
                Hari ini (Aktif)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#E5C542]" aria-hidden="true" />
                Jadwal aktif
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-[#C4A48A]" aria-hidden="true" />
                Pasif (Manual)
              </span>
            </div>
          </section>

          {/* Section: SETUP JADWAL */}
          <section aria-labelledby="setup-jadwal-heading" className="space-y-2">
            <h2
              id="setup-jadwal-heading"
              className="px-1 text-[11px] font-bold tracking-[0.06em] uppercase text-[#745042]"
            >
              SETUP JADWAL
            </h2>

            <div className="surface-card divide-y divide-[#EBD9C7]">
              {(config.bot_schedule || []).map((rule) => (
                <div
                  key={rule.id}
                  className="px-4 py-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p
                      className={`text-[16px] font-extrabold tabular-nums ${
                        rule.enabled ? 'text-[#26110B]' : 'text-[#9C7B6D]'
                      }`}
                    >
                      {rule.start} - {rule.end} WIB
                    </p>
                    <p className="text-xs text-[#745042] mt-0.5 truncate">
                      {rule.label}, {formatDaysIndonesian(rule.days)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleDeleteRule(rule.id)}
                      aria-label={`Hapus jadwal ${rule.label}`}
                      className="min-h-[44px] px-2 text-xs font-semibold text-[#745042] hover:text-[#A81508] rounded-lg"
                    >
                      Hapus
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={rule.enabled}
                      aria-label={`Aktifkan jadwal ${rule.label}`}
                      onClick={() => handleToggleRule(rule.id)}
                      className="brand-switch"
                    >
                      <span className="brand-switch-thumb" />
                    </button>
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={() => setAddRuleOpen(true)}
                className="w-full min-h-[50px] text-sm font-extrabold text-[#24140B] hover:bg-[#FFF7CC] inline-flex items-center justify-center gap-1.5 rounded-b-[22px] transition-colors"
              >
                <IconPlus className="w-4 h-4" />
                Tambah Jadwal
              </button>
            </div>
          </section>
        </div>

        {/* Right column on desktop: WAHA Connection + Menu & SOP Editor */}
        <div className="lg:col-span-5 space-y-5">
          {/* Card 3: Koneksi WhatsApp (WAHA) */}
          <section aria-labelledby="waha-heading" className="surface-card p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 id="waha-heading" className="text-[16px] font-extrabold text-[#26110B]">
                  Koneksi WhatsApp (WAHA)
                </h2>
                <p
                  className={`text-xs font-bold mt-0.5 ${
                    waWorking ? 'text-[#0F766E]' : 'text-[#C81D08]'
                  }`}
                >
                  {waWorking
                    ? `Terhubung · ${config.wa_status?.me_phone || 'Aktif'}`
                    : 'Belum terhubung, menunggu scan QR!'}
                </p>
              </div>
              <button
                type="button"
                onClick={onRefreshWaStatus}
                className="min-h-[40px] px-3 rounded-xl bg-[#F7EDE0] hover:bg-[#EBD9C7] text-xs font-bold text-[#26110B] shrink-0"
              >
                Segarkan
              </button>
            </div>

            {/* Switch between Scan QR (wireframe) and Mobile 8-char Pairing Code (Contract 4) */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F7EDE0]" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={waTab === 'qr'}
                onClick={() => setWaTab('qr')}
                className={`min-h-[40px] rounded-[10px] text-xs font-bold transition-colors ${
                  waTab === 'qr' ? 'bg-white text-[#26110B] shadow-xs' : 'text-[#745042]'
                }`}
              >
                Scan QR
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={waTab === 'pair'}
                onClick={() => setWaTab('pair')}
                className={`min-h-[40px] rounded-[10px] text-xs font-bold transition-colors ${
                  waTab === 'pair' ? 'bg-white text-[#26110B] shadow-xs' : 'text-[#745042]'
                }`}
              >
                Kode Pairing (HP)
              </button>
            </div>

            {waTab === 'qr' ? (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-white border border-[#EBD9C7] flex flex-col items-center">
                  {waQrData ? (
                    <img
                      src={`data:${waQrData.mimetype || 'image/png'};base64,${waQrData.data}`}
                      alt="Kode QR WhatsApp WAHA"
                      width={208}
                      height={208}
                      className="w-[208px] h-[208px]"
                    />
                  ) : (
                    <PreviewQrSvg />
                  )}
                  {isPreviewMode && (
                    <p className="mt-2 text-[11px] font-semibold text-[#745042]">
                      Pratinjau QR (sambungkan server WAHA untuk QR aktif)
                    </p>
                  )}
                </div>

                <ol className="space-y-2 text-xs text-[#4A3121] list-none p-0 m-0">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-[#FCE130] text-[#24140B] font-extrabold text-[11px] inline-flex items-center justify-center shrink-0">
                      1
                    </span>
                    <span>Buka aplikasi WhatsApp di ponsel Anda</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-[#FCE130] text-[#24140B] font-extrabold text-[11px] inline-flex items-center justify-center shrink-0">
                      2
                    </span>
                    <span>Buka Pengaturan atau Menu lalu pilih Perangkat Tertaut</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-[#FCE130] text-[#24140B] font-extrabold text-[11px] inline-flex items-center justify-center shrink-0">
                      3
                    </span>
                    <span>Ketuk Tautkan Perangkat dan arahkan kamera ke kode QR</span>
                  </li>
                </ol>
              </div>
            ) : (
              <form onSubmit={handlePairSubmit} className="space-y-3">
                <p className="text-xs text-[#745042]">
                  Tautkan langsung dari 1 ponsel tanpa kamera dengan kode 8 karakter.
                </p>
                <div>
                  <label htmlFor="wa-pair-phone" className="block text-xs font-bold text-[#4D2C20] mb-1">
                    Nomor WhatsApp Dapur (628...)
                  </label>
                  <input
                    id="wa-pair-phone"
                    type="tel"
                    required
                    placeholder="0812xxxxxxxx"
                    value={pairPhone}
                    onChange={(e) => setPairPhone(e.target.value)}
                    className="w-full min-h-[46px] px-3.5 rounded-xl border border-[#D8BDA4] text-sm"
                  />
                </div>
                <button type="submit" disabled={pairLoading} className="w-full btn-primary-brand">
                  {pairLoading ? 'Meminta Kode...' : 'Minta Kode Pairing 8 Karakter'}
                </button>

                {pairCode && (
                  <div className="p-4 rounded-2xl bg-[#FDF8F0] border border-[#D8BDA4] text-center space-y-2">
                    <p className="text-xs font-semibold text-[#745042]">
                      Masukkan kode ini di WhatsApp (Perangkat Tertaut &gt; Tautkan dengan nomor)
                    </p>
                    <p className="text-2xl font-extrabold tracking-[0.14em] text-[#26110B] tabular-nums">
                      {pairCode}
                    </p>
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="btn-ghost text-xs"
                    >
                      {pairCopied ? 'Kode Tersalin' : 'Salin Kode Pairing'}
                    </button>
                  </div>
                )}
              </form>
            )}
          </section>

          {/* Card 4: Today's Menu & SOP/FAQ Editor (Contract 4: PUT /admin/config) */}
          <form onSubmit={handleSaveMenuSop} className="surface-card p-5 space-y-3.5">
            <div>
              <h2 className="text-[16px] font-extrabold text-[#26110B]">Menu Hari Ini &amp; SOP Bot</h2>
              <p className="text-xs text-[#745042] mt-0.5">
                Digunakan langsung sebagai rujukan balasan Agentic Reply Bot.
              </p>
            </div>

            <div>
              <label htmlFor="menu-lunch" className="block text-xs font-bold text-[#4D2C20] mb-1">
                Menu Makan Siang
              </label>
              <input
                id="menu-lunch"
                type="text"
                value={menuLunch}
                onChange={(e) => setMenuLunch(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#D8BDA4] text-sm"
              />
            </div>

            <div>
              <label htmlFor="menu-dinner" className="block text-xs font-bold text-[#4D2C20] mb-1">
                Menu Makan Malam
              </label>
              <input
                id="menu-dinner"
                type="text"
                value={menuDinner}
                onChange={(e) => setMenuDinner(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#D8BDA4] text-sm"
              />
            </div>

            <div>
              <label htmlFor="sop-faq" className="block text-xs font-bold text-[#4D2C20] mb-1">
                Ringkasan SOP &amp; Harga Paket
              </label>
              <textarea
                id="sop-faq"
                rows={3}
                value={sopFaq}
                onChange={(e) => setSopFaq(e.target.value)}
                className="w-full p-3 rounded-xl border border-[#D8BDA4] text-sm leading-relaxed"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <button type="submit" className="btn-primary-brand text-sm">
                Simpan Menu &amp; SOP
              </button>
              {menuSaved && (
                <span className="text-xs font-bold text-[#0F766E]" role="status">
                  Tersimpan
                </span>
              )}
            </div>
          </form>
        </div>
      </div>

      {/* Add Schedule Rule Modal */}
      <Modal
        open={addRuleOpen}
        onClose={() => setAddRuleOpen(false)}
        title="Tambah Jadwal Bot"
        subtitle="Tentukan jam aktif Agentic Reply Bot dalam zona waktu WIB."
      >
        <form onSubmit={handleAddRule} className="space-y-4">
          <div>
            <label htmlFor="rule-label" className="block text-xs font-bold text-[#4D2C20] mb-1">
              Nama Jadwal
            </label>
            <input
              id="rule-label"
              type="text"
              required
              placeholder="Contoh: Shift Sore Dapur"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#D8BDA4] text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="rule-start" className="block text-xs font-bold text-[#4D2C20] mb-1">
                Mulai (WIB)
              </label>
              <input
                id="rule-start"
                type="time"
                required
                value={newStart}
                onChange={(e) => setNewStart(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#D8BDA4] text-sm"
              />
            </div>
            <div>
              <label htmlFor="rule-end" className="block text-xs font-bold text-[#4D2C20] mb-1">
                Selesai (WIB)
              </label>
              <input
                id="rule-end"
                type="time"
                required
                value={newEnd}
                onChange={(e) => setNewEnd(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#D8BDA4] text-sm"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-bold text-[#4D2C20] mb-2">Hari Berlaku</span>
            <div className="flex flex-wrap gap-2">
              {DAYS.map((d) => {
                const active = newDays.includes(d.key);
                return (
                  <button
                    key={d.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleNewDay(d.key)}
                    className={`min-h-[40px] min-w-[46px] px-3 rounded-xl text-xs font-bold border transition-colors ${
                      active
                        ? 'bg-[#2B0602] text-[#FCE130] border-[#2B0602]'
                        : 'bg-white text-[#4D2C20] border-[#D8BDA4]'
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddRuleOpen(false)} className="btn-ghost">
              Batal
            </button>
            <button type="submit" disabled={newDays.length === 0} className="btn-primary-brand">
              Simpan Jadwal
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
