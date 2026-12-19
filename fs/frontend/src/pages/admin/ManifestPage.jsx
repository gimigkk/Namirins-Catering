import React, { useMemo, useState } from 'react';
import { Avatar } from '../../components/Avatar.jsx';
import { IconArrowLeft, IconCheckCircle } from '../../components/Icons.jsx';

const STATUS_LABELS = {
  SCHEDULED: { label: 'Dimasak', bg: '#E8F0FE', text: '#0F47B5' },
  SKIPPED: { label: 'Skip', bg: '#FEF3C7', text: '#92400E' },
  DELIVERED: { label: 'Terkirim', bg: '#E6F6F4', text: '#0F766E' },
  CANCELLED: { label: 'Batal', bg: '#FDECEC', text: '#C42424' },
};

export function ManifestPage({
  date,
  deliveries,
  onBack,
  onChangeDate,
  onChangeDeliveryStatus,
  onFinalizeSession,
}) {
  const [session, setSession] = useState('lunch');
  const [clusterFilter, setClusterFilter] = useState('ALL');
  const [finalizing, setFinalizing] = useState(false);

  const sessionDeliveries = useMemo(
    () => deliveries.filter((d) => d.session === session),
    [deliveries, session],
  );

  const clusters = useMemo(() => {
    const set = new Set(sessionDeliveries.map((d) => d.dorm_cluster));
    return ['ALL', ...Array.from(set)];
  }, [sessionDeliveries]);

  const filtered = useMemo(() => {
    if (clusterFilter === 'ALL') return sessionDeliveries;
    return sessionDeliveries.filter((d) => d.dorm_cluster === clusterFilter);
  }, [sessionDeliveries, clusterFilter]);

  const grouped = useMemo(() => {
    const map = new Map();
    filtered.forEach((row) => {
      if (!map.has(row.dorm_cluster)) map.set(row.dorm_cluster, []);
      map.get(row.dorm_cluster).push(row);
    });
    return Array.from(map.entries());
  }, [filtered]);

  const scheduledCount = sessionDeliveries.filter((d) => d.status === 'SCHEDULED').length;
  const skippedCount = sessionDeliveries.filter((d) => d.status === 'SKIPPED').length;
  const deliveredCount = sessionDeliveries.filter((d) => d.status === 'DELIVERED').length;

  async function handleFinalize() {
    setFinalizing(true);
    try {
      await onFinalizeSession(date, session);
    } finally {
      setFinalizing(false);
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex items-start justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={onBack}
            aria-label="Kembali ke Beranda"
            className="w-11 h-11 -ml-2.5 rounded-full hover:bg-white/80 text-[#111827] inline-flex items-center justify-center"
          >
            <IconArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="mt-1 text-[28px] sm:text-[32px] font-extrabold text-[#111827] leading-[1.1] tracking-[-0.025em]">
            Manifest Dapur
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label htmlFor="manifest-date-picker" className="text-xs font-bold text-[#526071]">
              Tanggal:
            </label>
            <input
              id="manifest-date-picker"
              type="date"
              value={date}
              onChange={(e) => e.target.value && onChangeDate?.(e.target.value)}
              className="min-h-[40px] px-3 rounded-xl bg-white border border-[#C5D1E0] text-xs font-bold text-[#111827]"
            />
            <span className="text-xs font-semibold text-[#526071]">
              Operasi manual tetap aktif meski layanan AI berhenti.
            </span>
          </div>
        </div>
      </header>

      {/* Session Toggle + Summary */}
      <section className="surface-card p-4 space-y-4" aria-label="Filter sesi manifest">
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#EDF2F8]" role="tablist">
          {[
            { id: 'lunch', label: 'Makan Siang (Cut-off 08:30)' },
            { id: 'dinner', label: 'Makan Malam (Cut-off 15:00)' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={session === tab.id}
              onClick={() => setSession(tab.id)}
              className={`min-h-[44px] px-2 rounded-[10px] text-xs font-extrabold transition-colors ${
                session === tab.id ? 'bg-white text-[#111827] shadow-xs' : 'text-[#526071]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="p-3 rounded-2xl bg-[#F1F5FA]">
            <p className="text-[11px] font-bold text-[#526071]">Dimasak</p>
            <p className="text-xl font-extrabold text-[#125CE0] tabular-nums">{scheduledCount}</p>
          </div>
          <div className="p-3 rounded-2xl bg-[#F1F5FA]">
            <p className="text-[11px] font-bold text-[#526071]">Skip</p>
            <p className="text-xl font-extrabold text-[#92400E] tabular-nums">{skippedCount}</p>
          </div>
          <div className="p-3 rounded-2xl bg-[#F1F5FA]">
            <p className="text-[11px] font-bold text-[#526071]">Terkirim</p>
            <p className="text-xl font-extrabold text-[#0F766E] tabular-nums">{deliveredCount}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap gap-1.5">
            {clusters.map((cluster) => (
              <button
                key={cluster}
                type="button"
                aria-pressed={clusterFilter === cluster}
                onClick={() => setClusterFilter(cluster)}
                className={`min-h-[40px] px-3 rounded-full text-xs font-bold border transition-colors ${
                  clusterFilter === cluster
                    ? 'bg-[#141A24] text-white border-[#141A24]'
                    : 'bg-white text-[#374151] border-[#C5D1E0]'
                }`}
              >
                {cluster === 'ALL' ? 'Semua Klaster' : cluster}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={finalizing || scheduledCount === 0}
            onClick={handleFinalize}
            className="btn-primary-blue text-xs"
          >
            <IconCheckCircle className="w-4 h-4" />
            {finalizing ? 'Memfinalisasi...' : `Tandai Sesi ${session === 'lunch' ? 'Siang' : 'Malam'} Terkirim`}
          </button>
        </div>
      </section>

      {/* Grouped by Dorm Cluster */}
      {grouped.length === 0 ? (
        <div className="surface-card p-6 text-center text-sm text-[#526071]">
          Tidak ada jadwal pengantaran pada sesi dan klaster ini.
        </div>
      ) : (
        <div className="space-y-4">
          {grouped.map(([clusterName, rows]) => (
            <section key={clusterName} className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#526071]">
                  {clusterName}
                </h2>
                <span className="text-xs font-bold text-[#125CE0] tabular-nums">
                  {rows.filter((r) => r.status === 'SCHEDULED').length} porsi dimasak
                </span>
              </div>

              <ul className="surface-card divide-y divide-[#EDF2F8] list-none m-0 p-0">
                {rows.map((row) => {
                  const badge = STATUS_LABELS[row.status] || STATUS_LABELS.SCHEDULED;
                  return (
                    <li key={row.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <Avatar name={row.full_name} size="md" />
                        <div className="min-w-0">
                          <p className="text-sm font-extrabold text-[#111827] truncate">
                            {row.full_name}
                          </p>
                          <p className="text-xs text-[#526071]">{row.room_detail}</p>
                          {(row.allergens?.length > 0 || row.dietary_notes) && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              {row.allergens?.map((alg) => (
                                <span
                                  key={alg}
                                  className="px-2 py-0.5 rounded-md bg-[#FDECEC] text-[#C42424] text-[11px] font-extrabold"
                                >
                                  Alergi: {alg}
                                </span>
                              ))}
                              {row.dietary_notes && (
                                <span className="text-xs text-[#374151] font-medium">
                                  {row.dietary_notes}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        <span
                          className="px-2.5 py-1 rounded-full text-xs font-extrabold"
                          style={{ backgroundColor: badge.bg, color: badge.text }}
                        >
                          {badge.label}
                        </span>
                        <label className="sr-only" htmlFor={`status-${row.id}`}>
                          Ubah status pengantaran {row.full_name}
                        </label>
                        <select
                          id={`status-${row.id}`}
                          value={row.status}
                          onChange={(e) => onChangeDeliveryStatus(row.id, e.target.value)}
                          className="min-h-[44px] px-3 rounded-xl border border-[#C5D1E0] bg-white text-xs font-bold text-[#111827]"
                        >
                          <option value="SCHEDULED">Dimasak</option>
                          <option value="SKIPPED">Skip</option>
                          <option value="DELIVERED">Terkirim</option>
                          <option value="CANCELLED">Batal</option>
                        </select>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
