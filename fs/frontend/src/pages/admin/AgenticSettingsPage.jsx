import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import './AgenticSettingsPage.css';
import { normalizePhone } from '../../lib/api.js';
import { AdminHeader } from './AdminHeader.jsx';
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

function TimeWindowRuler({ start, end }) {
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

// 2-layer frosted tray matching Daftar Masak; collapsible on mobile (< 1024px)
function SettingsTray({ id, title, meta, metaTone, alertTone, open, onToggle, collapsible = false, children }) {
  return (
    <section aria-labelledby={id} className="settings-tray" data-alert={alertTone}>
      {collapsible ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="settings-tray-head-btn"
        >
          <h2 id={id} className="settings-tray-title">
            {title}
          </h2>
          <span className="flex items-center gap-2 min-w-0">
            {meta && (
              <span className="settings-tray-meta" data-tone={metaTone}>
                {meta}
              </span>
            )}
            <ChevronDown
              className="settings-tray-chevron"
              data-open={open ? 'true' : 'false'}
              aria-hidden="true"
            />
          </span>
        </button>
      ) : (
        <div className="settings-tray-head">
          <h2 id={id} className="settings-tray-title">
            {title}
          </h2>
          {meta && (
            <span className="settings-tray-meta" data-tone={metaTone}>
              {meta}
            </span>
          )}
        </div>
      )}

      <div
        className={`settings-tray-card ${collapsible && !open ? 'hidden' : 'block'}`}
        data-collapsible={collapsible ? 'true' : 'false'}
      >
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
  const valid = !raw || (
    raw.length <= 32
    && /^\+?[0-9][0-9 -]*$/.test(raw)
    && !raw.startsWith('+0')
    && /^628\d{7,12}$/.test(phone)
  );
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
    <SettingsTray
      id="payment-heading"
      title="Notifikasi Bayar"
      collapsible
      open={open}
      onToggle={onToggle}
      meta={saved ? 'Terpasang' : 'Bawaan'}
      metaTone={saved ? 'ok' : undefined}
    >
      <form className="settings-tray-card-body" onSubmit={submit}>
        <div>
          <label htmlFor="payment-phone" className="settings-field-label">
            WhatsApp penerima bukti bayar
          </label>
          <div className="settings-inline-form">
            <input
              id="payment-phone"
              type="tel"
              autoComplete="off"
              value={value}
              placeholder="0812 3456 7890"
              aria-invalid={!valid}
              aria-describedby="payment-hint"
              disabled={saving || unavailable}
              onChange={(e) => {
                setDraft(e.target.value);
                setError('');
              }}
              className="settings-input"
            />
            <button
              type="submit"
              className="btn-primary-blue settings-save-compact text-xs"
              disabled={saving || unavailable || !valid || phone === saved}
            >
              {saving ? 'Menyimpan…' : !raw && saved ? 'Reset' : 'Simpan'}
            </button>
          </div>
          <p id="payment-hint" className="mt-2 text-xs text-[#735f54] leading-relaxed">
            {unavailable
              ? 'Pengaturan belum dimuat. Muat ulang halaman.'
              : !valid
                ? 'Gunakan nomor Indonesia awalan 08, 628, atau +628.'
                : phone && phone === normalizePhone(botPhone)
                  ? 'Nomor ini sama dengan bot. Pesan akan masuk ke chat sendiri.'
                  : 'Kosongkan untuk memakai nomor bisnis bawaan. Bukti dikirim sebagai tautan privat admin.'}
          </p>
        </div>
        {error && (
          <p role="alert" className="text-xs font-bold text-[#b42318]">
            {error}
          </p>
        )}
      </form>
    </SettingsTray>
  );
}

