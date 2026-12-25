import React from 'react';
import { Panel } from '../../../components/Panel.jsx';
import { IconLock, KitchenLoadIcon } from '../../../components/Icons.jsx';
import { PREVIEW_TODAY_ISO } from '../../../lib/wib.js';
import { formatInt } from '../customers/analytics/analyticsPresentation.js';
import { getLoadDescription } from './stampUtils.js';

export function KitchenLoadPanel({
  weeklyLoad,
  days,
  upcomingDays,
  selectedDate,
  setSelectedDate,
  selectedDay,
  today,
  currentDateLabel,
  showUpcomingOverview,
  tomorrowDay,
  next7Total,
  peakDay,
  isPreviewMode,
  onOpenManifest,
}) {
  return (
        <Panel
          headingId="beban-dapur-title"
          title="Beban dapur"
          meta={<span className="load-period">{currentDateLabel}</span>}
          className="home-card kitchen-load-panel"
          bodyClassName="flex-1"
          footer={
            days.length > 0 ? (
              <div className="load-legend" aria-label="Rentang jumlah porsi">
                {[[0, 'Kosong'], [20, '1–40'], [55, '41–65'], [75, '66–85'], [90, '86+']].map(([value, label]) => (
                  <span key={value}><KitchenLoadIcon portions={value} className="size-4" />{label}</span>
                ))}
              </div>
            ) : null
          }
        >
            {days.length > 0 && (
              <div className="load-grid">
                <span aria-hidden="true" />
                {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((label) => (
                  <span key={label}>{label}</span>
                ))}
                {weeklyLoad.map((week, weekIdx) => (
                  <React.Fragment key={week.weekLabel}>
                    <span className={weekIdx >= 3 ? 'load-week load-week-extra' : 'load-week'}>{week.weekLabel}</span>
                    {week.days.map((day) => {
                      const dayNum = Number(String(day.date || '').slice(8, 10)) || '';
                      const isEmpty = day.total <= 0;
                      const isPeak = peakDay && day.date === peakDay.date && day.total > 0;
                      return (
                        <button
                          key={day.date}
                          type="button"
                          onClick={() => setSelectedDate(day.date)}
                          aria-pressed={selectedDate === day.date}
                          aria-current={day.date === today ? 'date' : undefined}
                          data-past={day.date < today ? 'true' : undefined}
                          data-empty={isEmpty ? 'true' : undefined}
                          data-peak={isPeak ? 'true' : undefined}
                          aria-label={`${day.label}: ${day.total} porsi`}
                          title={`${day.label}, ${day.total} porsi`}
                          className={weekIdx >= 3 ? 'load-week-extra' : undefined}
                        >
                          <span className="load-day-num" aria-hidden="true">{dayNum}</span>
                          <span className="load-icon"><KitchenLoadIcon portions={day.total} /></span>
                          <span className="load-count">{day.total} <span>porsi</span></span>
                        </button>
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>
            )}

            {/* Selected Day / Upcoming Schedule Strip */}
            {showUpcomingOverview ? (
              <div aria-live="polite" className="home-day-summary home-day-overview">
                <div>
                  <span className="home-stat-label">Besok</span>
                  <strong className="home-stat-value">
                    {tomorrowDay.total > 0 ? `${tomorrowDay.total} porsi` : 'Libur'}
                  </strong>
                </div>
                {peakDay ? (
                  <button
                    type="button"
                    onClick={() => setSelectedDate(peakDay.date)}
                    className="home-stat-action"
                    aria-label={`Lihat hari terpadat: ${peakDay.label}, ${peakDay.total} porsi`}
                  >
                    <span className="home-stat-label">Terpadat</span>
                    <strong className="home-stat-value">{peakDay.total}</strong>
                    <span className="home-stat-sub">
                      {new Intl.DateTimeFormat('id-ID', {
                        day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta',
                      }).format(new Date(peakDay.date))}
                    </span>
                  </button>
                ) : (
                  <div>
                    <span className="home-stat-label">Terpadat</span>
                    <strong className="home-stat-value">–</strong>
                  </div>
                )}
                <div className="home-stat-extra">
                  <span className="home-stat-label">7 hari</span>
                  <strong className="home-stat-value">{formatInt(next7Total)} porsi</strong>
                </div>
              </div>
            ) : selectedDay && (
              <div aria-live="polite" aria-atomic="true" className="home-day-summary">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="load-summary-icon inline-flex items-center justify-center shrink-0">
                    <KitchenLoadIcon portions={selectedDay.total} className="w-10 h-10 sm:w-11 sm:h-11" />
                  </span>
                  <div className="min-w-0">
                    <p key={selectedDay.date} className="home-value text-sm font-extrabold text-[#361413] truncate">
                      <span className="sm:hidden">
                        {new Date(selectedDay.date).toLocaleDateString('id-ID', {
                          weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Jakarta',
                        })}
                      </span>
                      <span className="hidden sm:inline">{selectedDay.label}</span>
                    </p>
                    <p className="text-xs text-[#755347]">
                      {getLoadDescription(selectedDay.total)}
                      {selectedDate !== today && upcomingDays.length > 0 && (
                        <>
                          {' · '}
                          <button
                            type="button"
                            onClick={() => setSelectedDate(today)}
                            className="font-semibold text-[#821422] underline underline-offset-2"
                          >
                            Ringkasan
                          </button>
                        </>
                      )}
                    </p>
                  </div>
                </div>
                <dl className="home-day-stats">
                  <div>
                    <dt>Total</dt>
                    <dd key={selectedDay.total} className="home-value text-[#821422] font-bold">{selectedDay.total}</dd>
                  </div>
                  <div>
                    <dt className="inline-flex items-center gap-0.5">
                      Pagi
                      {selectedDay.morningLocked && <IconLock className="w-2.5 h-2.5 text-[#755347]" />}
                    </dt>
                    <dd key={`morning-${selectedDay.morning}`} className="home-value">{selectedDay.morning}</dd>
                  </div>
                  <div>
                    <dt>Sore</dt>
                    <dd key={`afternoon-${selectedDay.afternoon}`} className="home-value">{selectedDay.afternoon}</dd>
                  </div>
                </dl>
              </div>
            )}

            {isPreviewMode && selectedDay && selectedDate !== PREVIEW_TODAY_ISO && (
              <button type="button" onClick={() => onOpenManifest(selectedDate)}
                className="admin-text-action w-full min-h-11 text-sm text-[#7b1e2b] font-semibold border-t border-[#e6e6e6]">
                Lihat daftar masak {selectedDay.label}
              </button>
            )}
        </Panel>
  );
}
