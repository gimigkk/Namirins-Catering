import React, { useEffect, useMemo, useState } from 'react';
import './AgenticSettingsPage.css';
import { AdminHeader } from '../AdminHeader.jsx';
import { SegmentedControl } from '../../../components/SegmentedControl.jsx';
import { nowWibDayKey, nowWibMinutes } from '../../../lib/wib.js';
import { BOT_MODES, buildWeeklySegments, formatHour } from './scheduleUtils.js';
import { WeeklySchedulePanel } from './WeeklySchedulePanel.jsx';
import { FaqPanel } from './FaqPanel.jsx';
import { CutoffPanel } from './CutoffPanel.jsx';
import { WhatsAppPanel } from './WhatsAppPanel.jsx';
import { PaymentRecipientPanel } from './PaymentRecipientPanel.jsx';
import { ScheduleModals } from './ScheduleModals.jsx';

export function AgenticSettingsPage({
  config,
  waQrData,
  waUnavailable,
  isPreviewMode,
  onUpdateConfig,
  onRequestPairCode,
  onRefreshWaStatus,
  onRefreshWaQr,
  onLogoutWa,
}) {
  const [addRuleOpen, setAddRuleOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [confirmAlwaysOnOpen, setConfirmAlwaysOnOpen] = useState(false);
  const [highlightedRuleId, setHighlightedRuleId] = useState(null);
  const [waMode, setWaMode] = useState('pair'); // 'pair' primary (ADR-05) | 'qr' fallback
  const [qrLoading, setQrLoading] = useState(false);
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [pairPhone, setPairPhone] = useState('');
  const [pairCode, setPairCode] = useState('');
  const [pairError, setPairError] = useState('');
  const [pairLoading, setPairLoading] = useState(false);
  const [pairCopied, setPairCopied] = useState(false);

  // Add / Edit schedule form state
  const [newLabel, setNewLabel] = useState('');
  const [newStart, setNewStart] = useState('12:00');
  const [newEnd, setNewEnd] = useState('14:00');
  const [newDays, setNewDays] = useState(['MON', 'TUE', 'WED', 'THU', 'FRI']);
  const [ruleError, setRuleError] = useState('');
  const [ruleSaving, setRuleSaving] = useState(false);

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

  useEffect(() => {
    if (!waWorking) return;
    setPairCode('');
    setPairError('');
  }, [waWorking]);

  useEffect(() => {
    if (isPreviewMode || waWorking || waUnavailable || waMode !== 'qr' || !onRefreshWaQr) {
      return undefined;
    }
    let alive = true;
    const fetchQr = async () => {
      if (alive) setQrLoading(true);
      try {
        await onRefreshWaQr();
      } finally {
        if (alive) setQrLoading(false);
      }
    };
    fetchQr();
    const id = window.setInterval(fetchQr, 15000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPreviewMode, waWorking, waUnavailable, waMode]);

  async function handleLogoutWaClick() {
    if (!onLogoutWa) return;
    setLogoutLoading(true);
    try {
      await onLogoutWa();
      setPairCode('');
      setPairError('');
    } finally {
      setLogoutLoading(false);
    }
  }

  return (
    <div className="settings-page">
      {/* Header: single-line title left, compact Mode switch right */}
      <div className="settings-top">
        <div className="settings-top-copy">
          <AdminHeader preview={isPreviewMode}>Pengaturan</AdminHeader>
        </div>

        <SegmentedControl
          mode="radio"
          className="settings-mode-tabs"
          ariaLabel="Mode balasan WhatsApp"
          value={botMode}
          onChange={handleModeChange}
          options={BOT_MODES.map((opt) => ({
            id: opt.id,
            label: opt.title,
            title: opt.description,
          }))}
        />
      </div>

      {/* Main 2-pane split matching Daftar Masak */}
      <div className="settings-layout">
        {/* LEFT COLUMN: Unified Schedule Graph + Rule Rows, then Batas Waktu Skip */}
        <div className="settings-main settings-enter">
          <div className="settings-slot-schedule">
            <WeeklySchedulePanel
              rules={rules}
              enabledRules={enabledRules}
              weeklySegments={weeklySegments}
              botMode={botMode}
              schedulePaused={schedulePaused}
              todayKey={todayKey}
              currentPct={currentPct}
              currentClockLabel={currentClockLabel}
              highlightedRuleId={highlightedRuleId}
              setHighlightedRuleId={setHighlightedRuleId}
              onAddRule={openAddRule}
              onEditRule={openEditRule}
              onToggleRule={handleToggleRule}
              onDeleteRule={setDeleteTarget}
            />
          </div>

          {/* Skip Cutoff Panel (single source of truth for /order, HITL, and AE bot) */}
          <div className="settings-slot-cutoff">
            <CutoffPanel config={config} onUpdateConfig={onUpdateConfig} />
          </div>
        </div>

        {/* RIGHT RAIL: Connection (WhatsApp Dapur), Alerts (Notifikasi Bayar), FAQ & Kebijakan Bot */}
        <aside className="settings-rail settings-enter">
          <div className="settings-slot-wa">
            <WhatsAppPanel
              config={config}
              waQrData={waQrData}
              waWorking={waWorking}
              waUnavailable={waUnavailable}
              isPreviewMode={isPreviewMode}
              waMode={waMode}
              setWaMode={setWaMode}
              qrLoading={qrLoading}
              logoutLoading={logoutLoading}
              pairPhone={pairPhone}
              setPairPhone={setPairPhone}
              pairCode={pairCode}
              pairError={pairError}
              pairLoading={pairLoading}
              pairCopied={pairCopied}
              onRefreshWaStatus={onRefreshWaStatus}
              onRefreshWaQr={async () => {
                if (!onRefreshWaQr) return;
                setQrLoading(true);
                try {
                  await onRefreshWaQr();
                } finally {
                  setQrLoading(false);
                }
              }}
              onLogoutWa={handleLogoutWaClick}
              onSubmitPairCode={handlePairSubmit}
              onResetPairCode={() => {
                setPairCode('');
                setPairError('');
              }}
              onCopyPairCode={handleCopyCode}
            />
          </div>

          <div className="settings-slot-payment">
            <PaymentRecipientPanel
              saved={config.payment_notification_phone ?? (isPreviewMode ? '' : undefined)}
              onSave={onUpdateConfig}
              botPhone={config.wa_status?.me_phone}
            />
          </div>

          <div className="settings-slot-faq">
            <FaqPanel config={config.bot_faqs} onSave={onUpdateConfig} demo={isPreviewMode} />
          </div>
        </aside>
      </div>

      <ScheduleModals
        addRuleOpen={addRuleOpen}
        onCloseRuleModal={() => setAddRuleOpen(false)}
        editingRuleId={editingRuleId}
        editingRule={editingRule}
        newLabel={newLabel}
        setNewLabel={setNewLabel}
        newStart={newStart}
        setNewStart={setNewStart}
        newEnd={newEnd}
        setNewEnd={setNewEnd}
        newDays={newDays}
        onToggleNewDay={toggleNewDay}
        ruleError={ruleError}
        ruleSaving={ruleSaving}
        onSaveRule={handleSaveRule}
        onRequestDeleteRule={setDeleteTarget}
        deleteTarget={deleteTarget}
        onCloseDelete={() => setDeleteTarget(null)}
        onConfirmDeleteRule={handleConfirmDeleteRule}
        confirmAlwaysOnOpen={confirmAlwaysOnOpen}
        onCloseAlwaysOn={() => setConfirmAlwaysOnOpen(false)}
        onConfirmAlwaysOn={handleConfirmAlwaysOn}
      />
    </div>
  );
}
