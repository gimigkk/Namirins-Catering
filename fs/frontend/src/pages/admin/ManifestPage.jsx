import React, { useMemo, useState } from 'react';
import { Avatar } from '../../components/Avatar.jsx';
import { Modal } from '../../components/Modal.jsx';
import { IconCheckCircle, IconCopy, IconWhatsApp } from '../../components/Icons.jsx';

const STATUS_LABELS = {
  SCHEDULED: { label: 'Dimasak', bg: '#FFF4D2', text: '#C81D08' },
  SKIPPED: { label: 'Skip', bg: '#FEF3C7', text: '#92400E' },
  DELIVERED: { label: 'Terkirim', bg: '#E6F6F4', text: '#0F766E' },
  CANCELLED: { label: 'Batal', bg: '#FEF2F2', text: '#991B1B' },
};

function buildManifestShareText(date, session, grouped) {
  const sessionLabel = session === 'morning' ? 'PAGI' : 'SORE';
  const totalScheduled = grouped.reduce(
    (sum, [, rows]) => sum + rows.filter((r) => r.status === 'SCHEDULED').length,
    0,
  );
  const lines = [
    `*MANIFES DAPUR NAMIRIMS (${date})*`,
    `Sesi: ${sessionLabel} · Total Dimasak: ${totalScheduled} porsi`,
    '',
  ];
  grouped.forEach(([cluster, rows]) => {
    const activeRows = rows.filter((r) => r.status === 'SCHEDULED');
    if (activeRows.length === 0) return;
    lines.push(`*${cluster} (${activeRows.length} porsi)*`);
    activeRows.forEach((r, idx) => {
      const notes = [
        r.allergens?.length ? `ALERGI: ${r.allergens.join(', ')}` : '',
        r.dietary_notes || '',
      ]
        .filter(Boolean)
        .join(' · ');
      lines.push(`${idx + 1}. ${r.full_name} (${r.room_detail})${notes ? ` — [${notes}]` : ''}`);
    });
    lines.push('');
  });
  return lines.join('\n').trim();
}