const BOT_MODES = [
  { id: 'AGENTIC', title: 'Selalu', description: 'Bot membalas sepanjang hari tanpa menunggu jadwal.' },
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

const WA_STATUS_TEXT = {
  SCAN_QR_CODE: 'Belum terhubung, menunggu scan QR',
  STARTING: 'Sedang menghubungkan',
  STOPPED: 'Belum terhubung, sesi WhatsApp berhenti',
  FAILED: 'Koneksi gagal, tautkan ulang perangkat',
};

const HOURS_AXIS = [0, 4, 8, 12, 16, 20, 24];

function formatDaysIndonesian(dayKeys) {
  if (dayKeys.length === 7) return 'Setiap hari';
  const weekdays = ['MON', 'TUE', 'WED', 'THU', 'FRI'];
  if (weekdays.every((d) => dayKeys.includes(d)) && dayKeys.length === 5) {
    return 'Sen–Jum';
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
  { bar: '#7b1e2b', label: 'Marun' },
  { bar: '#c46237', label: 'Terakota' },
  { bar: '#b88224', label: 'Oker' },
  { bar: '#2f6849', label: 'Sage' },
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
        byDay[dayKey].push({ start, end, rule, tone, clip: null });
      } else if (start > end) {
        byDay[dayKey].push({ start: 0, end, rule, tone, clip: 'left' });
        byDay[dayKey].push({ start, end: 1440, rule, tone, clip: 'right' });
      }
    });
  });

  DAYS.forEach(({ key }) => {
    byDay[key].sort((a, b) => a.start - b.start);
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
          lr === 0
          || lr === 6
          || lc === 0
          || lc === 6
          || (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4);
      } else {
        fill = ((r * 17 + c * 31 + r * c * 7) % 11) < 5;
      }
      if (fill) cells.push(<rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#361413" />);
    }
  }
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={144}
      height={144}
      className="wa-qr-svg"
      role="img"
      aria-label="Kode QR tautan WhatsApp Dapur"
    >
      <rect width={size} height={size} fill="#ffffff" />
      {cells}
    </svg>
  );
}

