import { applyMockReview } from '../data/mockAdminData.js';
import { api, extractApiError, normalizePhone } from '../lib/api.js';
import { actionLabels, resolutions } from '../lib/hitlActions.js';
import { computeStatsFromDeliveries } from '../lib/manifestStats.js';
import { PREVIEW_TODAY_ISO, formatWibDateTime, todayWibIso } from '../lib/wib.js';

function cleanConfigPayload(cfg) {
  if (cfg.bot_faqs) return { bot_faqs: cfg.bot_faqs };
  const payload = {};
  if (typeof cfg.payment_notification_phone === 'string') {
    payload.payment_notification_phone = cfg.payment_notification_phone;
  }
  if (cfg.bot_mode_override) payload.bot_mode_override = cfg.bot_mode_override;
  if (Array.isArray(cfg.bot_schedule)) {
    payload.bot_schedule = cfg.bot_schedule.map(({ id, label, days, start, end, enabled }) => ({
      id,
      label,
      days,
      start,
      end,
      enabled: Boolean(enabled),
    }));
  }
  if (cfg.skip_cutoffs) {
    payload.skip_cutoffs = {
      morning_time: cfg.skip_cutoffs.morning_time,
      morning_day_offset: Number(cfg.skip_cutoffs.morning_day_offset),
      afternoon_time: cfg.skip_cutoffs.afternoon_time,
      afternoon_day_offset: Number(cfg.skip_cutoffs.afternoon_day_offset),
    };
  }
  return payload;
}