export function ManifestPage({
  date,
  deliveries,
  isPreviewMode,
  uiState = 'ready',
  onRetryLoad,
  onChangeDate,
  onChangeDeliveryStatus,
  onFinalizeSession,
}) {
  const [session, setSession] = useState('morning');
  const [clusterFilter, setClusterFilter] = useState('ALL');
  const [finalizing, setFinalizing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [updatingId, setUpdatingId] = useState(null);
  const [copied, setCopied] = useState(false);

  const sessionDeliveries = useMemo(
    () =>
      deliveries.filter(
        (d) => d.session === session && (!d.delivery_date || d.delivery_date === date),
      ),
    [deliveries, session, date],
  );

  const clusters = useMemo(() => {
    const counts = new Map();
    sessionDeliveries.forEach((d) => {
      const prev = counts.get(d.dorm_cluster) || 0;
      counts.set(d.dorm_cluster, prev + (d.status === 'SCHEDULED' ? 1 : 0));
    });
    return {
      list: ['ALL', ...Array.from(counts.keys())],
      counts,
    };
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
      setConfirmOpen(false);
    } finally {
      setFinalizing(false);
    }
  }

  async function handleStatusSelect(deliveryId, nextStatus) {
    setUpdatingId(deliveryId);
    try {
      await onChangeDeliveryStatus(deliveryId, nextStatus);
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleCopyManifest() {
    const text = buildManifestShareText(date, session, grouped);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const shareWaHref = `https://wa.me/?text=${encodeURIComponent(
    buildManifestShareText(date, session, grouped),
  )}`;

  if (uiState === 'loading') {
    return (
      <div className="surface-card p-5 space-y-3" aria-busy="true" role="status">
        <div className="h-6 w-48 bg-[#E2E9F3] rounded animate-pulse" />
        <div className="h-24 bg-[#EDF2F8] rounded-xl animate-pulse" />
        <p className="text-xs text-[#526071]">Memuat manifes dapur...</p>
      </div>
    );
  }

  if (uiState === 'error') {
    return (
      <div className="surface-card p-6 space-y-3" role="alert">
        <h1 className="text-lg font-extrabold text-[#111827]">Manifes gagal dimuat</h1>
        <p className="text-sm text-[#526071]">
          Gagal mengambil daftar porsi dari server. Periksa koneksi lalu coba muat ulang.
        </p>
        {onRetryLoad && (
          <button type="button" onClick={onRetryLoad} className="btn-primary-blue">
            Muat Ulang Manifes
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex items-start justify-between gap-3">
        <div>
<<<<<<< HEAD
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[24px] sm:text-[32px] font-extrabold text-[#111827] leading-[1.1] tracking-[-0.025em]">
              Manifes Dapur
            </h1>
            {isPreviewMode && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#E6EDF6] text-[#334155] text-[11px] font-bold">
                Data Pratinjau
              </span>
            )}
          </div>
=======
          <button
            type="button"
            onClick={onBack}
            aria-label="Kembali ke Beranda"
            className="w-11 h-11 -ml-2.5 rounded-full hover:bg-[#FFF8EB] text-[#240905] inline-flex items-center justify-center"
          >
            <IconArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="mt-1 text-[28px] sm:text-[32px] font-extrabold text-[#240905] leading-[1.1] tracking-[-0.025em]">
            Manifest Dapur
          </h1>
>>>>>>> origin/landing-page
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label htmlFor="manifest-date-picker" className="text-xs font-bold text-[#5C3A2E]">
              Tanggal:
            </label>
            <input
              id="manifest-date-picker"
              type="date"
              value={date}
              onChange={(e) => e.target.value && onChangeDate?.(e.target.value)}
<<<<<<< HEAD
              className="min-h-[44px] px-3 rounded-xl bg-white border border-[#C5D1E0] text-xs font-bold text-[#111827]"
            />
            <span className="text-xs font-semibold text-[#526071]">
              Tetap aktif 100% manual meski AI offline.
=======
              className="min-h-[40px] px-3 rounded-xl bg-white border border-[#D6BC8E] text-xs font-bold text-[#240905]"
            />
            <span className="text-xs font-semibold text-[#5C3A2E]">
              Operasi manual tetap aktif meski layanan AI berhenti.
>>>>>>> origin/landing-page
            </span>
          </div>
        </div>
      </header>

      {/* Session Toggle + Summary */}
<<<<<<< HEAD
      <section className="surface-card p-4 space-y-4" aria-label="Filter sesi manifes">
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#EDF2F8]" role="tablist">
=======
      <section className="surface-card p-4 space-y-4" aria-label="Filter sesi manifest">
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#FFF8EB] border border-[#E8D6B5]" role="tablist">
>>>>>>> origin/landing-page
          {[
            { id: 'morning', label: 'Pagi (< 00:00 H-1)' },
            { id: 'afternoon', label: 'Sore (< 12:00)' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={session === tab.id}
              onClick={() => {
                setSession(tab.id);
                setClusterFilter('ALL');
              }}
              className={`min-h-[44px] px-2 rounded-[10px] text-xs font-extrabold transition-colors ${
                session === tab.id ? 'bg-[#C81D08] text-white shadow-xs' : 'text-[#5C3A2E] hover:text-[#240905]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="p-3 rounded-2xl bg-[#FFF8EB] border border-[#E8D6B5]">
            <p className="text-[11px] font-bold text-[#5C3A2E]">Dimasak</p>
            <p className="text-xl font-extrabold text-[#C81D08] tabular-nums">{scheduledCount}</p>
          </div>
          <div className="p-3 rounded-2xl bg-[#FFF8EB] border border-[#E8D6B5]">
            <p className="text-[11px] font-bold text-[#5C3A2E]">Skip</p>
            <p className="text-xl font-extrabold text-[#92400E] tabular-nums">{skippedCount}</p>
          </div>
          <div className="p-3 rounded-2xl bg-[#FFF8EB] border border-[#E8D6B5]">
            <p className="text-[11px] font-bold text-[#5C3A2E]">Terkirim</p>
            <p className="text-xl font-extrabold text-[#0F766E] tabular-nums">{deliveredCount}</p>
          </div>
        </div>

        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#526071]">
              Rekap per Gedung ({scheduledCount} dimasak)
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
<<<<<<< HEAD
            {clusters.list.map((cluster) => {
              const count = cluster === 'ALL' ? scheduledCount : clusters.counts.get(cluster) || 0;
              return (
                <button
                  key={cluster}
                  type="button"
                  aria-pressed={clusterFilter === cluster}
                  onClick={() => setClusterFilter(cluster)}
                  className={`min-h-[44px] px-3 rounded-full text-xs font-bold border transition-colors tabular-nums ${
                    clusterFilter === cluster
                      ? 'bg-[#141A24] text-white border-[#141A24]'
                      : 'bg-white text-[#374151] border-[#C5D1E0]'
                  }`}
                >
                  {cluster === 'ALL' ? `Semua Gedung (${count})` : `${cluster} · ${count}`}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={scheduledCount === 0}
              onClick={handleCopyManifest}
              className="btn-ghost text-xs"
            >
              <IconCopy className="w-4 h-4" />
              {copied ? 'Tersalin!' : 'Salin Manifes'}
            </button>
            <a
              href={shareWaHref}
              target="_blank"
              rel="noreferrer"
              className="btn-ghost text-xs no-underline"
            >
              <IconWhatsApp className="w-4 h-4 text-[#0F766E]" />
              Kirim ke WA
            </a>
            <button
              type="button"
              disabled={finalizing || scheduledCount === 0}
              onClick={() => setConfirmOpen(true)}
              className="btn-primary-blue text-xs"
            >
              <IconCheckCircle className="w-4 h-4" />
              {finalizing
                ? 'Memfinalisasi...'
                : `Tandai Sesi ${session === 'morning' ? 'Pagi' : 'Sore'} Terkirim`}
            </button>
          </div>
=======
            {clusters.map((cluster) => (
              <button
                key={cluster}
                type="button"
                aria-pressed={clusterFilter === cluster}
                onClick={() => setClusterFilter(cluster)}
                className={`min-h-[40px] px-3 rounded-full text-xs font-bold border transition-colors ${
                  clusterFilter === cluster
                    ? 'bg-[#2B0602] text-[#FCE130] border-[#2B0602]'
                    : 'bg-white text-[#4A281E] border-[#D6BC8E] hover:bg-[#FFF8EB]'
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
            className="btn-primary-brand text-xs"
          >
            <IconCheckCircle className="w-4 h-4" />
            {finalizing ? 'Memfinalisasi...' : `Tandai Sesi ${session === 'lunch' ? 'Siang' : 'Malam'} Terkirim`}
          </button>
>>>>>>> origin/landing-page
        </div>
      </section>

      {/* Grouped by Dorm Cluster */}
      {grouped.length === 0 ? (
        <div className="surface-card p-6 text-center text-sm text-[#5C3A2E]">
          Tidak ada jadwal pengantaran pada sesi dan klaster ini.
        </div>
      ) : (
        <div className="space-y-4">
          {grouped.map(([clusterName, rows]) => (
            <section key={clusterName} className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#5C3A2E]">
                  {clusterName}
                </h2>
                <span className="text-xs font-bold text-[#C81D08] tabular-nums">
                  {rows.filter((r) => r.status === 'SCHEDULED').length} porsi dimasak
                </span>
              </div>

              <ul className="surface-card divide-y divide-[#F3E6CC] list-none m-0 p-0">
                {rows.map((row) => {
                  const badge = STATUS_LABELS[row.status] || STATUS_LABELS.SCHEDULED;
                  return (
                    <li key={row.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <Avatar name={row.full_name} size="md" />
                        <div className="min-w-0">
                          <p className="text-sm font-extrabold text-[#240905] truncate">
                            {row.full_name}
                          </p>
                          <p className="text-xs text-[#5C3A2E]">{row.room_detail}</p>
                          {(row.allergens?.length > 0 || row.dietary_notes) && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              {row.allergens?.map((alg) => (
                                <span
                                  key={alg}
                                  className="px-2 py-0.5 rounded-md bg-[#FEF2F2] text-[#C81D08] text-[11px] font-extrabold"
                                >
                                  Alergi: {alg}
                                </span>
                              ))}
                              {row.dietary_notes && (
                                <span className="text-xs text-[#4A281E] font-medium">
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
                          disabled={updatingId === row.id}
                          value={row.status}
<<<<<<< HEAD
                          onChange={(e) => handleStatusSelect(row.id, e.target.value)}
                          className="min-h-[44px] px-3 rounded-xl border border-[#C5D1E0] bg-white text-xs font-bold text-[#111827]"
=======
                          onChange={(e) => onChangeDeliveryStatus(row.id, e.target.value)}
                          className="min-h-[44px] px-3 rounded-xl border border-[#D6BC8E] bg-white text-xs font-bold text-[#240905]"
>>>>>>> origin/landing-page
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

      <Modal
        open={confirmOpen}
        onClose={() => !finalizing && setConfirmOpen(false)}
        title={`Tandai Sesi ${session === 'morning' ? 'Pagi' : 'Sore'} Terkirim?`}
        subtitle={`Tanggal ${date} · ${scheduledCount} porsi berstatus Dimasak`}
      >
        <div className="space-y-4">
          <p className="text-sm text-[#374151]">
            Semua {scheduledCount} porsi pada sesi ini akan diubah menjadi <strong>Terkirim</strong> dan langganan yang kuotanya habis otomatis ditandai selesai. Aksi ini tidak bisa dibatalkan sekaligus.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={finalizing}
              onClick={() => setConfirmOpen(false)}
              className="btn-ghost"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={finalizing}
              onClick={handleFinalize}
              className="btn-primary-blue text-sm"
            >
              {finalizing ? 'Memfinalisasi...' : 'Ya, Tandai Terkirim'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
