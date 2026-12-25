import React from 'react';
import { FileCheck2 } from 'lucide-react';
import { Avatar } from '../../../components/Avatar.jsx';
import { Panel } from '../../../components/Panel.jsx';
import { formatWibDateTime } from '../../../lib/wib.js';
import { waHrefForPhone } from './customerUtils.js';

export function SubscriptionQueuePanel({
  pendingSubs,
  paymentsUnavailable,
  paymentLink,
  proof,
  busySubId,
  onOpenProof,
  onRequestApprove,
  onRequestReject,
  onRetryLoad,
}) {
  return (
        <Panel
          className="cust-enter"
          tone={pendingSubs.length > 0 ? 'danger' : 'default'}
          nested={paymentsUnavailable || pendingSubs.length === 0}
          ariaLabel="Antrean persetujuan langganan"
          title={
            pendingSubs.length > 0
              ? `${pendingSubs.length} Pengajuan Menunggu Verifikasi`
              : 'Verifikasi Langganan'
          }
          toolbar={
            paymentLink && !paymentsUnavailable && !proof ? (
              <p role="status" className="rounded-2xl bg-[#ffffff] border border-[#e5e5e5] p-4 text-sm text-[#563127]">
                Bukti ini sudah diproses atau tidak lagi tersedia dalam antrean.
              </p>
            ) : null
          }
        >
          {paymentsUnavailable ? (
            <div className="cust-empty" role="alert">
              <p className="text-sm text-[#361413]">Pengajuan gagal dimuat. Periksa koneksimu.</p>
              <button className="btn-ghost mt-2 min-h-[44px]" onClick={onRetryLoad}>Coba lagi</button>
            </div>
          ) : pendingSubs.length === 0 ? (
            <div className="cust-empty">
              <p className="kpi-serif text-lg font-bold text-[#361413]">
                Tidak ada pengajuan langganan menunggu
              </p>
              <p className="text-sm text-[#755347] max-w-[46ch]">
                Pengajuan paket baru dari Portal Mahasiswa atau WhatsApp akan muncul di sini.
              </p>
            </div>
          ) : (
            <ul className="cust-sub-grid">
              {[...pendingSubs].sort((a, b) =>
                Number(b.payment_status === 'SUBMITTED') - Number(a.payment_status === 'SUBMITTED'),
              ).map((sub) => {
                const statusBadge = sub.payment_status === 'REJECTED'
                  ? { label: 'Menunggu unggahan ulang', cls: 'bg-[#fef2f2] text-[#b42318] border-[#f5c2be]' }
                  : sub.has_proof
                    ? { label: 'Bukti siap diperiksa', cls: 'bg-[#eef7f1] text-[#2f6849] border-[#c8dfd0]' }
                    : { label: 'Belum ada bukti', cls: 'bg-[#fef6e4] text-[#8a4b08] border-[#e0e0e0]' };

                return (
                  <li key={sub.id} className="cust-sub-card" id={`payment-${sub.id}`}>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${statusBadge.cls}`}>
                        {statusBadge.label}
                      </span>
                      {sub.reference_code && (
                        <span className="text-xs font-semibold text-[#755347] tabular-nums">
                          {sub.reference_code}
                        </span>
                      )}
                    </div>

                    <div className="rounded-xl border border-[#e5e5e5] bg-[#f5f5f5] p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-base font-extrabold text-[#361413] truncate">
                            {sub.customer_name}
                          </p>
                          <p className="text-xs text-[#755347] mt-0.5">
                            {[sub.dorm_cluster, sub.start_date && `Mulai ${sub.start_date}`]
                              .filter(Boolean)
                              .join(' · ') || `Diajukan ${formatWibDateTime(sub.created_at)}`}
                          </p>
                        </div>
                        <p className="kpi-serif text-xl font-bold text-[#821422] shrink-0">
                          Rp{Number(sub.amount_idr ?? sub.price_idr).toLocaleString('id-ID')}
                        </p>
                      </div>

                      <div className="border-t border-dashed border-[#cccccc] pt-2.5 grid grid-cols-2 gap-y-1.5 text-xs">
                        <span className="text-[#755347]">Paket</span>
                        <span className="text-right font-semibold text-[#361413]">{sub.package_name}</span>
                        <span className="text-[#755347]">Jumlah porsi</span>
                        <span className="text-right font-semibold text-[#361413] tabular-nums">{sub.total_meals} porsi</span>
                        <span className="text-[#755347]">Metode</span>
                        <span className="text-right font-semibold text-[#361413]">
                          {sub.payment_method === 'WA_MANUAL' ? 'WhatsApp' : 'QRIS'}
                        </span>
                      </div>

                      {(sub.menu_preference_labels?.length > 0 || sub.customer_note || sub.reject_reason) && (
                        <div className="border-t border-[#e5e5e5] pt-2 space-y-1 text-xs text-[#563127] break-words">
                          {sub.menu_preference_labels?.length > 0 && (
                            <p>Preferensi menu: {sub.menu_preference_labels.join(', ')}</p>
                          )}
                          {sub.customer_note && <p>Catatan: {sub.customer_note}</p>}
                          {sub.reject_reason && <p>Alasan unggah ulang: {sub.reject_reason}</p>}
                        </div>
                      )}

                      {sub.has_proof && (
                        <button
                          type="button"
                          onClick={() => onOpenProof(sub.id)}
                          className="w-full min-h-[42px] mt-1 px-3 rounded-xl border border-[#e5e5e5] bg-[#ffffff] hover:bg-[#f7f7f7] text-xs font-bold text-[#361413] flex items-center justify-between gap-2 transition-colors"
                        >
                          <span className="inline-flex items-center gap-2">
                            <FileCheck2 className="w-4 h-4 text-[#2f6849]" aria-hidden="true" />
                            {sub.payment_status === 'REJECTED' ? 'Lihat bukti sebelumnya' : 'Periksa bukti transfer'}
                          </span>
                          <span className="text-[#821422]">Buka →</span>
                        </button>
                      )}
                      {sub.proof_uploaded_at && (
                        <p className="text-[11px] text-[#755347] tabular-nums">
                          Diunggah {formatWibDateTime(sub.proof_uploaded_at)}
                        </p>
                      )}
                    </div>

                    <div className="cust-sub-actions">
                      <button
                        type="button"
                        disabled={busySubId === sub.id}
                        onClick={() => onRequestApprove(sub)}
                        className="btn-primary-blue text-xs min-h-[44px]"
                      >
                        {busySubId === sub.id
                          ? 'Memproses...'
                          : `Aktifkan ${sub.total_meals} Porsi`}
                      </button>
                      <button
                        type="button"
                        disabled={busySubId === sub.id}
                        onClick={() => onRequestReject(sub)}
                        className="btn-ghost text-xs min-h-[44px] px-4"
                      >
                        Tolak
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
  );
}
