import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { normalizePhone } from '../../lib/api.js';
import { AdminHeader } from './AdminHeader.jsx';
import toolboxIllustration from '../../generated/ops-toolbox-300.avif';
import { Modal } from '../../components/Modal.jsx';
import { IconPencil, IconPlus, IconTrash } from '../../components/Icons.jsx';
import { nowWibDayKey, nowWibMinutes } from '../../lib/wib.js';

function formatWibClock(hhmm) {
  return String(hhmm || '00:00').replace(':', '.');
}

function parseMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function formatHour(minutes) {
  const clamped = Math.max(0, Math.min(1440, minutes));
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}.${m}`;
}

function formatDurationLabel(start, end) {
  const s = parseMinutes(start);
  const e = parseMinutes(end);
  if (s === e) return 'Pilih jam berbeda';
  const overnight = s > e;
  const totalMin = overnight ? 1440 - s + e : e - s;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const dur = m > 0 ? `${h}j ${m}m` : `${h} jam`;
  return overnight ? `Aktif ${dur} · Lintas hari` : `Aktif ${dur}`;
}

// Sunrise-inspired continuous translucent band ruler (W2-20: uniform hairline ticks + vertical handles)
function TimeWindowRuler({ start, end }) {
  const startMin = parseMinutes(start);
  const endMin = parseMinutes(end);
  const isOvernight = startMin > endMin;
  const isEmpty = startMin === endMin;

  // Compute 1 or 2 continuous percentage ranges [left%, width%]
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
    <div className="rounded-[12px] border border-[#ece6dd] bg-[#faf7f2] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-[#241715]">Pratinjau rentang aktif</span>
        <span
          className={`inline-flex items-center rounded-full px-3 py-1 text-[11px] font-semibold tracking-[0.01em] tabular-nums whitespace-nowrap ${
            isEmpty
              ? 'bg-[#fae9e7] text-[#9e1c14]'
              : 'bg-[#241715] text-white'
          }`}
        >
          {formatDurationLabel(start, end)}
        </span>
      </div>

      {/* Relative ruler track with uniform hairline ticks + warm translucent band + crisp end-cap handles */}
      <div className="relative h-10 flex items-center" aria-hidden="true">
        {bands.map((b, i) => (
          <span
            key={i}
            style={{ left: `${b.left}%`, width: `${b.width}%` }}
            className={`absolute inset-y-1 ${
              isOvernight
                ? 'bg-gradient-to-b from-[#9c2d35]/18 via-[#821422]/12 to-[#9c2d35]/18'
                : 'bg-gradient-to-b from-[#d9693b]/22 via-[#c8542a]/14 to-[#d9693b]/22'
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
            className={`absolute inset-y-0 z-20 w-[2.5px] rounded-full shadow-[0_0_0_1px_rgba(250,247,242,0.7)] ${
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

// Collapsible on mobile (< 1024px), always expanded on desktop
function SettingsCard({ id, title, badge, open, onToggle, children }) {
  return (
    <section aria-labelledby={id} className="surface-card overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full min-h-[56px] px-5 py-4 flex items-center justify-between gap-2 text-left lg:pointer-events-none lg:pb-2"
      >
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h2 id={id} className="text-base font-bold text-[#361413]">
            {title}
          </h2>
          {badge}
        </div>
        <ChevronDown
          className={`w-5 h-5 text-[#755347] shrink-0 transition-transform lg:hidden ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>
      <div className={`${open ? 'block' : 'hidden'} lg:block px-5 pb-5 space-y-3.5`}>
        {children}
      </div>
    </section>
  );
}

function PaymentRecipient({ saved, onSave, botPhone, open, onToggle }) {
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const value = draft ?? saved ?? '';
  const raw = value.trim();
  const phone = normalizePhone(raw);
  const valid = !raw || (raw.length <= 32 && /^\+?[0-9][0-9 -]*$/.test(raw)
    && !raw.startsWith('+0') && /^628\d{7,12}$/.test(phone));
  const unavailable = typeof saved !== 'string';

  async function submit(event) {
    event.preventDefault();
    if (saving || unavailable || !valid || saved === phone) return;
    setSaving(true);
    setError('');
    try {
      await onSave({ payment_notification_phone: phone });
      setDraft(null);
    } catch (err) {
      setError(err.message || 'Nomor belum tersimpan. Coba lagi.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsCard
      id="payment-heading"
      title="Notifikasi bukti pembayaran"
      open={open}
      onToggle={onToggle}
      badge={
        saved ? (
          <span className="text-xs font-medium text-[#2f6849]">Terpasang</span>
        ) : (
          <span className="text-xs font-medium text-[#826f65]">Bawaan</span>
        )
      }
    >
      <form className="space-y-3" onSubmit={submit}>
        <p className="text-xs text-[#755347] leading-relaxed">
          Setiap bukti baru dikirim sebagai tautan privat. Penerima harus masuk sebagai admin untuk membukanya.
        </p>
        <div>
          <label htmlFor="payment-phone" className="block text-xs font-bold text-[#563127] mb-1">
            WhatsApp penerima
          </label>
          <input
            id="payment-phone"
            type="tel"
            autoComplete="off"
            value={value}
            placeholder="Contoh 0812 3456 7890"
            aria-invalid={!valid}
            aria-describedby="payment-hint"
            disabled={saving || unavailable}
            onChange={(e) => { setDraft(e.target.value); setError(''); }}
            className="w-full min-h-[46px] px-3.5 rounded-xl border border-[#e0d8cd] text-sm"
          />
          <p id="payment-hint" className="mt-2 text-xs text-[#755347]">
            {unavailable ? 'Pengaturan belum dimuat. Muat ulang halaman.'
              : !valid ? 'Gunakan nomor Indonesia dengan awalan 08, 628, atau +628.'
              : phone && phone === normalizePhone(botPhone) ? 'Nomor ini sama dengan bot. Pesan akan masuk ke chat diri sendiri.'
              : 'Kosongkan untuk memakai nomor bisnis atau nomor bot yang terhubung.'}
          </p>
        </div>
        {error && <p role="alert" className="text-xs font-bold text-[#b42318]">{error}</p>}
        <button
          type="submit"
          className="btn-primary-blue w-full min-h-[44px]"
          disabled={saving || unavailable || !valid || phone === saved}
        >
          {saving ? 'Menyimpan…' : !raw && saved ? 'Gunakan nomor bawaan' : 'Simpan penerima'}
        </button>
      </form>
    </SettingsCard>
  );
}

const BOT_MODES = [
  { id: 'AGENTIC', title: 'Selalu', description: 'Bot membalas pesan sepanjang hari tanpa menunggu jadwal.' },
  { id: 'PASSIVE', title: 'Manual', description: 'Bot hanya mencatat pesan. Admin yang membalas.' },
  { id: 'AUTO', title: 'Terjadwal', description: 'Bot membalas sesuai jadwal mingguan.' },
];

const DAYS = [
  { key: 'MON', label: 'Sen', full: 'Senin' },
  { key: 'TUE', label: 'Sel', full: 'Selasa' },
  { key: 'WED', label: 'Rab', full: 'Rabu' },
  { key: 'THU', label: 'Kam', full: 'Kamis' },
  { key: 'FRI', label: 'Jum', full: 'Jumat' },
  { key: 'SAT', label: 'Sab', full: 'Sabtu' },
  { key: 'SUN', label: 'Min', full: 'Minggu' },
];

const HOURS_AXIS = ['00.00', '04.00', '08.00', '12.00', '16.00', '20.00', '24.00'];

function formatDaysIndonesian(dayKeys) {
  if (dayKeys.length === 7) return 'Setiap hari';
  const weekdays = ['MON', 'TUE', 'WED', 'THU', 'FRI'];
  if (weekdays.every((d) => dayKeys.includes(d)) && dayKeys.length === 5) {
    return 'Senin – Jumat';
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

const RULE_TONES = [
  { bg: '#f2dfe2', hoverBg: '#ecd3d7', bar: '#731424', ink: '#4a1019' },
  { bg: '#f5e4da', hoverBg: '#efdacd', bar: '#c2623a', ink: '#5b2b18' },
  { bg: '#f4ecd9', hoverBg: '#ede1c4', bar: '#9f6b1e', ink: '#4f350d' },
  { bg: '#e6efe9', hoverBg: '#d8e6dc', bar: '#2f6849', ink: '#1e422e' },
];

function getRuleTone(index) {
  return RULE_TONES[index % RULE_TONES.length];
}

function buildWeeklySegments(rules) {
  const byDay = Object.fromEntries(DAYS.map((d) => [d.key, []]));

  rules.forEach((rule, idx) => {
    if (!rule.enabled) return;
    const tone = getRuleTone(idx);
    const start = parseMinutes(rule.start);
    const end = parseMinutes(rule.end);
    rule.days.forEach((dayKey) => {
      if (!byDay[dayKey]) return;
      if (start < end) {
        byDay[dayKey].push({ start, end, rule, tone });
      } else if (start > end) {
        byDay[dayKey].push({ start: 0, end, rule, tone });
        byDay[dayKey].push({ start, end: 1440, rule, tone });
      }
    });
  });

  DAYS.forEach(({ key }) => {
    byDay[key].sort((a, b) => a.start - b.start);
  });

  return byDay;
}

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
      if (fill) cells.push(<rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#361413" />);
    }
  }
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={208}
      height={208}
      className="w-[208px] h-[208px] mx-auto block"
      role="img"
      aria-label="Kode QR tautan WhatsApp Dapur"
    >
      <rect width={size} height={size} fill="#ffffff" />
      {cells}
    </svg>
  );
}

export function AgenticSettingsPage({
  onBack,
  config,
  waQrData,
  isPreviewMode,
  onUpdateConfig,
  onRequestPairCode,
  onRefreshWaStatus,
}) {
  const [addRuleOpen, setAddRuleOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [confirmAlwaysOnOpen, setConfirmAlwaysOnOpen] = useState(false);
  const [waTab, setWaTab] = useState('qr'); // 'qr' | 'pair'
  const [pairPhone, setPairPhone] = useState('');
  const [pairCode, setPairCode] = useState('');
  const [pairError, setPairError] = useState('');
  const [pairLoading, setPairLoading] = useState(false);
  const [pairCopied, setPairCopied] = useState(false);

  // Mobile collapsible card state (always visible on lg: desktop)
  const [openPayment, setOpenPayment] = useState(false);
  const [openWa, setOpenWa] = useState(true);
  const [openMenu, setOpenMenu] = useState(false);

  // Add / Edit schedule form state
  const [newLabel, setNewLabel] = useState('');
  const [newStart, setNewStart] = useState('12:00');
  const [newEnd, setNewEnd] = useState('14:00');
  const [newDays, setNewDays] = useState(['MON', 'TUE', 'WED', 'THU', 'FRI']);
  const [ruleError, setRuleError] = useState('');

  // Menu & Aturan inline editor state
  const [menuMorning, setMenuMorning] = useState(config.today_menu?.morning || '');
  const [menuAfternoon, setMenuAfternoon] = useState(config.today_menu?.afternoon || '');
  const [sopFaq, setSopFaq] = useState(config.sop_faq || '');
  const [menuDirty, setMenuDirty] = useState(false);
  const [menuSaving, setMenuSaving] = useState(false);
  const [menuSaved, setMenuSaved] = useState(false);

  useEffect(() => {
    if (menuDirty) return;
    setMenuMorning(config.today_menu?.morning || '');
    setMenuAfternoon(config.today_menu?.afternoon || '');
    setSopFaq(config.sop_faq || '');
  }, [config.today_menu?.morning, config.today_menu?.afternoon, config.sop_faq, menuDirty]);

  // Warn on tab close/reload if Menu & Aturan edits are unsaved
  useEffect(() => {
    if (!menuDirty || typeof window === 'undefined') return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [menuDirty]);

  const weeklySegments = useMemo(
    () => buildWeeklySegments(config.bot_schedule || []),
    [config.bot_schedule],
  );

  const todayKey = isPreviewMode ? 'SAT' : nowWibDayKey();
  const currentMinutes = isPreviewMode ? 12 * 60 + 15 : nowWibMinutes();
  const currentPct = Math.max(0, Math.min(100, (currentMinutes / 1440) * 100));
  const currentClockLabel = formatHour(currentMinutes);

  const editingRule = useMemo(
    () => (config.bot_schedule || []).find((r) => r.id === editingRuleId) || null,
    [config.bot_schedule, editingRuleId],
  );

  function handleModeChange(mode) {
    if (mode === 'AGENTIC' && config.bot_mode_override !== 'AGENTIC') {
      setConfirmAlwaysOnOpen(true);
      return;
    }
    onUpdateConfig({ bot_mode_override: mode }).catch(() => {});
  }

  function handleConfirmAlwaysOn() {
    setConfirmAlwaysOnOpen(false);
    onUpdateConfig({ bot_mode_override: 'AGENTIC' }).catch(() => {});
  }

  function handleToggleRule(id) {
    const next = (config.bot_schedule || []).map((rule) =>
      rule.id === id ? { ...rule, enabled: !rule.enabled } : rule,
    );
    onUpdateConfig({ bot_schedule: next }).catch(() => {});
  }

  function handleConfirmDeleteRule() {
    if (!deleteTarget) return;
    const next = (config.bot_schedule || []).filter((rule) => rule.id !== deleteTarget.id);
    onUpdateConfig({ bot_schedule: next }).catch(() => {});
    setDeleteTarget(null);
    setAddRuleOpen(false);
    setEditingRuleId(null);
  }

  function openAddRule() {
    setEditingRuleId(null);
    setNewLabel('');
    setNewStart('12:00');
    setNewEnd('14:00');
    setNewDays(['MON', 'TUE', 'WED', 'THU', 'FRI']);
    setRuleError('');
    setAddRuleOpen(true);
  }

  function openEditRule(rule) {
    setEditingRuleId(rule.id);
    setNewLabel(rule.label || '');
    setNewStart(rule.start || '12:00');
    setNewEnd(rule.end || '14:00');
    setNewDays(Array.isArray(rule.days) ? rule.days : []);
    setRuleError('');
    setAddRuleOpen(true);
  }

  async function handleSaveRule(e) {
    e.preventDefault();
    if (!newLabel.trim() || newDays.length === 0) return;
    if (newStart === newEnd) {
      setRuleError('Jam mulai dan jam selesai tidak boleh sama.');
      return;
    }
    setRuleError('');
    const current = config.bot_schedule || [];
    const nextSchedule = editingRuleId
      ? current.map((rule) =>
          rule.id === editingRuleId
            ? { ...rule, label: newLabel.trim(), days: newDays, start: newStart, end: newEnd }
            : rule,
        )
      : [
          ...current,
          {
            id: `rule-${Date.now()}`,
            label: newLabel.trim(),
            days: newDays,
            start: newStart,
            end: newEnd,
            enabled: true,
          },
        ];
    try {
      await onUpdateConfig({ bot_schedule: nextSchedule });
      setNewLabel('');
      setEditingRuleId(null);
      setAddRuleOpen(false);
    } catch {
      setRuleError('Gagal menyimpan jadwal baru.');
    }
  }

  function toggleNewDay(dayKey) {
    setNewDays((prev) =>
      prev.includes(dayKey) ? prev.filter((d) => d !== dayKey) : [...prev, dayKey],
    );
  }

  async function handleSaveMenuSop(e) {
    e.preventDefault();
    setMenuSaving(true);
    setMenuSaved(false);
    try {
      await onUpdateConfig({
        today_menu: { morning: menuMorning, afternoon: menuAfternoon },
        sop_faq: sopFaq,
      });
      setMenuDirty(false);
      setMenuSaved(true);
      window.setTimeout(() => setMenuSaved(false), 2500);
    } catch {
      setMenuSaved(false);
    } finally {
      setMenuSaving(false);
    }
  }

  async function handlePairSubmit(e) {
    e.preventDefault();
    if (!pairPhone.trim()) return;
    setPairLoading(true);
    setPairError('');
    try {
      const code = await onRequestPairCode(pairPhone);
      setPairCode(code);
    } catch (err) {
      setPairError(err instanceof Error ? err.message : 'Gagal meminta kode tautan WhatsApp.');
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
    <div className="space-y-4">
      <AdminHeader onBack={onBack} illustration={toolboxIllustration} preview={isPreviewMode}>
        Balasan<br />WhatsApp
      </AdminHeader>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left column on desktop: Mode + High-Contrast Weekly Grid + Safe Schedule Rules */}
        <div className="lg:col-span-7 space-y-4">
          {/* Card 1: Mode balasan */}
          <section aria-labelledby="bot-mode-heading" className="surface-card p-5 space-y-3.5">
            <h2 id="bot-mode-heading" className="text-base font-bold text-[#361413]">
              Mode balasan
            </h2>

            <div
              className="grid grid-cols-3 gap-1 p-1 rounded-[16px] bg-[#faf6f0] border border-[#e8ddd0]"
              role="radiogroup"
              aria-label="Mode operasional bot"
            >
              {BOT_MODES.map((opt) => {
                const active = config.bot_mode_override === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleModeChange(opt.id)}
                    className={`min-h-[44px] rounded-[12px] px-1 py-2 text-center transition-colors ${
                      active
                        ? 'bg-[#420e13] text-white shadow-xs'
                        : 'text-[#563127] hover:bg-white'
                    }`}
                  >
                    <span className="block text-sm font-bold leading-tight">{opt.title}</span>
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-[#755347] leading-relaxed">
              {BOT_MODES.find((mode) => mode.id === config.bot_mode_override)?.description} Perubahan langsung berlaku.
            </p>
          </section>

          {/* Card 2: Faithful W2-21 Weekly Schedule Calendar Grid (rectangular event blocks, dark today header, left-axis live time) */}
          <section aria-labelledby="weekly-timeline-heading" className="surface-card rounded-[16px] overflow-hidden">
            <div className="px-5 pt-5 pb-3">
              <h2 id="weekly-timeline-heading" className="text-[15px] font-semibold text-[#241715]">
                Jadwal mingguan bot
              </h2>
              <p className="text-[12px] text-[#7c6a60] mt-0.5">
                Jam balas otomatis dalam WIB · ketuk blok untuk mengubah
              </p>
            </div>

            {/* Accessible screen-reader summary of weekly schedule */}
            <ul className="sr-only">
              {DAYS.map((day) => {
                const segs = weeklySegments[day.key] || [];
                return (
                  <li key={day.key}>
                    {day.full}:{' '}
                    {segs.length > 0
                      ? segs.map((s) => `${s.rule.label} ${formatHour(s.start)}–${formatHour(s.end)} WIB`).join(', ')
                      : 'manual sepanjang hari'}
                  </li>
                );
              })}
            </ul>

            <div className="px-3 sm:px-5 pb-4">
              {/* Day Header Row — solid espresso bar for today matching W2-21 ("2 - Tue") */}
              <div className="grid grid-cols-[44px_repeat(7,minmax(0,1fr))] sm:grid-cols-[50px_repeat(7,minmax(0,1fr))] border-b border-[#ece6dd]">
                <div />
                {DAYS.map((d) => {
                  const isToday = d.key === todayKey;
                  return (
                    <div
                      key={d.key}
                      className={`py-1.5 text-center text-[11px] sm:text-[12px] tabular-nums ${
                        isToday
                          ? 'bg-[#241715] text-white font-semibold'
                          : 'text-[#6d594e] font-medium'
                      }`}
                    >
                      {d.label}
                    </div>
                  );
                })}
              </div>

              {/* Calendar Hourly Grid Body */}
              <div className="grid grid-cols-[44px_repeat(7,minmax(0,1fr))] sm:grid-cols-[50px_repeat(7,minmax(0,1fr))] relative h-[288px]">
                {/* Left Hour Axis — fade colliding label when live indicator pill sits on top */}
                <div className="relative h-full">
                  {HOURS_AXIS.map((label, idx) => {
                    const axisPct = (idx / 6) * 100;
                    const overlapsNow = Math.abs(axisPct - currentPct) < 8.5;
                    return (
                      <span
                        key={label}
                        style={{ top: `${axisPct}%` }}
                        className={`absolute left-0 text-[10px] sm:text-[11px] font-medium text-[#826f65] tabular-nums transition-opacity ${
                          overlapsNow ? 'opacity-0' : ''
                        } ${
                          idx === 0 ? 'translate-y-0.5' : idx === 6 ? '-translate-y-full' : '-translate-y-1/2'
                        }`}
                      >
                        {label}
                      </span>
                    );
                  })}
                </div>

                {/* Live current-time horizontal marker — exact W2-21 left-axis black pill */}
                <div
                  style={{ top: `${currentPct}%` }}
                  className="absolute left-0 right-0 z-20 pointer-events-none flex items-center -translate-y-1/2"
                  aria-hidden="true"
                >
                  <span className="rounded-full bg-[#241715] px-1.5 py-[3px] text-[10px] font-semibold leading-none text-white tabular-nums w-[40px] sm:w-[44px] text-center shrink-0">
                    {currentClockLabel}
                  </span>
                  <span className="h-[1.5px] flex-1 bg-[#241715]" />
                </div>

                {DAYS.map((day) => {
                  const isToday = day.key === todayKey;
                  const segments = weeklySegments[day.key] || [];
                  return (
                    <div
                      key={day.key}
                      className={`relative h-full border-l border-[#f0ebe3] ${
                        isToday ? 'bg-[#fcf8f3]' : ''
                      }`}
                    >
                      {/* Horizontal 4-hour cell dividers */}
                      {HOURS_AXIS.slice(1, -1).map((h, idx) => (
                        <span
                          key={h}
                          style={{ top: `${((idx + 1) / 6) * 100}%` }}
                          className="absolute inset-x-0 border-t border-[#f2ede6] pointer-events-none"
                          aria-hidden="true"
                        />
                      ))}

                      {/* Interactive color-coded event blocks — clicking edits that exact rule */}
                      {segments.map((seg) => {
                        const topPct = (seg.start / 1440) * 100;
                        const heightPct = Math.max(7.5, ((seg.end - seg.start) / 1440) * 100);
                        const canShowLabel = heightPct >= 18;
                        return (
                          <button
                            key={`${seg.rule.id}-${seg.start}-${seg.end}`}
                            type="button"
                            onClick={() => openEditRule(seg.rule)}
                            title={`Ubah ${seg.rule.label} (${formatHour(seg.start)}–${formatHour(seg.end)} WIB)`}
                            aria-label={`Ubah ${seg.rule.label} hari ${day.full} ${formatHour(seg.start)} sampai ${formatHour(seg.end)} WIB`}
                            style={{
                              top: `calc(${topPct}% + 2px)`,
                              height: `calc(${heightPct}% - 4px)`,
                              backgroundColor: seg.tone.bg,
                              color: seg.tone.ink,
                            }}
                            className="absolute inset-x-[3px] rounded-[6px] overflow-hidden text-left px-1.5 py-1 hover:brightness-[0.97] transition-[filter] focus-visible:outline-2 focus-visible:outline-[#821422] focus-visible:z-30"
                          >
                            {canShowLabel && (
                              <span className="hidden sm:block text-[10px] font-semibold leading-tight line-clamp-2">
                                {seg.rule.label}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="px-5 py-3 border-t border-[#f0ebe3] flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] font-medium text-[#6d594e]">
              {(config.bot_schedule || []).filter((r) => r.enabled).map((rule) => {
                const idx = (config.bot_schedule || []).findIndex((x) => x.id === rule.id);
                const tone = getRuleTone(idx);
                return (
                  <span key={rule.id} className="inline-flex items-center gap-1.5 text-[#241715]">
                    <span
                      className="size-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: tone.bar }}
                      aria-hidden="true"
                    />
                    {rule.label}
                  </span>
                );
              })}
              <span className="text-[#826f65]">Area kosong = Manual</span>
            </div>
          </section>

          {/* Section: ATUR JADWAL (Safe — no 1-tap Trash beside Edit! Color-synced with calendar above) */}
          <section aria-labelledby="setup-jadwal-heading" className="space-y-2.5">
            <h2 id="setup-jadwal-heading" className="panel-heading px-1">
              ATUR JADWAL
            </h2>

            <div className="surface-card divide-y divide-[#efe6da] overflow-hidden">
              {(config.bot_schedule || []).length === 0 ? (
                <p className="px-4 py-5 text-sm text-[#755347] text-center">
                  Belum ada jadwal otomatis. Tambahkan jadwal untuk mode Terjadwal.
                </p>
              ) : (
                (config.bot_schedule || []).map((rule, idx) => {
                  const tone = getRuleTone(idx);
                  return (
                    <div
                      key={rule.id}
                      className="px-4 py-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p
                          className={`text-[15px] font-extrabold tabular-nums ${
                            rule.enabled ? 'text-[#361413]' : 'text-[#755347]'
                          }`}
                        >
                          {formatWibClock(rule.start)} – {formatWibClock(rule.end)} WIB
                        </p>
                        <p className="text-xs text-[#755347] mt-0.5 truncate inline-flex items-center gap-1.5">
                          <span
                            aria-hidden="true"
                            style={{ backgroundColor: rule.enabled ? tone.bar : '#d8cfc4' }}
                            className="size-2 rounded-full shrink-0"
                          />
                          <span className="truncate">{rule.label} · {formatDaysIndonesian(rule.days)}</span>
                        </p>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditRule(rule)}
                          aria-label={`Ubah jadwal ${rule.label}`}
                          title={`Ubah jadwal ${rule.label}`}
                          className="w-10 h-10 rounded-[10px] hover:bg-[#faecdc] inline-flex items-center justify-center text-[#755347] hover:text-[#361413] transition-colors"
                        >
                          <IconPencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={rule.enabled}
                          aria-label={`Aktifkan jadwal ${rule.label}`}
                          onClick={() => handleToggleRule(rule.id)}
                          className="lime-switch"
                        >
                          <span className="lime-switch-thumb" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}

              <button
                type="button"
                onClick={openAddRule}
                className="w-full min-h-[52px] text-sm font-bold text-[#821422] hover:bg-[#faf6f0] inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <IconPlus className="w-4 h-4" />
                Tambah Jadwal
              </button>
            </div>
          </section>
        </div>

        {/* Right column on desktop: Mobile-collapsible cards (always open on lg:) */}
        <div className="lg:col-span-5 space-y-4">
          <PaymentRecipient
            saved={config.payment_notification_phone ?? (isPreviewMode ? '' : undefined)}
            onSave={onUpdateConfig}
            botPhone={config.wa_status?.me_phone}
            open={openPayment}
            onToggle={() => setOpenPayment((v) => !v)}
          />

          {/* Card 3: WhatsApp Dapur */}
          <SettingsCard
            id="waha-heading"
            title="WhatsApp Dapur"
            open={openWa}
            onToggle={() => setOpenWa((v) => !v)}
            badge={
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                  waWorking ? 'text-[#2f6849]' : 'text-[#9e1c14]'
                }`}
              >
                <span
                  className={`size-1.5 rounded-full ${waWorking ? 'bg-[#2f6849]' : 'bg-[#b42318]'}`}
                  aria-hidden="true"
                />
                {waWorking ? 'Terhubung' : 'Belum terhubung'}
              </span>
            }
          >
            <div className="flex items-center justify-between gap-2">
              <p className={`text-xs font-semibold ${waWorking ? 'text-[#2f6849]' : 'text-[#821422]'}`}>
                {waWorking
                  ? `Aktif · ${config.wa_status?.me_phone || 'Nomor terhubung'}`
                  : 'Menunggu scan QR atau kode tautan.'}
              </p>
              <button
                type="button"
                onClick={onRefreshWaStatus}
                className="min-h-[44px] px-3.5 rounded-xl border border-[#e8ddd0] bg-[#faf6f0] hover:bg-[#faecdc] text-xs font-bold text-[#361413] shrink-0 transition-colors"
              >
                Cek Status
              </button>
            </div>

            <div className="grid grid-cols-2" role="tablist" aria-label="Metode tautan WhatsApp">
              <button
                type="button"
                role="tab"
                aria-selected={waTab === 'qr'}
                onClick={() => setWaTab('qr')}
                className="px-2 min-h-[44px]"
              >
                Scan QR
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={waTab === 'pair'}
                onClick={() => setWaTab('pair')}
                className="px-2 min-h-[44px]"
              >
                Kode Tautan (HP)
              </button>
            </div>

            {waTab === 'qr' ? (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-white border border-[#e8ddd0] flex flex-col items-center">
                  {waQrData ? (
                    <img
                      src={`data:${waQrData.mimetype || 'image/png'};base64,${waQrData.data}`}
                      alt="Kode QR tautan WhatsApp Dapur"
                      width={208}
                      height={208}
                      className="w-[208px] h-[208px]"
                    />
                  ) : (
                    <PreviewQrSvg />
                  )}
                  {isPreviewMode && (
                    <p className="mt-2 text-xs font-medium text-[#755347] text-center">
                      Pratinjau QR (sambungkan server WA untuk QR aktif)
                    </p>
                  )}
                </div>

                <ol className="space-y-2 text-xs text-[#563127] list-none p-0 m-0">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-[#ffe6bf] text-[#821422] font-extrabold text-xs inline-flex items-center justify-center shrink-0">
                      1
                    </span>
                    <span>Buka aplikasi WhatsApp di ponsel Anda</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-[#ffe6bf] text-[#821422] font-extrabold text-xs inline-flex items-center justify-center shrink-0">
                      2
                    </span>
                    <span>Buka Pengaturan lalu pilih Perangkat Tertaut</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-[#ffe6bf] text-[#821422] font-extrabold text-xs inline-flex items-center justify-center shrink-0">
                      3
                    </span>
                    <span>Ketuk Tautkan Perangkat dan arahkan kamera ke kode QR</span>
                  </li>
                </ol>
              </div>
            ) : (
              <form onSubmit={handlePairSubmit} className="space-y-3">
                <p className="text-xs text-[#755347]">
                  Tautkan langsung dari 1 ponsel tanpa kamera dengan kode 8 karakter.
                </p>
                <div>
                  <label htmlFor="wa-pair-phone" className="block text-xs font-bold text-[#563127] mb-1">
                    Nomor WhatsApp Dapur (628...)
                  </label>
                  <input
                    id="wa-pair-phone"
                    type="tel"
                    required
                    placeholder="0812xxxxxxxx"
                    value={pairPhone}
                    onChange={(e) => setPairPhone(e.target.value)}
                    className="w-full min-h-[46px] px-3.5 rounded-xl border border-[#e0d8cd] text-sm"
                  />
                </div>
                <button type="submit" disabled={pairLoading} className="w-full btn-primary-blue min-h-[44px]">
                  {pairLoading ? 'Meminta Kode...' : 'Minta Kode Tautan 8 Karakter'}
                </button>

                {pairError && (
                  <p className="text-xs font-bold text-[#b42318]" role="alert">
                    {pairError}
                  </p>
                )}

                {pairCode && (
                  <div className="p-4 rounded-2xl bg-[#faf6f0] border border-[#e8ddd0] text-center space-y-2">
                    <p className="text-xs font-semibold text-[#755347]">
                      Masukkan kode ini di WhatsApp (Perangkat Tertaut &gt; Tautkan dengan nomor)
                    </p>
                    <p className="text-2xl font-extrabold tracking-[0.14em] text-[#361413] tabular-nums">
                      {pairCode}
                    </p>
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="btn-ghost text-xs min-h-[44px]"
                    >
                      {pairCopied ? 'Kode Tersalin' : 'Salin Kode Tautan'}
                    </button>
                  </div>
                )}
              </form>
            )}
          </SettingsCard>

          {/* Card 4: Menu Hari Ini & Aturan Dapur */}
          <SettingsCard
            id="menu-aturan-heading"
            title="Menu Hari Ini & Aturan Dapur"
            open={openMenu}
            onToggle={() => setOpenMenu((v) => !v)}
            badge={
              menuDirty ? (
                <span className="text-xs font-semibold text-[#8a4b08]">Belum disimpan</span>
              ) : menuSaved ? (
                <span className="text-xs font-semibold text-[#2f6849]">Tersimpan</span>
              ) : null
            }
          >
            <form onSubmit={handleSaveMenuSop} className="space-y-3.5">
              <p className="text-xs text-[#755347]">
                Dipakai sebagai rujukan balasan otomatis WhatsApp.
              </p>

              <div>
                <label htmlFor="menu-morning" className="block text-xs font-bold text-[#563127] mb-1">
                  Menu Makan Pagi
                </label>
                <input
                  id="menu-morning"
                  type="text"
                  value={menuMorning}
                  onChange={(e) => {
                    setMenuMorning(e.target.value);
                    setMenuDirty(true);
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[#e0d8cd] text-sm"
                />
              </div>

              <div>
                <label htmlFor="menu-afternoon" className="block text-xs font-bold text-[#563127] mb-1">
                  Menu Makan Sore
                </label>
                <input
                  id="menu-afternoon"
                  type="text"
                  value={menuAfternoon}
                  onChange={(e) => {
                    setMenuAfternoon(e.target.value);
                    setMenuDirty(true);
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[#e0d8cd] text-sm"
                />
              </div>

              <div>
                <label htmlFor="sop-faq" className="block text-xs font-bold text-[#563127] mb-1">
                  Aturan Dapur &amp; Harga Paket
                </label>
                <textarea
                  id="sop-faq"
                  rows={3}
                  value={sopFaq}
                  onChange={(e) => {
                    setSopFaq(e.target.value);
                    setMenuDirty(true);
                  }}
                  className="w-full p-3 rounded-xl border border-[#e0d8cd] text-sm leading-relaxed"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="submit"
                  disabled={menuSaving || !menuDirty}
                  className="btn-primary-blue text-sm min-h-[44px]"
                >
                  {menuSaving ? 'Menyimpan...' : 'Simpan Menu & Aturan'}
                </button>
                {menuSaved && !menuDirty && (
                  <span className="text-xs font-bold text-[#2f6849]" role="status">
                    Tersimpan
                  </span>
                )}
              </div>
            </form>
          </SettingsCard>
        </div>
      </div>

      {/* Add / Edit Schedule Rule Modal (with TimeWindowRuler + Fixed Title + Safe Delete) */}
      <Modal
        open={addRuleOpen}
        onClose={() => setAddRuleOpen(false)}
        title={editingRuleId ? 'Ubah Jadwal Bot' : 'Tambah Jadwal Bot'}
        subtitle="Tentukan jam aktif balasan otomatis dalam zona waktu WIB."
      >
        <form onSubmit={handleSaveRule} className="space-y-4">
          <div>
            <label htmlFor="rule-label" className="block text-xs font-bold text-[#563127] mb-1">
              Nama Jadwal
            </label>
            <input
              id="rule-label"
              type="text"
              required
              placeholder="Contoh: Shift Sore Dapur"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#e0d8cd] text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            {[
              { id: 'rule-start', label: 'Mulai (WIB)', value: newStart, setValue: setNewStart },
              { id: 'rule-end', label: 'Selesai (WIB)', value: newEnd, setValue: setNewEnd },
            ].map((field) => {
              const [hh = '00', mm = '00'] = String(field.value || '00:00').split(':');
              const minuteOpts = [...new Set(['00', '15', '30', '45', mm])].sort();
              return (
                <div key={field.id}>
                  <label htmlFor={`${field.id}-h`} className="block text-xs font-bold text-[#563127] mb-1">
                    {field.label}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <select
                      id={`${field.id}-h`}
                      aria-label={`${field.label} jam`}
                      value={hh.padStart(2, '0')}
                      onChange={(e) => field.setValue(`${e.target.value}:${mm.padStart(2, '0')}`)}
                      className="flex-1 min-h-[44px] px-2.5 rounded-xl border border-[#e2dbd1] bg-white text-sm font-medium tabular-nums"
                    >
                      {Array.from({ length: 24 }, (_, h) => {
                        const v = String(h).padStart(2, '0');
                        return <option key={v} value={v}>{v}</option>;
                      })}
                    </select>
                    <span className="text-sm font-semibold text-[#826f65]" aria-hidden="true">.</span>
                    <select
                      id={`${field.id}-m`}
                      aria-label={`${field.label} menit`}
                      value={mm.padStart(2, '0')}
                      onChange={(e) => field.setValue(`${hh.padStart(2, '0')}:${e.target.value}`)}
                      className="flex-1 min-h-[44px] px-2.5 rounded-xl border border-[#e2dbd1] bg-white text-sm font-medium tabular-nums"
                    >
                      {minuteOpts.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>

          <TimeWindowRuler start={newStart} end={newEnd} />

          <div>
            <span className="block text-xs font-bold text-[#563127] mb-2">Hari Berlaku</span>
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5" role="group" aria-label="Hari berlaku">
              {DAYS.map((d) => {
                const active = newDays.includes(d.key);
                return (
                  <button
                    key={d.key}
                    type="button"
                    aria-pressed={active}
                    aria-label={d.full}
                    onClick={() => toggleNewDay(d.key)}
                    className={`min-h-[44px] rounded-xl border text-xs font-bold transition-colors ${
                      active
                        ? 'border-[#491014] bg-[#491014] text-white'
                        : 'border-[#e8ddd0] bg-white text-[#563127] hover:bg-[#faf6f0]'
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>

          {ruleError && (
            <p className="text-xs font-bold text-[#b42318]" role="alert">
              {ruleError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#efe6da]">
            {editingRule ? (
              <button
                type="button"
                onClick={() => setDeleteTarget(editingRule)}
                className="min-h-[44px] px-3 rounded-xl border border-[#f5c2be] bg-[#fef2f2] text-xs font-bold text-[#b42318] hover:bg-[#fde2df] inline-flex items-center gap-1.5 transition-colors"
              >
                <IconTrash className="w-4 h-4" />
                Hapus Jadwal
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => setAddRuleOpen(false)}
                className="btn-ghost min-h-[44px]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={newDays.length === 0}
                className="btn-primary-blue min-h-[44px]"
              >
                Simpan Jadwal
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Safe Delete Schedule Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={`Hapus jadwal "${deleteTarget?.label || ''}"?`}
        subtitle={
          deleteTarget
            ? `${formatWibClock(deleteTarget.start)} – ${formatWibClock(deleteTarget.end)} WIB · ${formatDaysIndonesian(deleteTarget.days)}`
            : ''
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-[#563127]">
            Pada jam ini, balasan otomatis akan berhenti dan Admin perlu membalas manual.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDeleteTarget(null)} className="btn-ghost min-h-[44px]">
              Batal
            </button>
            <button
              type="button"
              onClick={handleConfirmDeleteRule}
              className="btn-primary-red text-sm min-h-[44px]"
            >
              Ya, Hapus Jadwal
            </button>
          </div>
        </div>
      </Modal>

      {/* Confirm 24/7 Selalu Mode Modal */}
      <Modal
        open={confirmAlwaysOnOpen}
        onClose={() => setConfirmAlwaysOnOpen(false)}
        title="Aktifkan Balasan Otomatis 24 Jam?"
        subtitle="Mode Selalu mengabaikan jadwal mingguan."
      >
        <div className="space-y-4">
          <p className="text-sm text-[#563127]">
            Bot akan membalas seluruh pesan pelanggan sepanjang hari tanpa menunggu jam aktif.
            Admin tetap bisa mengambil alih chat atau kembali ke mode Manual kapan saja.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmAlwaysOnOpen(false)}
              className="btn-ghost min-h-[44px]"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleConfirmAlwaysOn}
              className="btn-primary-blue text-sm min-h-[44px]"
            >
              Ya, Aktifkan Selalu
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