export function useAdminActions({
  drafts,
  setDrafts,
  setHeldDrafts,
  customers,
  setCustomers,
  pendingSubs,
  setPendingSubs,
  packages,
  config,
  setConfig,
  setWaQrData,
  setWaUnavailable,
  manifestDeliveries,
  setManifestDeliveries,
  setTodayStats,
  setWeeklyLoad,
  isPreviewMode,
  showToast,
  pushAudit,
  hydrateFromBackend,
  setSelectedDraftId,
}) {
  async function handleApproveDraft(draftId, payload) {
    const targetDraft = drafts.find((d) => d.id === draftId);
    if (!targetDraft) return;
    const cust = customers.find((c) => c.id === targetDraft.customer_id);
    const custName = cust?.full_name || targetDraft.chat_key;

    if (!isPreviewMode) {
      try {
        await api.approveHitlDraft(draftId, payload);
        await hydrateFromBackend();
        setSelectedDraftId(null, { replace: true });
        showToast(`Draf ${custName} disetujui dan tersimpan.`, 'success');
        return;
      } catch (err) {
        if (err?.response?.data?.error?.code === 'DIETARY_CHANGED') {
          await hydrateFromBackend();
          setSelectedDraftId(null, { replace: true });
          showToast('Pantangan berubah. Buka draf untuk meninjau profil terbaru.', 'error');
          return;
        }
        if (err?.response?.data?.error?.code === 'STALE_DRAFT' || err?.response?.data?.error?.code === 'DRAFT_NOT_OPEN') {
          await hydrateFromBackend();
          showToast('Draf berubah. Tinjau ulang pesan terbaru.', 'error');
          throw new Error('Draf berubah. Tinjau ulang pesan terbaru.');
        }
        throw new Error(extractApiError(err, 'Gagal menyetujui draf.'));
      }
    }

    const { actions } = payload.override_payload;
    if (targetDraft.version !== payload.expected_version) throw new Error('Draf berubah. Tinjau ulang pesan terbaru.');
    if (cust) {
      const { rows, profile } = applyMockReview(actions, cust, manifestDeliveries, packages);
      setManifestDeliveries(rows);
      setTodayStats(computeStatsFromDeliveries(rows, PREVIEW_TODAY_ISO));
      setWeeklyLoad(weeks => weeks.map(week => ({
        ...week, days: week.days.map(day => {
          const before = computeStatsFromDeliveries(manifestDeliveries, day.date);
          const after = computeStatsFromDeliveries(rows, day.date);
          const morning = day.morning + after.morning - before.morning;
          const afternoon = day.afternoon + after.afternoon - before.afternoon;
          return { ...day, morning, afternoon, total: morning + afternoon };
        }),
      })));
      setCustomers(prev => prev.map(c => c.id === cust.id ? profile : c));
    }
    setDrafts(prev => prev.filter(d => d.id !== draftId));
    if (targetDraft.owner_takeover) {
      setHeldDrafts?.(prev => [
        { ...targetDraft, status: 'APPROVED', version: targetDraft.version + 1 },
        ...prev.filter(d => d.id !== draftId),
      ]);
    }
    pushAudit(
      targetDraft.ai_action === 'ESCALATE_OWNER' ? 'ESCALATE_RESOLVED' : 'HITL_APPROVE',
      `Tinjauan – ${custName}`,
      actions.map(item => [resolutions[item.urgent_resolution] || actionLabels[item.action], item.note].filter(Boolean).join(' – ')).join(', '),
    );
    setSelectedDraftId(null, { replace: true });
    showToast(`Keputusan untuk ${custName} berhasil disimpan.`, 'success');
  }

  // Refresh after a conflict too: the refused change means this screen is out of date.
  async function saveAndRefresh(request, fallback) {
    try {
      await request();
      await hydrateFromBackend();
    } catch (err) {
      if (err?.response?.status === 409) await hydrateFromBackend();
      const msg = extractApiError(err, fallback);
      showToast(msg, 'error');
      throw new Error(msg);
    }
  }

  async function handleResumeBot(draft) {
    if (!draft?.id) return;
    const cust = customers.find((c) => c.id === draft.customer_id);
    const custName = cust?.full_name || draft.customer_name || draft.chat_key || 'Pelanggan';
    if (!isPreviewMode) {
      await saveAndRefresh(
        () => api.resumeHitlBot(draft.id, {
          expected_version: draft.version,
          last_turn_id: Number(draft.hold_last_turn_id ?? draft.last_turn_id ?? 0),
        }),
        'Gagal mengaktifkan kembali bot.',
      );
    } else {
      setDrafts((prev) => prev.map((d) => (
        d.id === draft.id || d.chat_key === draft.chat_key
          ? {
            ...d,
            owner_takeover: d.id === draft.id ? false : d.owner_takeover,
            chat_held: false,
            version: d.id === draft.id ? d.version + 1 : d.version,
          }
          : d
      )));
      setHeldDrafts?.((prev) => prev.filter((d) => d.id !== draft.id));
      pushAudit('BOT_RESUMED', `Bot Aktif – ${custName}`, 'Jeda bot dilepas secara manual oleh admin.');
    }
    showToast(`Bot kembali aktif untuk ${custName}.`, 'success');
  }

  async function handleRejectDraft(draftId) {
    const targetDraft = drafts.find((d) => d.id === draftId);
    const cust = customers.find((c) => c.id === targetDraft?.customer_id);
    const custName = cust?.full_name || targetDraft?.chat_key || 'Pelanggan';

    if (!isPreviewMode) {
      await saveAndRefresh(() => api.rejectHitlDraft(draftId), 'Gagal menolak draf.');
    } else {
      setDrafts((prev) => prev.filter((d) => d.id !== draftId));
      if (targetDraft?.owner_takeover) {
        setHeldDrafts?.((prev) => [
          { ...targetDraft, status: 'REJECTED', version: targetDraft.version + 1 },
          ...prev.filter((d) => d.id !== draftId),
        ]);
      }
      pushAudit('HITL_REJECT', `Draf Ditolak – ${custName}`, 'Chat diarsipkan tanpa perubahan daftar masak.');
    }
    setSelectedDraftId(null, { replace: true });
    showToast(`Draf ${custName} diarsipkan tanpa mengubah daftar masak.`, 'info');
  }

  async function handleLinkCustomer(draftId, { full_name, phone }) {
    const normalized = normalizePhone(phone);
    if (!isPreviewMode) {
      await saveAndRefresh(() => api.linkHitlCustomer(draftId, { full_name, phone: normalized }), 'Gagal menautkan pelanggan.');
    } else {
      const newId = `cust-${Date.now()}`;
      setCustomers((prev) => [
        {
          id: newId,
          full_name,
          phone: normalized,
          dorm_cluster: 'A1',
          room_detail: 'Belum diisi',
          package_name: 'Belum berlangganan',
          remaining_quota: 0,
          dietary_notes: '',
          allergens: [],
          is_active: true,
        },
        ...prev,
      ]);
      setDrafts((prev) => prev.map((d) => (d.id === draftId ? { ...d, customer_id: newId, version: d.version + 1 } : d)));
    }
    showToast(`Pelanggan ${full_name} berhasil ditautkan.`, 'success');
  }

  async function handleRetryParseDraft(draftId) {
    if (!isPreviewMode) return;
    await new Promise((resolve) => window.setTimeout(resolve, 450));
    setDrafts((prev) =>
      prev.map((d) =>
        d.id === draftId
          ? {
              ...d,
              status: 'DRAFT_PENDING',
              group: 'decision',
              ai_action: 'APPLY_SKIP',
              action_title: 'Skip Sore (Hasil Parse Ulang)',
              summary_line: 'Besok sore skip – Siap ditinjau Admin',
              has_retry: false,
            }
          : d,
      ),
    );
    showToast('Draf berhasil diproses ulang dan dipindahkan ke Draf Menunggu Keputusan.', 'success');
  }

  async function handleUpdateConfig(partialPatch) {
    const prevConfig = config;
    const nextConfig = { ...config, ...partialPatch };
    const recipientChange = 'payment_notification_phone' in partialPatch;
    const faqChange = Boolean(partialPatch.bot_faqs);
    if (isPreviewMode || (!recipientChange && !faqChange)) setConfig(nextConfig);
    if (!isPreviewMode) {
      try {
        const res = await api.updateConfig(cleanConfigPayload(partialPatch));
        if (recipientChange && res.data?.payment_notification_phone !== partialPatch.payment_notification_phone) {
          throw new Error('Nomor penerima belum tersimpan.');
        }
        if (res.data) setConfig((prev) => ({ ...prev, ...res.data }));
      } catch (err) {
        if (!recipientChange && !faqChange) setConfig(prevConfig);
        const msg = extractApiError(err, 'Gagal menyimpan konfigurasi.');
        showToast(msg, 'error');
        throw new Error(msg);
      }
    }
    showToast(recipientChange ? 'Penerima notifikasi pembayaran diperbarui.' : 'Pengaturan operasional bot diperbarui.', 'success');
  }

  async function handleRequestPairCode(phoneRaw) {
    if (!isPreviewMode) {
      try {
        const { data } = await api.requestWaPairCode(phoneRaw);
        if (!data?.code) throw new Error('Kode pairing tidak diterima. Coba lagi.');
        return data.code;
      } catch (err) {
        throw new Error(extractApiError(err, 'Gagal meminta kode pairing WhatsApp.'));
      }
    }
    await new Promise((resolve) => window.setTimeout(resolve, 350));
    return 'NMRM-2026';
  }

  async function handleRefreshWaStatus() {
    if (!isPreviewMode) {
      try {
        const st = await api.getWaStatus();
        const nextStatus = st.data;
        setWaUnavailable(false);
        setConfig((prev) => ({ ...prev, wa_status: nextStatus }));
        if (nextStatus?.status === 'WORKING') {
          setWaQrData(null);
        } else if (nextStatus?.status === 'SCAN_QR_CODE') {
          try {
            const qr = await api.getWaQr();
            setWaQrData(qr.data?.data ? qr.data : null);
          } catch {
            setWaQrData(null);
          }
        } else {
          setWaQrData(null);
        }
        showToast('Status WAHA diperbarui.', 'info');
      } catch (err) {
        setWaQrData(null);
        setWaUnavailable(true);
        showToast(extractApiError(err, 'Status WhatsApp gagal dimuat.'), 'error');
      }
      return;
    }
    setWaQrData(null);
    setConfig((prev) => ({
      ...prev,
      wa_status:
        prev.wa_status?.status === 'WORKING'
          ? { status: 'SCAN_QR_CODE', me_phone: null }
          : { status: 'WORKING', me_phone: '6281200001234' },
    }));
    showToast('Status WAHA diperbarui (simulasi pratinjau).', 'info');
  }

  async function handleRefreshWaQr() {
    if (isPreviewMode) return false;
    try {
      const qr = await api.getWaQr();
      setWaQrData(qr.data?.data ? qr.data : null);
      return Boolean(qr.data?.data);
    } catch {
      setWaQrData(null);
      return false;
    }
  }

  async function handleLogoutWa() {
    if (!isPreviewMode) {
      try {
        const { data } = await api.logoutWa();
        setWaQrData(null);
        setWaUnavailable(false);
        setConfig((prev) => ({ ...prev, wa_status: { status: data?.status || 'STOPPED', me_phone: null } }));
        showToast('Koneksi WhatsApp Dapur diputuskan.', 'info');
      } catch (err) {
        const msg = extractApiError(err, 'Gagal memutuskan koneksi WhatsApp.');
        showToast(msg, 'error');
        throw new Error(msg);
      }
      return;
    }
    setWaQrData(null);
    setConfig((prev) => ({ ...prev, wa_status: { status: 'STOPPED', me_phone: null } }));
    showToast('Koneksi WhatsApp Dapur diputuskan (simulasi).', 'info');
  }

  async function handleChangeDeliveryStatus(deliveryId, status) {
    if (!isPreviewMode) {
      await saveAndRefresh(() => api.updateDeliveryStatus(deliveryId, { status }), 'Gagal mengubah status pengantaran.');
    } else {
      const prevRow = manifestDeliveries.find((r) => r.id === deliveryId);
      setManifestDeliveries((prev) =>
        prev.map((row) => (row.id === deliveryId ? { ...row, status } : row)),
      );
      if (prevRow && prevRow.status !== status) {
        const delta =
          status === 'SCHEDULED' && prevRow.status !== 'SCHEDULED'
            ? 1
            : prevRow.status === 'SCHEDULED' && status !== 'SCHEDULED'
              ? -1
              : 0;
        if (!prevRow.delivery_date || prevRow.delivery_date === PREVIEW_TODAY_ISO) {
          setTodayStats((prev) => ({
            ...prev,
            [prevRow.session]: Math.max(0, prev[prevRow.session] + delta),
            skipsApproved: Math.max(0, prev.skipsApproved + Number(status === 'SKIPPED') - Number(prevRow.status === 'SKIPPED')),
          }));
        }
        pushAudit(
          'ADMIN_MANUAL',
          `Override Manifest – ${prevRow.full_name}`,
          `Status sesi ${prevRow.session === 'morning' ? 'Pagi' : 'Sore'} diubah ke ${status}`,
        );
      }
    }
    showToast(`Status pengantaran diperbarui ke ${status}.`, 'success');
  }

  async function handleFinalizeSession(date, session) {
    if (!isPreviewMode) {
      await saveAndRefresh(() => api.finalizeSession({ date, session }), 'Gagal memfinalisasi sesi.');
    } else {
      setManifestDeliveries((prev) =>
        prev.map((row) =>
          row.session === session &&
          (!row.delivery_date || row.delivery_date === date) &&
          row.status === 'SCHEDULED'
            ? { ...row, status: 'DELIVERED' }
            : row,
        ),
      );
      if (date === PREVIEW_TODAY_ISO) {
        setTodayStats((prev) => ({ ...prev, [session]: 0 }));
      }
      pushAudit(
        'SESSION_FINALIZE',
        `Finalisasi Sesi ${session === 'morning' ? 'Pagi' : 'Sore'}`,
        `Seluruh porsi SCHEDULED pada ${date} ditandai DELIVERED.`,
      );
    }
    showToast(`Sesi ${session === 'morning' ? 'Pagi' : 'Sore'} selesai ditandai terkirim.`, 'success');
  }

  async function handleAddCustomer(newCust) {
    if (!isPreviewMode) {
      await saveAndRefresh(() => api.createCustomer(newCust), 'Gagal menambahkan pelanggan.');
    } else {
      setCustomers((prev) => [
        {
          id: `cust-${Date.now()}`,
          ...newCust,
          phone: normalizePhone(newCust.phone),
          package_name: 'Belum berlangganan',
          remaining_quota: 0,
          is_active: true,
        },
        ...prev,
      ]);
      pushAudit('CUSTOMER_ADD', `Pelanggan Baru – ${newCust.full_name}`, `${newCust.dorm_cluster} – ${newCust.room_detail}`);
    }
    showToast(`Pelanggan ${newCust.full_name} berhasil ditambahkan.`, 'success');
  }

  async function handleEditCustomer(customerId, patch) {
    const payload = {
      ...patch,
      phone: patch.phone ? normalizePhone(patch.phone) : undefined,
    };
    if (!isPreviewMode) {
      await saveAndRefresh(() => api.updateCustomer(customerId, payload), 'Gagal memperbarui data pelanggan.');
    } else {
      setCustomers((prev) =>
        prev.map((c) => (c.id === customerId ? { ...c, ...payload } : c)),
      );
      pushAudit(
        'CUSTOMER_EDIT',
        `Perbarui Pelanggan – ${patch.full_name || customerId}`,
        `${patch.dorm_cluster || ''} ${patch.room_detail || ''}`.trim(),
      );
    }
    showToast(`Data ${patch.full_name || 'pelanggan'} diperbarui.`, 'success');
  }

  async function handleApproveSub(subId) {
    const sub = pendingSubs.find((s) => s.id === subId);
    if (!sub) return;
    if (!isPreviewMode) {
      await saveAndRefresh(() => api.approveSubscription(subId), 'Gagal menyetujui langganan.');
    } else {
      setPendingSubs((prev) => prev.filter((s) => s.id !== subId));
      setCustomers((prev) =>
        prev.map((c) =>
          c.id === sub.customer_id
            ? {
                ...c,
                package_name: sub.package_name,
                remaining_quota: c.remaining_quota + sub.total_meals,
              }
            : c,
        ),
      );
      pushAudit(
        'SUBSCRIPTION',
        `Langganan Diaktifkan – ${sub.customer_name}`,
        `${sub.package_name} (+${sub.total_meals} porsi dijadwalkan)`,
      );
    }
    showToast(`Langganan ${sub.customer_name} aktif (+${sub.total_meals} porsi).`, 'success');
  }

  async function handleRejectSub(subId, decision) {
    const sub = pendingSubs.find((s) => s.id === subId);
    if (!isPreviewMode) {
      await saveAndRefresh(() => api.rejectSubscription(subId, decision), 'Gagal menolak pengajuan langganan.');
    } else {
      setPendingSubs((prev) => prev.filter((s) => s.id !== subId));
      if (sub) {
        pushAudit('SUBSCRIPTION_REJECT', `Pengajuan Ditolak – ${sub.customer_name}`, sub.package_name);
      }
    }
    showToast(decision?.allow_reupload ? 'Pelanggan dapat mengunggah ulang bukti.' : 'Pengajuan langganan ditolak.', 'info');
  }


  return {
    handleApproveDraft,
    handleRejectDraft,
    handleResumeBot,
    handleLinkCustomer,
    handleRetryParseDraft,
    handleUpdateConfig,
    handleRequestPairCode,
    handleRefreshWaStatus,
    handleRefreshWaQr,
    handleLogoutWa,
    handleChangeDeliveryStatus,
    handleFinalizeSession,
    handleAddCustomer,
    handleEditCustomer,
    handleApproveSub,
    handleRejectSub,
  };
}
