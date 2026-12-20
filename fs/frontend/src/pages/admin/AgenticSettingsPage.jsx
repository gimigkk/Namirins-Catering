import { normalizePhone } from '../../lib/api.js';
import { AdminHeader } from './AdminHeader.jsx';
import React, { useEffect, useMemo, useState } from 'react';
import toolboxIllustration from '../../generated/ops-toolbox-300.avif';
import { Modal } from '../../components/Modal.jsx';
import { IconPencil, IconPlus, IconTrash } from '../../components/Icons.jsx';
import { nowWibDayKey } from '../../lib/wib.js';

function PaymentRecipient({ saved, onSave, botPhone }) {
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
    <form className="surface-card p-5 space-y-3" aria-labelledby="payment-heading" onSubmit={submit}>
      <h2 id="payment-heading" className="text-lg font-extrabold text-[#351513]">Notifikasi bukti pembayaran</h2>
      <p className="text-sm text-[#73554a]">Setiap bukti baru dikirim sebagai tautan privat. Penerima harus masuk sebagai admin untuk membukanya.</p>
      <div>
        <label htmlFor="payment-phone" className="block text-sm font-bold mb-1">WhatsApp penerima</label>
        <input id="payment-phone" type="tel" autoComplete="off" value={value}
          placeholder="Contoh 0812 3456 7890" aria-invalid={!valid} aria-describedby="payment-hint"
          disabled={saving || unavailable} onChange={(e) => { setDraft(e.target.value); setError(''); }}
          className="w-full min-h-[46px] px-3.5 rounded-xl border border-[#d7b99e] text-sm" />
        <p id="payment-hint" className="mt-2 text-xs text-[#73554a]">
          {unavailable ? 'Pengaturan belum dimuat. Muat ulang halaman.'
            : !valid ? 'Gunakan nomor Indonesia dengan awalan 08, 628, atau +628.'
            : phone && phone === normalizePhone(botPhone) ? 'Nomor ini sama dengan bot. Pesan akan masuk ke chat diri sendiri.'
            : 'Kosongkan untuk memakai nomor bisnis atau nomor bot yang terhubung.'}
        </p>
      </div>
      {error && <p role="alert" className="text-sm font-bold text-[#861826]">{error}</p>}
      <button type="submit" className="btn-primary-blue w-full" disabled={saving || unavailable || !valid || phone === saved}>
        {saving ? 'Menyimpan…' : !raw && saved ? 'Gunakan nomor bawaan' : 'Simpan penerima'}
      </button>
    </form>
  );
}

