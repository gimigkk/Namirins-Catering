import React, { useMemo, useState } from 'react';
import { History, Pencil, Plus, Search, Sunrise, Sunset, X } from 'lucide-react';
import { DateStepper } from '../../../components/DateStepper.jsx';
import { Panel } from '../../../components/Panel.jsx';
import { Modal } from '../../../components/Modal.jsx';
import { MenuThumb } from '../../../components/MenuThumb.jsx';
import { buildWeekDates, formatWeekRangeLabel, shiftIsoDays, startOfIsoWeek } from '../../../lib/menuWeek.js';
import { MenuItemModal } from './MenuCatalogTab.jsx';
import './MenuScheduleTab.css';

export function MenuScheduleTab({
  weekStart,
  todayIso,
  slots,
  catalogItems,
  loading,
  error,
  onRetry,
  onChangeWeek,
  onAssignSlot,
  onCopyWeek,
  onSaveCatalogItem,
  onUploadPhoto,
  onDeletePhoto,
}) {
  const [pickerTarget, setPickerTarget] = useState(null); // { date, session, dayLabel, current }
  const [pickerQuery, setPickerQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [undoItem, setUndoItem] = useState(null);

  const weekDays = useMemo(() => buildWeekDates(weekStart), [weekStart]);
  const slotMap = useMemo(() => {
    const map = new Map();
    for (const s of slots) map.set(`${s.menu_date}|${s.session}`, s.menu_item);
    return map;
  }, [slots]);

  const activeCatalog = useMemo(() => catalogItems.filter((item) => item.is_active), [catalogItems]);
  const filteredCatalog = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return activeCatalog.filter((item) => !q || `${item.name} ${item.category}`.toLowerCase().includes(q));
  }, [activeCatalog, pickerQuery]);

  const filledCount = weekDays.reduce(
    (sum, d) => sum + (slotMap.has(`${d.date}|morning`) ? 1 : 0) + (slotMap.has(`${d.date}|afternoon`) ? 1 : 0),
    0,
  );

  async function handleAssign(menuItemId) {
    if (!pickerTarget) return;
    setBusy(true);
    try {
      const prev = pickerTarget.current;
      await onAssignSlot(pickerTarget.date, pickerTarget.session, menuItemId);
      if (menuItemId === null && prev?.id) {
        setUndoItem({ date: pickerTarget.date, session: pickerTarget.session, menuItem: prev });
      }
      setPickerTarget(null);
      setPickerQuery('');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyConfirm(overwrite) {
    setBusy(true);
    try {
      await onCopyWeek(weekStart, overwrite);
      setCopyOpen(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-[var(--panel-gap)]">
      <div className="menu-sched-bar manifest-enter">
        <div className="menu-sched-nav">
          <DateStepper
            mode="week"
            value={weekStart}
            todayIso={todayIso}
            label={formatWeekRangeLabel(weekStart)}
            onPrev={() => onChangeWeek(shiftIsoDays(weekStart, -7))}
            onNext={() => onChangeWeek(shiftIsoDays(weekStart, 7))}
            onSelect={onChangeWeek}
          />
          {weekStart !== startOfIsoWeek(todayIso) && (
            <button
              type="button"
              className="date-stepper-today-pill menu-sched-reset-btn shrink-0"
              onClick={() => onChangeWeek(startOfIsoWeek(todayIso))}
            >
              Minggu ini
            </button>
          )}
        </div>

        <button
          type="button"
          className="menu-sched-copy-btn shrink-0"
          aria-label="Salin jadwal menu dari minggu lalu"
          onClick={() => {
            if (filledCount === 0) handleCopyConfirm(false);
            else setCopyOpen(true);
          }}
          disabled={busy}
        >
          <History className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Salin Minggu Lalu</span>
        </button>
      </div>

      {undoItem && (
        <Panel bodyPad="sm">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span>
              Slot <strong>{undoItem.session === 'morning' ? 'Pagi' : 'Sore'}</strong> ({undoItem.date}) dikosongkan.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="font-bold text-[#7b1e2b] underline underline-offset-2"
                onClick={async () => {
                  await onAssignSlot(undoItem.date, undoItem.session, undoItem.menuItem.id);
                  setUndoItem(null);
                }}
              >
                Urungkan
              </button>
              <button type="button" aria-label="Tutup" onClick={() => setUndoItem(null)}>
                <X className="w-4 h-4 text-[#65524b]" />
              </button>
            </div>
          </div>
        </Panel>
      )}

      {error && (
        <Panel tone="danger" bodyPad="sm">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-semibold text-[#8a231c]">{error}</p>
            <button type="button" className="btn-ghost text-xs" onClick={onRetry}>Coba lagi</button>
          </div>
        </Panel>
      )}

      {loading ? (
        <div className="menu-sched-list" role="status" aria-label="Memuat jadwal menu mingguan">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="surface-card p-3 space-y-2 animate-pulse">
              <div className="h-4 w-1/3 rounded bg-[#e8e3df]" />
              <div className="h-12 w-full rounded-xl bg-[#ede9e5]" />
              <div className="h-12 w-full rounded-xl bg-[#ede9e5]" />
            </div>
          ))}
        </div>
      ) : (
        <div className="menu-sched-list manifest-enter manifest-enter-delay">
          {weekDays.map((day) => {
            const isToday = day.date === todayIso;
            const isPast = day.date < todayIso;
            return (
              <Panel
                key={day.date}
                bodyPad="none"
                className={isPast ? 'menu-day-card-past' : ''}
                header={(
                  <div className="menu-day-head">
                    <h3>{day.dayFull}, {day.dayNum} {day.monthShort}</h3>
                    {isToday && <span className="menu-day-today">Hari ini</span>}
                  </div>
                )}
              >
                <div className="menu-slot-list">
                  {(['morning', 'afternoon']).map((sess) => {
                    const item = slotMap.get(`${day.date}|${sess}`) || null;
                    const Icon = sess === 'morning' ? Sunrise : Sunset;
                    return (
                      <button
                        key={sess}
                        type="button"
                        className="menu-slot-btn"
                        data-empty={!item ? 'true' : undefined}
                        onClick={() => {
                          setPickerQuery('');
                          setPickerTarget({
                            date: day.date,
                            session: sess,
                            dayLabel: `${day.dayFull}, ${day.dayNum} ${day.monthShort}`,
                            current: item,
                          });
                        }}
                      >
                        <MenuThumb item={item} size="sm" sizes="80px" />
                        <div className="menu-slot-meta">
                          <span className="menu-slot-session">
                            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                            {sess === 'morning' ? 'Makan Pagi' : 'Makan Sore'}
                          </span>
                          {item ? (
                            <span className="menu-slot-name">{item.name}</span>
                          ) : (
                            <span className="menu-slot-empty">Pilih menu · Bot eskalasi bila kosong</span>
                          )}
                        </div>
                        <span className="menu-slot-action" data-empty={!item ? 'true' : undefined} aria-hidden="true">
                          {item ? <Pencil className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </Panel>
            );
          })}
        </div>
      )}

      {/* Slot Picker Modal */}
      <Modal
        open={Boolean(pickerTarget) && !createOpen}
        onClose={() => setPickerTarget(null)}
        title={pickerTarget ? `${pickerTarget.session === 'morning' ? 'Makan Pagi' : 'Makan Sore'}` : 'Pilih Menu'}
        subtitle={pickerTarget?.dayLabel}
        footer={(
          <>
            {pickerTarget?.current && (
              <button
                type="button"
                className="btn-ghost text-xs text-[#8a231c]"
                disabled={busy}
                onClick={() => handleAssign(null)}
              >
                Kosongkan slot
              </button>
            )}
            <button
              type="button"
              className="btn-primary-blue text-xs flex-1 min-h-[44px] inline-flex items-center justify-center gap-1"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="w-4 h-4" aria-hidden="true" /> Buat Menu Baru
            </button>
          </>
        )}
      >
        <div className="space-y-3">
          <div className="menu-catalog-search">
            <Search className="w-4 h-4" aria-hidden="true" />
            <input
              type="search"
              value={pickerQuery}
              placeholder="Cari menu di katalog…"
              aria-label="Cari menu untuk slot"
              onChange={(e) => setPickerQuery(e.target.value)}
            />
          </div>
          {filteredCatalog.length === 0 ? (
            <p className="text-xs text-[#65524b] text-center py-6">
              Tidak ada menu aktif yang cocok. Klik &ldquo;Buat Menu Baru&rdquo; di bawah.
            </p>
          ) : (
            <div className="menu-picker-list" role="listbox" aria-label="Daftar menu katalog">
              {filteredCatalog.map((item) => {
                const selected = pickerTarget?.current?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className="menu-picker-option"
                    disabled={busy}
                    onClick={() => handleAssign(item.id)}
                  >
                    <MenuThumb item={item} size="sm" sizes="80px" />
                    <div className="menu-slot-meta">
                      <span className="menu-slot-name">{item.name}</span>
                      <span className="text-[11px] text-[#65524b]">{item.category}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      {/* Inline Create Catalog Item from Slot Picker */}
      <MenuItemModal
        open={createOpen}
        item={null}
        onClose={async (created) => {
          setCreateOpen(false);
          if (created?.id && pickerTarget) {
            await handleAssign(created.id);
          }
        }}
        onSave={onSaveCatalogItem}
        onUploadPhoto={onUploadPhoto}
        onDeletePhoto={onDeletePhoto}
      />

      {/* Copy Week Confirmation Modal (only when week already has filled slots) */}
      <Modal
        open={copyOpen}
        onClose={() => setCopyOpen(false)}
        title="Salin dari Minggu Lalu"
        subtitle={`Minggu ini sudah memiliki ${filledCount} slot terisi.`}
        footer={(
          <>
            <button
              type="button"
              className="btn-ghost text-xs flex-1 min-h-[44px]"
              disabled={busy}
              onClick={() => handleCopyConfirm(false)}
            >
              Isi yang kosong saja
            </button>
            <button
              type="button"
              className="btn-primary-blue text-xs flex-1 min-h-[44px]"
              disabled={busy}
              onClick={() => handleCopyConfirm(true)}
            >
              Timpa semua slot
            </button>
          </>
        )}
      >
        <p className="text-sm text-[#4a2b28]">
          Pilih apakah ingin mengisi slot kosong saja atau mengganti seluruh jadwal minggu ini dengan menu minggu lalu.
        </p>
      </Modal>
    </div>
  );
}
