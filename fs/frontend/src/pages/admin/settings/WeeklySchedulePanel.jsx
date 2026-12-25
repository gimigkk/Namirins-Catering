import React from 'react';
import { Panel } from '../../../components/Panel.jsx';
import { IconPencil, IconPlus, IconTrash } from '../../../components/Icons.jsx';
import {
  DAYS,
  HOURS_AXIS,
  formatDaysIndonesian,
  formatHour,
  formatWibClock,
  getRuleTone,
} from './scheduleUtils.js';

export function WeeklySchedulePanel({
  rules,
  enabledRules,
  weeklySegments,
  botMode,
  schedulePaused,
  todayKey,
  currentPct,
  currentClockLabel,
  highlightedRuleId,
  setHighlightedRuleId,
  onAddRule,
  onEditRule,
  onToggleRule,
  onDeleteRule,
}) {
  return (
          <Panel
            headingId="weekly-schedule-heading"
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
                    const edge = hour === 0 ? 'start' : hour === 24 ? 'end' : undefined;
                    const overlapsNow = Math.abs(pct - currentPct) < (edge ? 16 : 12);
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
                              onClick={() => onEditRule(seg.rule)}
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
                          onClick={() => onEditRule(rule)}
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
                          onClick={() => onToggleRule(rule.id)}
                          className="warm-switch"
                        >
                          <span className="warm-switch-thumb" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}

              <button type="button" onClick={onAddRule} className="schedule-add-btn">
                <IconPlus className="w-4 h-4" />
                <span>Tambah jadwal</span>
              </button>
            </div>
          </Panel>

  );
}
