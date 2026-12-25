import React from 'react';
import { Avatar } from '../../../components/Avatar.jsx';
import { DietaryBadges } from '../../../components/DietaryBadges.jsx';
import { DietaryEditor } from '../../../components/DietaryEditor.jsx';
import { Modal } from '../../../components/Modal.jsx';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../components/Select.jsx';
import { IconPencil, IconWhatsApp } from '../../../components/Icons.jsx';
import { DORM_BUILDINGS, formatWibDateTime } from '../../../lib/wib.js';
import { DELIVERY_STATUS_META, formatShortDeliveryDate, waHrefForPhone } from './customerUtils.js';

export function CustomerModals({
  isPreviewMode,
  profileCustomer,
  profileHistory,
  usedPercent,
  onCloseProfile,
  onOpenEdit,
  formModalOpen,
  editingCustomer,
  savingCustomer,
  customerFormError,
  fullName, setFullName,
  phone, setPhone,
  dormCluster, setDormCluster,
  roomDetail, setRoomDetail,
  dietaryNotes, setDietaryNotes,
  allergens, setAllergens,
  onCloseForm,
  onSaveCustomer,
  proof,
  paymentsUnavailable,
  proofError, setProofError,
  onCloseProof,
  approval,
  approvalNeedsManualCheck,
  rejectSubTarget,
  changed,
  busySubId,
  decisionError,
  manualBankChecked, setManualBankChecked,
  reason, setReason,
  allowReupload, setAllowReupload,
  onCloseApproval,
  onCloseReject,
  onApproveSubscription,
  onConfirmRejectSubscription,
}) {
  return (
    <>
      {/* Customer Quota Profile Drawer (W2-14 + Miron User Pick #5) */}
      <Modal
        open={Boolean(profileCustomer)}
        onClose={onCloseProfile}
        title={profileCustomer?.full_name || 'Profil pelanggan'}
        subtitle={profileCustomer?.room_detail || ''}
        footer={profileCustomer && (
          <>
            <button
              type="button"
              onClick={onCloseProfile}
              className="btn-ghost min-h-[44px]"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={() => {
                const targetCust = profileCustomer;
                onCloseProfile();
                onOpenEdit(targetCust);
              }}
              className="btn-primary-blue text-sm min-h-[44px]"
            >
              <IconPencil className="w-4 h-4" />
              Edit Profil
            </button>
          </>
        )}
      >
        {profileCustomer && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar name={profileCustomer.full_name} size="md" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#361413] truncate">
                    {profileCustomer.package_name}
                  </p>
                  <p className="text-xs text-[#755347] tabular-nums truncate">
                    {profileCustomer.phone || 'Nomor WA belum diisi'}
                  </p>
                </div>
              </div>
              {waHrefForPhone(profileCustomer.phone) && (
                <a
                  href={waHrefForPhone(profileCustomer.phone)}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-dark-pill text-xs min-h-[44px] px-3.5 no-underline shrink-0 inline-flex items-center gap-1.5"
                >
                  <IconWhatsApp className="w-4 h-4" />
                  WA
                </a>
              )}
            </div>

            <DietaryBadges
              allergens={profileCustomer.allergens}
              dietaryNotes={profileCustomer.dietary_notes}
            />

            {/* 3-Column Hairline Stat Strip (Miron) */}
            <div className="grid grid-cols-3 divide-x divide-[#e5e5e5] rounded-[12px] border border-[#e5e5e5] bg-[#ffffff] overflow-hidden">
              <div className="p-3 text-center">
                <span className="block text-[11px] font-medium text-[#7c6a60]">Sisa</span>
                <span className="kpi-num block text-2xl font-semibold text-[#821422] mt-0.5">
                  {profileHistory.scheduled}
                </span>
              </div>
              <div className="p-3 text-center">
                <span className="block text-[11px] font-medium text-[#7c6a60]">Terkirim</span>
                <span className="kpi-num block text-2xl font-semibold text-[#241715] mt-0.5">
                  {profileHistory.delivered}
                </span>
              </div>
              <div className="p-3 text-center">
                <span className="block text-[11px] font-medium text-[#7c6a60]">Skip</span>
                <span className="kpi-num block text-2xl font-semibold text-[#8a4b08] mt-0.5">
                  {profileHistory.skipped}
                </span>
              </div>
            </div>

            {/* Segmented Quota Bar (W2-14) */}
            <div className="space-y-2 rounded-2xl border border-[#e5e5e5] bg-white p-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold text-[#563127] tabular-nums">
                  <strong>{profileHistory.used}</strong> dari {profileHistory.total} porsi tercatat terpakai
                </span>
                <span className="kpi-serif text-lg font-bold text-[#361413]">{usedPercent}%</span>
              </div>
              <div
                className="h-3 w-full rounded-full bg-[#e5e5e5] overflow-hidden flex"
                role="progressbar"
                aria-label="Penggunaan kuota porsi"
                aria-valuenow={usedPercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                {profileHistory.delivered > 0 && (
                  <div
                    style={{ width: `${(profileHistory.delivered / profileHistory.total) * 100}%` }}
                    className="h-full bg-[#5a1216]"
                  />
                )}
                {profileHistory.skipped > 0 && (
                  <div
                    style={{ width: `${(profileHistory.skipped / profileHistory.total) * 100}%` }}
                    className="h-full bg-[#d99b26]"
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#755347]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-[#5a1216]" aria-hidden="true" />
                  Terkirim
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-[#d99b26]" aria-hidden="true" />
                  Skip
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-[#e5e5e5]" aria-hidden="true" />
                  Sisa
                </span>
              </div>
            </div>

            {/* Delivery History Feed (Miron) */}
            <div className="space-y-2">
              <p className="panel-heading">Jadwal &amp; Riwayat Terbaru</p>
              {profileHistory.rows.length === 0 ? (
                <p className="text-xs text-[#755347]">Belum ada jadwal pengantaran yang dimuat.</p>
              ) : (
                <ul className="divide-y divide-[#e6e6e6] rounded-2xl border border-[#e5e5e5] bg-white list-none m-0 p-0 max-h-[220px] overflow-y-auto">
                  {profileHistory.rows.map((row) => {
                    const meta = DELIVERY_STATUS_META[row.status] || DELIVERY_STATUS_META.SCHEDULED;
                    return (
                      <li key={row.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#241715] tabular-nums">
                          {formatShortDeliveryDate(row.delivery_date)} · {row.session === 'morning' ? 'Pagi' : 'Sore'}
                        </span>
                        <span className={`inline-flex items-center rounded-[4px] px-2 py-0.5 text-[11px] font-semibold ${meta.cls}`}>
                          {meta.label}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

          </div>
        )}
      </Modal>

      {/* Add / Edit Customer Modal */}
      <Modal
        open={formModalOpen}
        onClose={() => !savingCustomer && onCloseForm()}
        title={editingCustomer ? `Edit ${editingCustomer.full_name}` : 'Daftarkan Pelanggan Baru'}
        subtitle={
          editingCustomer
            ? 'Perbarui data kamar, nomor WhatsApp, dan pantangan alergi.'
            : 'Tambahkan pelanggan WhatsApp secara manual ke direktori dapur.'
        }
        footer={(
          <>
            <button
              type="button"
              disabled={savingCustomer}
              onClick={onCloseForm}
              className="btn-ghost min-h-[44px]"
            >
              Batal
            </button>
            <button
              type="submit"
              form="customer-form"
              disabled={savingCustomer}
              className="btn-primary-blue min-h-[44px]"
            >
              {savingCustomer
                ? 'Menyimpan...'
                : editingCustomer
                  ? 'Simpan Perubahan'
                  : 'Simpan Pelanggan'}
            </button>
          </>
        )}
      >
        <form id="customer-form" onSubmit={onSaveCustomer} className="space-y-3.5">
          <div>
            <label htmlFor="new-cust-name" className="block text-xs font-bold text-[#563127] mb-1">
              Nama Lengkap
            </label>
            <input
              id="new-cust-name"
              type="text"
              required
              placeholder="Nama mahasiswa"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#d6d6d6] text-sm"
            />
          </div>

          <div>
            <label htmlFor="new-cust-phone" className="block text-xs font-bold text-[#563127] mb-1">
              Nomor WhatsApp {!editingCustomer ? '' : '(Opsional)'}
            </label>
            <input
              id="new-cust-phone"
              type="tel"
              required={!editingCustomer}
              placeholder="0812xxxxxxxx"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#d6d6d6] text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="new-cust-cluster" className="block text-xs font-bold text-[#563127] mb-1">
                Gedung / Klaster
              </label>
              <Select value={dormCluster || undefined} onValueChange={setDormCluster}>
                <SelectTrigger id="new-cust-cluster">
                  <SelectValue placeholder="Pilih gedung / klaster" />
                </SelectTrigger>
                <SelectContent>
                  {!DORM_BUILDINGS.includes(dormCluster) && dormCluster && (
                    <SelectItem value={dormCluster}>{dormCluster}</SelectItem>
                  )}
                  {DORM_BUILDINGS.map((b) => (
                    <SelectItem key={b} value={b}>
                      {b}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label htmlFor="new-cust-room" className="block text-xs font-bold text-[#563127] mb-1">
                Lorong / Kamar / Loker
              </label>
              <input
                id="new-cust-room"
                type="text"
                placeholder="Contoh: Lorong 2, Kamar 22, Loker 2"
                value={roomDetail}
                onChange={(e) => setRoomDetail(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#d6d6d6] text-sm"
              />
            </div>
          </div>

          <DietaryEditor
            notes={dietaryNotes}
            allergens={allergens}
            onNotes={setDietaryNotes}
            onAllergens={setAllergens}
          />

          {customerFormError && (
            <div className="p-3 rounded-xl bg-[#fef2f2] border border-[#f5c2be] text-xs font-bold text-[#b42318]" role="alert">
              {customerFormError}
            </div>
          )}
        </form>
      </Modal>

      {/* Proof Modal */}
      <Modal
        open={Boolean(proof) && !paymentsUnavailable}
        onClose={onCloseProof}
        title="Bukti pembayaran"
        subtitle={proof?.customer_name}
      >
        {proof && (
          <div className="space-y-3">
            <p className="text-sm font-bold tabular-nums">
              {proof.reference_code} · Rp{Number(proof.amount_idr ?? proof.price_idr).toLocaleString('id-ID')}
            </p>
            <p className="text-sm text-[#563127]">
              Cocokkan nominal dan waktu transaksi dengan mutasi pembayaran sebelum menyetujui.
            </p>
            {proofError || isPreviewMode ? (
              <p role="alert" className="text-sm text-[#b42318]">
                Gambar tidak tersedia. Tutup dan coba lagi setelah memuat ulang data.
              </p>
            ) : (
              <a
                className="block"
                href={`/api/v1/admin/subscriptions/${proof.id}/proof`}
                target="_blank"
                rel="noreferrer"
              >
                <img
                  className="w-full max-h-[50dvh] object-contain rounded-xl border border-[#e5e5e5]"
                  alt="Bukti pembayaran pelanggan"
                  key={proof.proof_uploaded_at}
                  onError={() => setProofError(true)}
                  src={`/api/v1/admin/subscriptions/${proof.id}/proof`}
                />
                <span className="block text-center mt-2 underline font-semibold text-[#821422]">
                  Buka ukuran penuh
                </span>
              </a>
            )}
          </div>
        )}
      </Modal>

      {/* Approval Confirmation Modal (with manual-bank checkbox guard when proof missing) */}
      <Modal
        open={Boolean(approval)}
        title="Konfirmasi pembayaran"
        onClose={() => !busySubId && onCloseApproval()}
        subtitle={approval?.customer_name}
        footer={approval && (
          <>
            <button
              type="button"
              className="btn-ghost min-h-[44px]"
              disabled={Boolean(busySubId)}
              onClick={onCloseApproval}
            >
              Batal
            </button>
            <button
              type="button"
              className="btn-primary-blue min-h-[44px]"
              disabled={
                Boolean(busySubId || changed || paymentsUnavailable)
                || (approvalNeedsManualCheck && !manualBankChecked)
              }
              onClick={() => onApproveSubscription(approval.id)}
            >
              {busySubId ? 'Menyimpan…' : `Aktifkan ${approval.total_meals} porsi`}
            </button>
          </>
        )}
      >
        {approval && (
          <div className="space-y-4 text-sm">
            <div className="rounded-2xl border border-[#e5e5e5] bg-[#f5f5f5] p-3.5 space-y-1">
              <p className="font-bold text-[#361413]">
                {approval.package_name} · {approval.total_meals} porsi
              </p>
              <p className="kpi-serif text-xl font-bold text-[#821422]">
                Rp{Number(approval.amount_idr ?? approval.price_idr).toLocaleString('id-ID')}
              </p>
            </div>
            <p className="text-[#563127]">
              {!approvalNeedsManualCheck
                ? 'Pastikan pembayaran sudah masuk dan sesuai dengan bukti pelanggan.'
                : 'Belum ada bukti baru untuk diperiksa. Lanjutkan hanya jika mutasi bank sudah dicek secara manual.'}
            </p>
            {approvalNeedsManualCheck && (
              <label className="flex items-start gap-2.5 min-h-[44px] py-2 px-3 rounded-xl border border-[#e0e0e0] bg-[#fef6e4] text-xs font-semibold text-[#8a4b08] cursor-pointer">
                <input
                  type="checkbox"
                  checked={manualBankChecked}
                  disabled={Boolean(busySubId)}
                  onChange={(e) => setManualBankChecked(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#821422] shrink-0"
                />
                <span>Saya sudah cek mutasi bank / pembayaran masuk secara manual</span>
              </label>
            )}
            {changed && <p role="alert" className="text-xs font-bold text-[#b42318]">Data berubah. Tutup dan periksa kembali pengajuan ini.</p>}
            {decisionError && <p role="alert" className="text-xs font-bold text-[#b42318]">{decisionError}</p>}
          </div>
        )}
      </Modal>

      {/* Reject Subscription Confirmation Modal */}
      <Modal
        open={Boolean(rejectSubTarget)}
        onClose={() => !busySubId && onCloseReject()}
        tone="danger"
        title={allowReupload ? 'Minta bukti baru?' : 'Tolak pengajuan langganan?'}
        subtitle={
          rejectSubTarget
            ? `${rejectSubTarget.customer_name}, ${rejectSubTarget.package_name}`
            : ''
        }
        footer={(
          <>
            <button
              type="button"
              disabled={Boolean(busySubId)}
              onClick={onCloseReject}
              className="btn-ghost min-h-[44px]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={Boolean(busySubId || changed || paymentsUnavailable) || (allowReupload && !reason.trim())}
              onClick={onConfirmRejectSubscription}
              className="btn-primary-red text-sm min-h-[44px]"
            >
              {busySubId ? 'Menyimpan…' : allowReupload ? 'Minta bukti baru' : 'Ya, Tolak Pengajuan'}
            </button>
          </>
        )}
      >
        <div className="space-y-4">
          <p className="text-sm text-[#563127]">
            {allowReupload
              ? 'Pesanan tetap terbuka. Pelanggan bisa mengirim bukti baru melalui checkout.'
              : 'Pesanan akan dibatalkan dan tidak ada porsi yang dijadwalkan.'}
          </p>
          {rejectSubTarget?.has_proof && !isPreviewMode && (
            <label className="flex items-center gap-2.5 min-h-[44px] text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={allowReupload}
                disabled={Boolean(busySubId)}
                onChange={(event) => setAllowReupload(event.target.checked)}
                className="w-4 h-4 accent-[#821422]"
              />
              Izinkan unggah ulang
            </label>
          )}
          <label className="block text-sm font-bold text-[#361413]">
            Alasan {allowReupload ? 'untuk pelanggan' : '(opsional)'}
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
              className="mt-2 block w-full rounded-xl border border-[#d6d6d6] p-3 font-normal"
              rows={3}
            />
          </label>
          {changed && <p role="alert" className="text-xs font-bold text-[#b42318]">Data berubah. Tutup dan periksa kembali pengajuan ini.</p>}
          {decisionError && <p role="alert" className="text-xs font-bold text-[#b42318]">{decisionError}</p>}
        </div>
      </Modal>

    </>
  );
}
