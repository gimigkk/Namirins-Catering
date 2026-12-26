import { api, extractApiError } from '../lib/api.js';
import { nowWibTime, todayWibIso } from '../lib/wib.js';

function nextDeliverySlot(deliveries) {
  // A skipped slot stays occupied, even when it's the last meal in the preview.
  const last = deliveries
    .filter(d => d.status === 'SCHEDULED' || d.status === 'SKIPPED')
    .sort((a, b) => a.delivery_date.localeCompare(b.delivery_date)
      || Number(a.session === 'afternoon') - Number(b.session === 'afternoon')).at(-1);
  if (last.session === 'morning') {
    return { delivery_date: last.delivery_date, session: 'afternoon' };
  }
  const d = new Date(`${last.delivery_date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1); // Skip Sunday (delivery_days 1..6)
  return { delivery_date: d.toISOString().slice(0, 10), session: 'morning' };
}

export function useStudentActions({
  isPreviewMode,
  hydrateStudentDashboard,
  navigate,
  studentData,
  setStudentData,
  setPendingSubs,
}) {
  async function changeSchedule(request, fallback) {
    try {
      await request();
    } catch (err) {
      if (err?.response?.status === 409) await hydrateStudentDashboard().catch(() => {});
      throw new Error(extractApiError(err, fallback));
    }
    await hydrateStudentDashboard().catch(() => {
      throw new Error('Perubahan sudah tersimpan. Muat ulang halaman untuk melihat jadwal terbaru.');
    });
  }

  async function handleStudentSkip(deliveryId) {
    if (!isPreviewMode) {
      return changeSchedule(() => api.createStudentSkip({ delivery_id: deliveryId }), 'Gagal mengajukan skip.');
    }
    setStudentData((prev) => {
      const updated = prev.deliveries.map((d) =>
        d.id === deliveryId ? { ...d, status: 'SKIPPED' } : d,
      );
      const tail = nextDeliverySlot(updated);
      return {
        ...prev,
        deliveries: [
          ...updated,
          { id: Date.now(), delivery_date: tail.delivery_date, session: tail.session, status: 'SCHEDULED' },
        ],
      };
    });
  }

  async function handleStudentCancelSkip(deliveryId) {
    if (!isPreviewMode) {
      return changeSchedule(() => api.cancelStudentSkip(deliveryId), 'Gagal membatalkan skip.');
    }
    setStudentData((prev) => {
      const scheduled = prev.deliveries.filter((d) => d.status === 'SCHEDULED');
      const tail = scheduled[scheduled.length - 1];
      if (!tail || tail.id === deliveryId) return prev;
      return {
        ...prev,
        deliveries: prev.deliveries
          .filter((d) => d.id !== tail.id)
          .map((d) => (d.id === deliveryId ? { ...d, status: 'SCHEDULED' } : d)),
      };
    });
  }

  async function handleStudentStartCheckout(pkg) {
    if (!isPreviewMode) {
      try {
        const res = await api.createStudentSubscription({ package_id: pkg.id });
        const sub = res.data?.subscription;
        if (!sub?.id) throw new Error('Respons server tidak lengkap.');
        await hydrateStudentDashboard().catch(() => {}); // the checkout loads its own data
        navigate(`/order?checkout=${encodeURIComponent(sub.id)}`);
        return;
      } catch (err) {
        const code = err?.response?.data?.error?.code;
        throw Object.assign(new Error(extractApiError(err, 'Gagal membuka halaman checkout.')), { code });
      }
    }
    const existing = (studentData.pending_subscriptions || []).find(
      (item) => item.package_id === pkg.id && (!item.payment_status || item.payment_status === 'UNPAID'),
    );
    if (existing) {
      navigate(`/order?checkout=${encodeURIComponent(existing.id)}`);
      return;
    }
    const id = `sub-req-${Date.now()}`;
    const refCode = `NMR-${todayWibIso().replaceAll('-', '')}-PRV${String(Date.now()).slice(-1)}`;
    const nextPending = {
      id,
      customer_id: studentData.profile.id,
      customer_name: studentData.profile.full_name,
      dorm_cluster: studentData.profile.dorm_cluster,
      package_id: pkg.id,
      package_code: pkg.code,
      package_name: pkg.name,
      total_meals: pkg.meals_included,
      amount_idr: pkg.price_idr,
      price_idr: pkg.price_idr,
      reference_code: refCode,
      payment_method: 'QRIS',
      payment_status: 'UNPAID',
      has_proof: false,
      customer_note: '',
      status: 'PENDING_PAYMENT',
      start_date: todayWibIso(),
      created_at: `Hari ini ${nowWibTime()} WIB`,
    };
    setStudentData((prev) => ({
      ...prev,
      pending_subscriptions: [nextPending, ...(prev.pending_subscriptions || [])],
    }));
    setPendingSubs((prev) => [nextPending, ...prev]);
    navigate(`/order?checkout=${encodeURIComponent(id)}`);
  }

  function handlePreviewCheckoutUpdate(updated) {
    setStudentData((prev) => ({
      ...prev,
      pending_subscriptions: (prev.pending_subscriptions || []).map((row) =>
        row.id === updated.id ? { ...row, ...updated } : row,
      ),
    }));
    setPendingSubs((prev) => prev.map((row) => (row.id === updated.id ? { ...row, ...updated } : row)));
  }

  async function handleCancelOrder(subId) {
    if (!isPreviewMode) await api.cancelStudentSubscription(subId);
    // Remove the confirmed cancellation even if the dashboard refresh fails.
    setStudentData((prev) => ({
      ...prev,
      pending_subscriptions: (prev.pending_subscriptions || []).filter((row) => row.id !== subId),
    }));
    setPendingSubs((prev) => prev.filter((row) => row.id !== subId));
    if (!isPreviewMode) await hydrateStudentDashboard().catch(() => {});
  }

  async function handleStudentProfileUpdate(patch) {
    if (!isPreviewMode) {
      try {
        const { data } = await api.updateStudentProfile(patch);
        setStudentData((prev) => ({ ...prev, profile: data.profile }));
        return;
      } catch (err) {
        throw new Error(extractApiError(err, 'Gagal memperbarui profil.'));
      }
    }
    setStudentData((prev) => ({
      ...prev,
      profile: { ...prev.profile, ...patch },
    }));
  }

  return {
    handleStudentSkip,
    handleStudentCancelSkip,
    handleStudentStartCheckout,
    handlePreviewCheckoutUpdate,
    handleCancelOrder,
    handleStudentProfileUpdate,
  };
}