const BOT_MODES = [
  { id: 'AGENTIC', title: 'Selalu', description: 'Bot membalas pesan sepanjang hari.' },
  { id: 'PASSIVE', title: 'Manual', description: 'Bot hanya mencatat pesan. Admin yang membalas.' },
  { id: 'AUTO', title: 'Terjadwal', description: 'Bot membalas sesuai jadwal mingguan.' },
];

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
      if (fill) cells.push(<rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#351513" />);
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
  const [waTab, setWaTab] = useState('qr'); // 'qr' | 'pair'
  const [pairPhone, setPairPhone] = useState('');
  const [pairCode, setPairCode] = useState('');
  const [pairError, setPairError] = useState('');
  const [pairLoading, setPairLoading] = useState(false);
  const [pairCopied, setPairCopied] = useState(false);

  // Add schedule form state
  const [newLabel, setNewLabel] = useState('');
  const [newStart, setNewStart] = useState('12:00');
  const [newEnd, setNewEnd] = useState('12:00');
  const [newDays, setNewDays] = useState(['MON', 'TUE', 'WED', 'THU', 'FRI']);
  const [ruleError, setRuleError] = useState('');

  // Menu & SOP inline editor state (synced when live config hydrates)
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

  const weeklySegments = useMemo(
    () => buildWeeklySegments(config.bot_schedule || []),
    [config.bot_schedule],
  );

  // The preview calendar starts on Saturday, 19 December 2026.
  const todayKey = isPreviewMode ? 'SAT' : nowWibDayKey();

  function handleModeChange(mode) {
    onUpdateConfig({ bot_mode_override: mode }).catch(() => {});
  }

  function handleToggleRule(id) {
    const next = (config.bot_schedule || []).map((rule) =>
      rule.id === id ? { ...rule, enabled: !rule.enabled } : rule,
    );
    onUpdateConfig({ bot_schedule: next }).catch(() => {});
  }

  function handleDeleteRule(id) {
    const next = (config.bot_schedule || []).filter((rule) => rule.id !== id);
    onUpdateConfig({ bot_schedule: next }).catch(() => {});
  }

  function openAddRule() {
    setEditingRuleId(null);
    setNewLabel('');
    setNewStart('12:00');
    setNewEnd('12:00');
    setNewDays(['MON', 'TUE', 'WED', 'THU', 'FRI']);
    setRuleError('');
    setAddRuleOpen(true);
  }

  function openEditRule(rule) {
    setEditingRuleId(rule.id);
    setNewLabel(rule.label || '');
    setNewStart(rule.start || '12:00');
    setNewEnd(rule.end || '12:00');
    setNewDays(Array.isArray(rule.days) ? rule.days : []);
    setRuleError('');
    setAddRuleOpen(true);
  }

  async function handleAddRule(e) {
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
      setPairError(err instanceof Error ? err.message : 'Gagal meminta kode pairing WhatsApp.');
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
    <div className="space-y-3">
      <AdminHeader onBack={onBack} illustration={toolboxIllustration} preview={isPreviewMode}>
        Balasan<br />WhatsApp
      </AdminHeader>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        {/* Left column on desktop: Mode + Timeline + Schedule Rules */}
        <div className="lg:col-span-7 space-y-3">
          {/* Card 1: Mode balasan */}
          <section aria-labelledby="bot-mode-heading" className="surface-card p-5 space-y-3.5">
            <div>
              <h2 id="bot-mode-heading" className="text-[16px] font-extrabold text-[#351513]">
                Mode balasan
              </h2>
            </div>

            <div
              className="grid grid-cols-3 gap-1 p-1 rounded-[16px] bg-white border border-[#ebd4b9]"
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
                    className={`min-h-11 rounded-[12px] px-1 py-2 text-center transition-all ${
                      active
                        ? 'bg-[#451013] text-white shadow-sm'
                        : 'text-[#73554a] hover:text-[#351513]'
                    }`}
                  >
                    <span className="block text-sm font-extrabold leading-tight">{opt.title}</span>
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-[#73554a] leading-relaxed">
              {BOT_MODES.find((mode) => mode.id === config.bot_mode_override)?.description} Perubahan langsung berlaku.
            </p>
          </section>

          {/* Card 2: Jadwal Mingguan Bot (Data-driven 7-day vertical timeline) */}
          <section aria-labelledby="weekly-timeline-heading" className="surface-card p-5 space-y-4">
            <div>
              <h2 id="weekly-timeline-heading" className="text-[16px] font-extrabold text-[#351513]">
                Jadwal mingguan bot
              </h2>
              <p className="text-xs text-[#73554a] mt-0.5">
                Jam balas otomatis dalam WIB
              </p>
            </div>

            <div className="overflow-x-auto">
              <div className="min-w-0 py-2">
                {/* Day labels */}
                <div className="grid grid-cols-[44px_repeat(7,minmax(0,1fr))] mb-2 text-center">
                  <div />
                  {DAYS.map((d) => {
                    const isToday = d.key === todayKey;
                    return (
                      <span
                        key={d.key}
                        className={`text-xs ${
                          isToday ? 'font-extrabold text-[#351513]' : 'font-semibold text-[#73554a]'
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
                        className="absolute left-0 -translate-y-1/2 text-[10px] font-semibold text-[#73554a] tabular-nums"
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
                            className="absolute inset-x-0 border-t border-[#f9ecdc] pointer-events-none"
                            aria-hidden="true"
                          />
                        ))}

                        {/* Passive center line */}
                        <span
                          className={`w-[1.5px] h-full ${
                            isToday ? 'bg-[#491014]/60' : 'bg-[#CBD5E1]'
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
                                  isToday ? 'bg-[#491014]' : 'bg-[#CBD5E1]'
                                }`}
                              />
                              {isToday && endMin < 1440 && (
                                <span
                                  style={{ top: `${topPct + heightPct}%` }}
                                  className="absolute translate-y-1 px-1 rounded bg-white/95 text-[9px] font-bold tabular-nums text-[#351513] z-10"
                                >
                                  {formatHour(endMin)}
                                </span>
                              )}
                              {isToday && startMin > 0 && (
                                <span
                                  style={{ top: `${topPct}%` }}
                                  className="absolute -translate-y-3.5 px-1 rounded bg-white/95 text-[9px] font-bold tabular-nums text-[#351513] z-10"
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
            <div className="pt-2 border-t border-[#f9ecdc] flex flex-wrap items-center justify-center gap-4 text-[11px] font-semibold text-[#73554a]">
              <span className="inline-flex items-center gap-1.5 text-[#351513]">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#491014]" aria-hidden="true" />
                Hari ini (Aktif)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#CBD5E1]" aria-hidden="true" />
                Jadwal aktif
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-[#94A3B8]" aria-hidden="true" />
                Pasif (Manual)
              </span>
            </div>
          </section>

          {/* Section: SETUP JADWAL */}
          <section aria-labelledby="setup-jadwal-heading" className="space-y-2.5">
            <h2
              id="setup-jadwal-heading"
              className="panel-heading px-1"
            >
              SETUP JADWAL
            </h2>

            <div className="surface-card divide-y divide-[#f9ecdc]">
              {(config.bot_schedule || []).map((rule) => (
                <div
                  key={rule.id}
                  className="px-4 py-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p
                      className={`text-[16px] font-extrabold tabular-nums ${
                        rule.enabled ? 'text-[#351513]' : 'text-[#6B778C]'
                      }`}
                    >
                      {rule.start} - {rule.end} WIB
                    </p>
                    <p className="text-xs text-[#73554a] mt-0.5 truncate">
                      {rule.label}, {formatDaysIndonesian(rule.days)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditRule(rule)}
                      aria-label={`Edit jadwal ${rule.label}`}
                      title={`Edit jadwal ${rule.label}`}
                      className="w-9 h-9 rounded-full inline-flex items-center justify-center text-[#73554a] hover:bg-[#fff5e8] hover:text-[#351513] transition-colors"
                    >
                      <IconPencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRule(rule.id)}
                      aria-label={`Hapus jadwal ${rule.label}`}
                      title={`Hapus jadwal ${rule.label}`}
                      className="w-9 h-9 rounded-full inline-flex items-center justify-center text-[#73554a] hover:bg-[#fdecec] hover:text-[#C42424] transition-colors"
                    >
                      <IconTrash className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={rule.enabled}
                      aria-label={`Aktifkan jadwal ${rule.label}`}
                      onClick={() => handleToggleRule(rule.id)}
                      className="lime-switch ml-1"
                    >
                      <span className="lime-switch-thumb" />
                    </button>
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={openAddRule}
                className="w-full min-h-[50px] text-sm font-bold text-[#861826] hover:bg-[#fff8ed] inline-flex items-center justify-center gap-1.5 rounded-b-[22px] transition-colors"
              >
                <IconPlus className="w-4 h-4" />
                Tambah Jadwal
              </button>
            </div>
          </section>
        </div>

        {/* Right column on desktop: WAHA Connection + Menu & SOP Editor */}
        <div className="lg:col-span-5 space-y-3">
          <PaymentRecipient saved={config.payment_notification_phone ?? (isPreviewMode ? '' : undefined)}
            onSave={onUpdateConfig} botPhone={config.wa_status?.me_phone} />
          {/* Card 3: Koneksi WhatsApp (WAHA) */}
          <section aria-labelledby="waha-heading" className="surface-card p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 id="waha-heading" className="text-[16px] font-extrabold text-[#351513]">
                  Koneksi WhatsApp (WAHA)
                </h2>
                <p
                  className={`text-xs font-bold mt-0.5 ${
                    waWorking ? 'text-[#0F766E]' : 'text-[#861826]'
                  }`}
                >
                  {waWorking
                    ? `Terhubung, ${config.wa_status?.me_phone || 'Aktif'}`
                    : 'Belum terhubung, menunggu scan QR!'}
                </p>
              </div>
              <button
                type="button"
                onClick={onRefreshWaStatus}
                className="min-h-[44px] px-3 rounded-xl bg-[#f9ecdc] hover:bg-[#DCE5F1] text-xs font-bold text-[#351513] shrink-0"
              >
                Segarkan
              </button>
            </div>

            {/* Switch between Scan QR (wireframe) and Mobile 8-char Pairing Code (Contract 4) */}
            <div className="grid grid-cols-2" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={waTab === 'qr'}
                onClick={() => setWaTab('qr')}
                className="px-2"
              >
                Scan QR
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={waTab === 'pair'}
                onClick={() => setWaTab('pair')}
                className="px-2"
              >
                Kode Pairing (HP)
              </button>
            </div>

            {waTab === 'qr' ? (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-white border border-[#f9ecdc] flex flex-col items-center">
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
                    <p className="mt-2 text-[11px] font-semibold text-[#73554a]">
                      Pratinjau QR (sambungkan server WAHA untuk QR aktif)
                    </p>
                  )}
                </div>

                <ol className="space-y-2 text-xs text-[#56332a] list-none p-0 m-0">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-[#ffe6bf] text-[#861826] font-extrabold text-[11px] inline-flex items-center justify-center shrink-0">
                      1
                    </span>
                    <span>Buka aplikasi WhatsApp di ponsel Anda</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-[#ffe6bf] text-[#861826] font-extrabold text-[11px] inline-flex items-center justify-center shrink-0">
                      2
                    </span>
                    <span>Buka Pengaturan atau Menu lalu pilih Perangkat Tertaut</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-[#ffe6bf] text-[#861826] font-extrabold text-[11px] inline-flex items-center justify-center shrink-0">
                      3
                    </span>
                    <span>Ketuk Tautkan Perangkat dan arahkan kamera ke kode QR</span>
                  </li>
                </ol>
              </div>
            ) : (
              <form onSubmit={handlePairSubmit} className="space-y-3">
                <p className="text-xs text-[#73554a]">
                  Tautkan langsung dari 1 ponsel tanpa kamera dengan kode 8 karakter.
                </p>
                <div>
                  <label htmlFor="wa-pair-phone" className="block text-xs font-bold text-[#56332a] mb-1">
                    Nomor WhatsApp Dapur (628...)
                  </label>
                  <input
                    id="wa-pair-phone"
                    type="tel"
                    required
                    placeholder="0812xxxxxxxx"
                    value={pairPhone}
                    onChange={(e) => setPairPhone(e.target.value)}
                    className="w-full min-h-[46px] px-3.5 rounded-xl border border-[#d7b99e] text-sm"
                  />
                </div>
                <button type="submit" disabled={pairLoading} className="w-full btn-primary-blue">
                  {pairLoading ? 'Meminta Kode...' : 'Minta Kode Pairing 8 Karakter'}
                </button>

                {pairError && (
                  <p className="text-xs font-bold text-[#C42424]" role="alert">
                    {pairError}
                  </p>
                )}

                {pairCode && (
                  <div className="p-4 rounded-2xl bg-[#fff5e8] border border-[#d7b99e] text-center space-y-2">
                    <p className="text-xs font-semibold text-[#73554a]">
                      Masukkan kode ini di WhatsApp (Perangkat Tertaut &gt; Tautkan dengan nomor)
                    </p>
                    <p className="text-2xl font-extrabold tracking-[0.14em] text-[#351513] tabular-nums">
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
              <h2 className="text-[16px] font-extrabold text-[#351513]">Menu Hari Ini &amp; SOP Bot</h2>
              <p className="text-xs text-[#73554a] mt-0.5">
                Digunakan langsung sebagai rujukan balasan Agentic Reply Bot.
              </p>
            </div>

            <div>
              <label htmlFor="menu-morning" className="block text-xs font-bold text-[#56332a] mb-1">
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
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
              />
            </div>

            <div>
              <label htmlFor="menu-afternoon" className="block text-xs font-bold text-[#56332a] mb-1">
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
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
              />
            </div>

            <div>
              <label htmlFor="sop-faq" className="block text-xs font-bold text-[#56332a] mb-1">
                Ringkasan SOP &amp; Harga Paket
              </label>
              <textarea
                id="sop-faq"
                rows={3}
                value={sopFaq}
                onChange={(e) => {
                  setSopFaq(e.target.value);
                  setMenuDirty(true);
                }}
                className="w-full p-3 rounded-xl border border-[#d7b99e] text-sm leading-relaxed"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <button type="submit" disabled={menuSaving} className="btn-primary-blue text-sm">
                {menuSaving ? 'Menyimpan...' : 'Simpan Menu & SOP'}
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
            <label htmlFor="rule-label" className="block text-xs font-bold text-[#56332a] mb-1">
              Nama Jadwal
            </label>
            <input
              id="rule-label"
              type="text"
              required
              placeholder="Contoh: Shift Sore Dapur"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="rule-start" className="block text-xs font-bold text-[#56332a] mb-1">
                Mulai (WIB)
              </label>
              <input
                id="rule-start"
                type="time"
                required
                value={newStart}
                onChange={(e) => setNewStart(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
              />
            </div>
            <div>
              <label htmlFor="rule-end" className="block text-xs font-bold text-[#56332a] mb-1">
                Selesai (WIB)
              </label>
              <input
                id="rule-end"
                type="time"
                required
                value={newEnd}
                onChange={(e) => setNewEnd(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-bold text-[#56332a] mb-2">Hari Berlaku</span>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1">
              {DAYS.map((d) => {
                const active = newDays.includes(d.key);
                return (
                  <label
                    key={d.key}
                    className="flex items-center gap-2.5 min-h-[38px] cursor-pointer text-sm font-semibold text-[#56332a]"
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleNewDay(d.key)}
                      className="w-4 h-4 accent-[#491014] rounded cursor-pointer"
                    />
                    <span>{d.full || d.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {ruleError && (
            <p className="text-xs font-bold text-[#C42424]" role="alert">
              {ruleError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddRuleOpen(false)} className="btn-ghost">
              Batal
            </button>
            <button type="submit" disabled={newDays.length === 0} className="btn-primary-blue">
              Simpan Jadwal
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