export function AgenticSettingsPage({
  config,
  waQrData,
  waUnavailable,
  isPreviewMode,
  onUpdateConfig,
  onRequestPairCode,
  onRefreshWaStatus,
}) {
  const [addRuleOpen, setAddRuleOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [confirmAlwaysOnOpen, setConfirmAlwaysOnOpen] = useState(false);
  const [highlightedRuleId, setHighlightedRuleId] = useState(null);
  const [waMode, setWaMode] = useState('qr'); // 'qr' | 'pair'
  const [pairPhone, setPairPhone] = useState('');
  const [pairCode, setPairCode] = useState('');
  const [pairError, setPairError] = useState('');
  const [pairLoading, setPairLoading] = useState(false);
  const [pairCopied, setPairCopied] = useState(false);

  // Mobile collapsible states (all stay expanded on desktop >= 1024px)
  const [openMenu, setOpenMenu] = useState(true);
  const [openWa, setOpenWa] = useState(false);
  const [openPayment, setOpenPayment] = useState(false);

  // Add / Edit schedule form state
  const [newLabel, setNewLabel] = useState('');
  const [newStart, setNewStart] = useState('12:00');
  const [newEnd, setNewEnd] = useState('14:00');
  const [newDays, setNewDays] = useState(['MON', 'TUE', 'WED', 'THU', 'FRI']);
  const [ruleError, setRuleError] = useState('');
  const [ruleSaving, setRuleSaving] = useState(false);

  // Menu & Aturan inline editor state
  const [menuMorning, setMenuMorning] = useState(config.today_menu?.morning || '');
  const [menuAfternoon, setMenuAfternoon] = useState(config.today_menu?.afternoon || '');
  const [sopFaq, setSopFaq] = useState(config.sop_faq || '');
  const [menuDirty, setMenuDirty] = useState(false);
  const [menuSaving, setMenuSaving] = useState(false);
  const [menuSaved, setMenuSaved] = useState(false);
  const [menuError, setMenuError] = useState('');

  useEffect(() => {
    if (menuDirty) return;
    setMenuMorning(config.today_menu?.morning || '');
    setMenuAfternoon(config.today_menu?.afternoon || '');
    setSopFaq(config.sop_faq || '');
  }, [config.today_menu?.morning, config.today_menu?.afternoon, config.sop_faq, menuDirty]);

  useEffect(() => {
    if (!menuDirty || typeof window === 'undefined') return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [menuDirty]);

  const rules = config.bot_schedule || [];
  const enabledRules = useMemo(() => rules.filter((r) => r.enabled), [rules]);
  const weeklySegments = useMemo(() => buildWeeklySegments(rules), [rules]);

  const [clockNow, setClockNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setClockNow(new Date()), 60000);
    return () => window.clearInterval(id);
  }, []);

  const todayKey = nowWibDayKey(clockNow);
  const currentMinutes = nowWibMinutes(clockNow);
  const currentPct = Math.max(0, Math.min(100, (currentMinutes / 1440) * 100));
  const currentClockLabel = formatHour(currentMinutes);

  const botMode = config.bot_mode_override || 'PASSIVE';
  const schedulePaused = botMode !== 'AUTO';

  const editingRule = useMemo(
    () => rules.find((r) => r.id === editingRuleId) || null,
    [rules, editingRuleId],
  );

  function handleModeChange(mode) {
    if (mode === 'AGENTIC' && botMode !== 'AGENTIC') {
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
    const next = rules.map((rule) =>
      rule.id === id ? { ...rule, enabled: !rule.enabled } : rule,
    );
    onUpdateConfig({ bot_schedule: next }).catch(() => {});
  }

  function handleConfirmDeleteRule() {
    if (!deleteTarget) return;
    const next = rules.filter((rule) => rule.id !== deleteTarget.id);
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
    if (ruleSaving || !newLabel.trim() || newDays.length === 0) return;
    if (newStart === newEnd) {
      setRuleError('Jam mulai dan jam selesai tidak boleh sama.');
      return;
    }
    setRuleError('');
    const nextSchedule = editingRuleId
      ? rules.map((rule) =>
          rule.id === editingRuleId
            ? { ...rule, label: newLabel.trim(), days: newDays, start: newStart, end: newEnd }
            : rule,
        )
      : [
          ...rules,
          {
            id: `rule-${Date.now()}`,
            label: newLabel.trim(),
            days: newDays,
            start: newStart,
            end: newEnd,
            enabled: true,
          },
        ];
    setRuleSaving(true);
    try {
      await onUpdateConfig({ bot_schedule: nextSchedule });
      setNewLabel('');
      setAddRuleOpen(false);
    } catch (err) {
      setRuleError(err?.message || 'Gagal menyimpan jadwal baru. Coba lagi.');
    } finally {
      setRuleSaving(false);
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
    setMenuError('');
    try {
      await onUpdateConfig({
        today_menu: { morning: menuMorning, afternoon: menuAfternoon },
        sop_faq: sopFaq,
      });
      setMenuDirty(false);
      setMenuSaved(true);
      window.setTimeout(() => setMenuSaved(false), 2500);
    } catch {
      setMenuError('Menu belum tersimpan. Periksa koneksi lalu coba lagi.');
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

  const waWorking = !waUnavailable && config.wa_status?.status === 'WORKING';
  const waText = waUnavailable ? 'Status tidak diketahui, layanan WhatsApp tidak dapat dihubungi'
    : waWorking ? `Terhubung, ${config.wa_status?.me_phone || 'Aktif'}`
      : WA_STATUS_TEXT[config.wa_status?.status] || `Belum terhubung (${config.wa_status?.status || 'status belum ada'})`;

  return (
    <div className="settings-page">
      {/* Header: single-line title left, compact Mode switch right */}
      <div className="settings-top">
        <div className="settings-top-copy">
          <AdminHeader preview={isPreviewMode}>Pengaturan</AdminHeader>
        </div>

        <div
          className="settings-mode-group"
          role="radiogroup"
          aria-label="Mode balasan WhatsApp"
        >
          {BOT_MODES.map((opt) => {
            const active = botMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                title={opt.description}
                onClick={() => handleModeChange(opt.id)}
                className="settings-mode-btn"
              >
                {opt.title}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main 2-pane split matching Daftar Masak */}
      <div className="settings-layout">
        {/* LEFT COLUMN: Unified Schedule Graph + Rule Rows, then Menu Hari Ini */}
        <div className="settings-main settings-enter">
          <SettingsTray
            id="weekly-schedule-heading"
            title="Jadwal Mingguan Bot"
            meta={
              schedulePaused
                ? `Dijeda · ${enabledRules.length} tersimpan`
                : `${enabledRules.length} aktif · WIB`
            }
            metaTone={schedulePaused ? 'warn' : 'ok'}
          >
            {/* Mode-override explanation banner closes Gulf of Evaluation */}
            {schedulePaused && (
              <p className="schedule-override-note">
                {botMode === 'PASSIVE'
                  ? 'Dijeda selama mode Manual — pilih Terjadwal untuk menjalankan.'
                  : 'Diabaikan selama mode Selalu — bot membalas 24 jam penuh.'}
              </p>
            )}

            {/* Screen-reader full weekly summary */}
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

            {/* Whole-week Horizontal 24h Bar Graph (readable on desktop AND 375px mobile) */}
            <div className="schedule-graph-wrap" data-paused={schedulePaused ? 'true' : 'false'}>
              <div className="schedule-axis-row" aria-hidden="true">
                <div />
                <div className="schedule-axis-track">
                  {HOURS_AXIS.map((hour) => {
                    const pct = (hour / 24) * 100;
                    const overlapsNow = Math.abs(pct - currentPct) < 10;
                    const edge = hour === 0 ? 'start' : hour === 24 ? 'end' : undefined;
                    return (
                      <span
                        key={hour}
                        style={{ left: `${pct}%` }}
                        data-edge={edge}
                        data-hidden={overlapsNow ? 'true' : 'false'}
                        className="schedule-axis-label"
                      >
                        {String(hour).padStart(2, '0')}
                      </span>
                    );
                  })}
                  <span
                    style={{ left: `${currentPct}%` }}
                    className="schedule-now-pill"
                  >
                    {currentClockLabel}
                  </span>
                </div>
              </div>

              <div className="schedule-rows">
                <div className="schedule-now-overlay" aria-hidden="true">
                  <div />
                  <div className="schedule-now-overlay-track">
                    <span
                      style={{ left: `${currentPct}%` }}
                      className="schedule-now-line"
                    />
                  </div>
                </div>

                {DAYS.map((day) => {
                  const isToday = day.key === todayKey;
                  const segments = weeklySegments[day.key] || [];
                  return (
                    <div
                      key={day.key}
                      className="schedule-day-row"
                      data-today={isToday ? 'true' : 'false'}
                    >
                      <span className="schedule-day-label">{day.label}</span>

                      <div className="schedule-day-track">
                        {[6, 12, 18].map((h) => (
                          <span
                            key={h}
                            style={{ left: `${(h / 24) * 100}%` }}
                            className="schedule-grid-tick"
                            aria-hidden="true"
                          />
                        ))}

                        {segments.map((seg) => {
                          const leftPct = (seg.start / 1440) * 100;
                          const widthPct = ((seg.end - seg.start) / 1440) * 100;
                          const isHighlighted = highlightedRuleId === seg.rule.id;
                          return (
                            <button
                              key={`${seg.rule.id}-${seg.start}-${seg.end}`}
                              type="button"
                              onClick={() => openEditRule(seg.rule)}
                              onMouseEnter={() => setHighlightedRuleId(seg.rule.id)}
                              onMouseLeave={() => setHighlightedRuleId(null)}
                              onFocus={() => setHighlightedRuleId(seg.rule.id)}
                              onBlur={() => setHighlightedRuleId(null)}
                              data-clip={seg.clip || undefined}
                              data-highlighted={isHighlighted ? 'true' : 'false'}
                              style={{
                                left: `${leftPct}%`,
                                width: `${widthPct}%`,
                                backgroundColor: seg.tone.bar,
                              }}
                              title={`${seg.rule.label} (${formatHour(seg.start)}–${formatHour(seg.end)} WIB) — ketuk untuk ubah`}
                              aria-label={`Ubah ${seg.rule.label} hari ${day.full} ${formatHour(seg.start)} sampai ${formatHour(seg.end)} WIB`}
                              className="schedule-bar-btn"
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="schedule-legend">
                {enabledRules.map((rule) => {
                  const idx = rules.findIndex((x) => x.id === rule.id);
                  const tone = getRuleTone(idx);
                  return (
                    <span key={rule.id} className="schedule-legend-item">
                      <span
                        className="schedule-legend-dot"
                        style={{ backgroundColor: tone.bar }}
                        aria-hidden="true"
                      />
                      {rule.label}
                    </span>
                  );
                })}
                <span className="schedule-legend-empty">Kosong = Manual</span>
              </div>
            </div>

            {/* Unified Rules List inside the SAME tray */}
            <div className="schedule-rules">
              {rules.length === 0 ? (
                <p className="px-5 py-6 text-sm text-[#735f54] text-center">
                  Belum ada jadwal otomatis. Tambahkan jadwal untuk mode Terjadwal.
                </p>
              ) : (
                rules.map((rule, idx) => {
                  const tone = getRuleTone(idx);
                  const isHighlighted = highlightedRuleId === rule.id;
                  return (
                    <div
                      key={rule.id}
                      className="schedule-rule-row"
                      data-highlighted={isHighlighted ? 'true' : 'false'}
                      onMouseEnter={() => setHighlightedRuleId(rule.id)}
                      onMouseLeave={() => setHighlightedRuleId(null)}
                    >
                      <div className="schedule-rule-info">
                        <p className="schedule-rule-time" data-disabled={rule.enabled ? 'false' : 'true'}>
                          {formatWibClock(rule.start)} – {formatWibClock(rule.end)} WIB
                        </p>
                        <p className="schedule-rule-sub">
                          <span
                            className="schedule-legend-dot"
                            style={{ backgroundColor: rule.enabled ? tone.bar : '#c8c8c8' }}
                            aria-hidden="true"
                          />
                          <span className="truncate">
                            {rule.label} · {formatDaysIndonesian(rule.days)}
                          </span>
                        </p>
                      </div>

                      <div className="schedule-rule-actions">
                        <button
                          type="button"
                          onClick={() => openEditRule(rule)}
                          aria-label={`Ubah jadwal ${rule.label}`}
                          title={`Ubah jadwal ${rule.label}`}
                          className="schedule-edit-btn"
                        >
                          <IconPencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={rule.enabled}
                          aria-label={`Aktifkan jadwal ${rule.label}`}
                          onClick={() => handleToggleRule(rule.id)}
                          className="warm-switch"
                        >
                          <span className="warm-switch-thumb" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}

              <button type="button" onClick={openAddRule} className="schedule-add-btn">
                <IconPlus className="w-4 h-4" />
                <span>Tambah jadwal</span>
              </button>
            </div>
          </SettingsTray>

          {/* Promoted daily operational form: Menu Hari Ini & Aturan Dapur */}
          <SettingsTray
            id="menu-aturan-heading"
            title="Menu Hari Ini & Aturan Dapur"
            collapsible
            open={openMenu}
            onToggle={() => setOpenMenu((v) => !v)}
            meta={menuDirty ? 'Belum disimpan' : menuSaved ? 'Tersimpan' : 'Rujukan bot'}
            metaTone={menuDirty ? 'warn' : menuSaved ? 'ok' : undefined}
          >
            <form onSubmit={handleSaveMenuSop} className="settings-tray-card-body">
              <div className="settings-menu-row">
                <div>
                  <label htmlFor="menu-morning" className="settings-field-label">
                    Menu Makan Pagi
                  </label>
                  <input
                    id="menu-morning"
                    type="text"
                    value={menuMorning}
                    placeholder="Ayam katsu, sayur bening"
                    onChange={(e) => {
                      setMenuMorning(e.target.value);
                      setMenuDirty(true);
                      setMenuError('');
                    }}
                    className="settings-input"
                  />
                </div>

                <div>
                  <label htmlFor="menu-afternoon" className="settings-field-label">
                    Menu Makan Sore
                  </label>
                  <input
                    id="menu-afternoon"
                    type="text"
                    value={menuAfternoon}
                    placeholder="Rendang telur, capcay"
                    onChange={(e) => {
                      setMenuAfternoon(e.target.value);
                      setMenuDirty(true);
                      setMenuError('');
                    }}
                    className="settings-input"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="sop-faq" className="settings-field-label">
                  Aturan Dapur &amp; Harga Paket
                </label>
                <textarea
                  id="sop-faq"
                  rows={3}
                  value={sopFaq}
                  onChange={(e) => {
                    setSopFaq(e.target.value);
                    setMenuDirty(true);
                    setMenuError('');
                  }}
                  className="settings-textarea"
                />
              </div>

              {menuError && (
                <p role="alert" className="text-xs font-bold text-[#b42318]">
                  {menuError}
                </p>
              )}

              <div className="flex items-center justify-end gap-3">
                {menuSaved && !menuDirty && (
                  <span className="text-xs font-bold text-[#2f6849]" role="status">
                    Tersimpan
                  </span>
                )}
                <button
                  type="submit"
                  disabled={menuSaving || !menuDirty}
                  className="btn-primary-blue text-sm min-h-[44px] px-5"
                >
                  {menuSaving ? 'Menyimpan…' : 'Simpan Menu'}
                </button>
              </div>
            </form>
          </SettingsTray>
        </div>

        {/* RIGHT STICKY RAIL: Connection (WhatsApp Dapur) then Alerts (Notifikasi Bayar) */}
        <aside className="settings-rail settings-enter">
          <SettingsTray
            id="waha-heading"
            title="WhatsApp Dapur"
            collapsible
            open={openWa}
            onToggle={() => setOpenWa((v) => !v)}
            meta={waWorking ? 'Terhubung' : 'Belum terhubung'}
            metaTone={waWorking ? 'ok' : 'danger'}
            alertTone={waWorking ? undefined : 'danger'}
          >
            <div className="settings-tray-card-body">
              <div className="wa-status-row">
                <p className={`text-xs font-semibold ${waWorking ? 'text-[#2f6849]' : 'text-[#821422]'}`}>
                  {waWorking
                    ? `Aktif · ${config.wa_status?.me_phone || 'Nomor terhubung'}`
                    : 'Pindai QR untuk menautkan bot.'}
                </p>
                <button
                  type="button"
                  onClick={onRefreshWaStatus}
                  className="wa-check-btn"
                >
                  Cek status
                </button>
              </div>

              {waMode === 'qr' ? (
                <div className="space-y-3">
                  <div className="wa-qr-box">
                    {waQrData ? (
                      <img
                        src={`data:${waQrData.mimetype || 'image/png'};base64,${waQrData.data}`}
                        alt="Kode QR tautan WhatsApp Dapur"
                        width={144}
                        height={144}
                        className="wa-qr-svg"
                      />
                    ) : (
                      <PreviewQrSvg />
                    )}
                    <p className="text-[11.5px] text-[#735f54] text-center leading-snug">
                      {isPreviewMode
                        ? 'Pratinjau QR — sambungkan server WA untuk QR aktif.'
                        : 'WhatsApp > Perangkat Tertaut > Tautkan Perangkat'}
                    </p>
                  </div>

                  <div className="wa-divider">atau</div>
                  <button
                    type="button"
                    onClick={() => setWaMode('pair')}
                    className="wa-switch-link"
                  >
                    Tautkan dengan kode nomor HP
                  </button>
                </div>
              ) : (
                <form onSubmit={handlePairSubmit} className="space-y-3">
                  <p className="text-xs text-[#735f54] leading-relaxed">
                    Tautkan langsung dari 1 ponsel tanpa kamera dengan kode 8 karakter.
                  </p>
                  <div>
                    <label htmlFor="wa-pair-phone" className="settings-field-label">
                      Nomor WhatsApp Dapur
                    </label>
                    <input
                      id="wa-pair-phone"
                      type="tel"
                      required
                      placeholder="0812xxxxxxxx"
                      value={pairPhone}
                      onChange={(e) => setPairPhone(e.target.value)}
                      className="settings-input"
                    />
                  </div>
                  <button type="submit" disabled={pairLoading} className="w-full btn-primary-blue text-sm min-h-[44px]">
                    {pairLoading ? 'Meminta kode…' : 'Minta Kode Tautan'}
                  </button>

                  {pairError && (
                    <p className="text-xs font-bold text-[#b42318]" role="alert">
                      {pairError}
                    </p>
                  )}

                  {pairCode && (
                    <div className="p-3.5 rounded-xl bg-[#f5f5f5] border border-[#e5e5e5] text-center space-y-2">
                      <p className="text-xs text-[#735f54]">
                        Masukkan kode di WhatsApp &gt; Perangkat Tertaut
                      </p>
                      <p className="text-xl font-extrabold tracking-[0.14em] text-[#361413] tabular-nums">
                        {pairCode}
                      </p>
                      <button
                        type="button"
                        onClick={handleCopyCode}
                        className="btn-ghost text-xs min-h-[40px]"
                      >
                        {pairCopied ? 'Kode Tersalin' : 'Salin Kode'}
                      </button>
                    </div>
                  )}

                  <div className="wa-divider">atau</div>
                  <button
                    type="button"
                    onClick={() => setWaMode('qr')}
                    className="wa-switch-link"
                  >
                    Kembali ke Scan QR
                  </button>
                </form>
              )}
            </div>
          </SettingsTray>

          <PaymentRecipient
            saved={config.payment_notification_phone ?? (isPreviewMode ? '' : undefined)}
            onSave={onUpdateConfig}
            botPhone={config.wa_status?.me_phone}
            open={openPayment}
            onToggle={() => setOpenPayment((v) => !v)}
          />
        </aside>
      </div>

      {/* Add / Edit Schedule Rule Modal */}
      <Modal
        open={addRuleOpen}
        onClose={() => setAddRuleOpen(false)}
        title={editingRuleId ? 'Ubah Jadwal Bot' : 'Tambah Jadwal Bot'}
        subtitle="Tentukan jam aktif balasan otomatis dalam zona waktu WIB."
      >
        <form onSubmit={handleSaveRule} className="space-y-4">
          <div>
            <label htmlFor="rule-label" className="settings-field-label">
              Nama Jadwal
            </label>
            <input
              id="rule-label"
              type="text"
              required
              placeholder="Contoh: Shift Sore Dapur"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              className="settings-input"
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
                  <label htmlFor={`${field.id}-h`} className="settings-field-label">
                    {field.label}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <select
                      id={`${field.id}-h`}
                      aria-label={`${field.label} jam`}
                      value={hh.padStart(2, '0')}
                      onChange={(e) => field.setValue(`${e.target.value}:${mm.padStart(2, '0')}`)}
                      className="flex-1 min-h-[44px] px-2.5 rounded-xl border border-[#d6d6d6] bg-white text-sm font-medium tabular-nums"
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
                      className="flex-1 min-h-[44px] px-2.5 rounded-xl border border-[#d6d6d6] bg-white text-sm font-medium tabular-nums"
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
            <span className="settings-field-label">Hari Berlaku</span>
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
                        ? 'border-[#361413] bg-[#361413] text-white'
                        : 'border-[#e5e5e5] bg-white text-[#563127] hover:bg-[#f5f5f5]'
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

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#eaeaea]">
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
                disabled={ruleSaving || newDays.length === 0}
                className="btn-primary-blue min-h-[44px] px-5"
              >
                {ruleSaving ? 'Menyimpan…' : 'Simpan Jadwal'}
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
