import { isSlotPastCutoff } from './wib.js';

export const actionLabels = {
  APPLY_SKIP: 'Skip makan',
  CANCEL_SKIP: 'Batalkan skip',
  UPDATE_DIETARY: 'Ubah pantangan',
  RENEW_PACKAGE: 'Perpanjang paket',
  QUERY_ONLY: 'Pertanyaan saja',
};
export const resolutions = {
  LOG_ESCALATION_ONLY: 'Catat saja',
  CANCEL_PORTION_ONLY: 'Batalkan porsi',
  COMPENSATE_QUOTA: 'Batalkan dan ganti porsi',
};

export function newAction(action, customer, suggestion = {}) {
  if (action === 'ESCALATE_OWNER') return { action, urgent_resolution: '' };
  if (action === 'UPDATE_DIETARY') return {
    action, allergens: [...(customer?.allergens ?? [])],
    expected_dietary: { allergens: [...(customer?.allergens ?? [])], dietary_notes: customer?.dietary_notes ?? '' },
    dietary_notes: customer?.dietary_notes ?? '',
  };
  if (action === 'RENEW_PACKAGE') return { action, package_id: '' };
  if (action === 'APPLY_SKIP' || action === 'CANCEL_SKIP') return {
    action, target_slots: suggestion.target_slots?.length
      ? suggestion.target_slots.map(({ date, session }) => ({ date, session }))
      : [{ date: '', session: '' }],
  };
  return { action: Object.hasOwn(actionLabels, action) ? action : '' };
}

export function resolveEscalation(urgent_resolution, note = '') {
  const item = { action: 'ESCALATE_OWNER', urgent_resolution, note };
  if (urgent_resolution !== 'LOG_ESCALATION_ONLY') item.target_slots = [{ date: '', session: '' }];
  if (urgent_resolution === 'COMPENSATE_QUOTA') item.compensation_quota = 1;
  return item;
}

export function expandedSlots(item) {
  return (item.target_slots ?? []).flatMap(slot => slot.session === 'both'
    ? ['morning', 'afternoon'].map(session => ({ date: slot.date, session })) : [slot]);
}

export function eligibleMeals(action, deliveries, now) {
  const status = action === 'CANCEL_SKIP' ? 'SKIPPED' : 'SCHEDULED';
  return deliveries.filter(slot => slot.status === status &&
    (action === 'ESCALATE_OWNER' || !isSlotPastCutoff(slot.date, slot.session, now)));
}

export function reviewError(actions, customer, packages, now, deliveries) {
  const seen = new Set();
  for (const item of actions) {
    if (!item.action) return 'Pilih tindakan untuk melanjutkan.';
    if (item.action === 'ESCALATE_OWNER' && !item.urgent_resolution) return 'Pilih cara menangani laporan ini.';
    if (!customer && item.action !== 'QUERY_ONLY' && item.urgent_resolution !== 'LOG_ESCALATION_ONLY') {
      return 'Tautkan pelanggan untuk mengubah data.';
    }
    if (item.action === 'UPDATE_DIETARY') {
      if (item.allergens.length > 50 || item.dietary_notes.length > 2000) return 'Periksa panjang catatan dan jumlah alergi.';
      if (item.dietary_notes === (customer.dietary_notes || '') &&
          JSON.stringify(item.allergens) === JSON.stringify(customer.allergens || [])) return 'Belum ada perubahan pantangan.';
    }
    if (item.action === 'RENEW_PACKAGE' && !packages.some(p => p.id === item.package_id)) return 'Pilih paket aktif.';
    const eligible = deliveries && item.target_slots && eligibleMeals(item.action, deliveries, now);
    if (eligible && !eligible.length) return item.action === 'CANCEL_SKIP'
      ? 'Tidak ada skip yang bisa dibatalkan.' : 'Tidak ada pengiriman yang tersedia.';
    if (item.target_slots?.length === 0) return 'Pilih porsi terlebih dahulu.';
    for (const slot of expandedSlots(item)) {
      if (!slot.date || !slot.session) return 'Pilih tanggal dan sesi untuk setiap porsi.';
      if (eligible && !eligible.some(s => s.date === slot.date && s.session === slot.session)) {
        return 'Porsi tidak tersedia. Periksa kembali pilihan.';
      }
      const key = slot.date + slot.session;
      if (seen.has(key)) return 'Porsi yang sama dipilih dua kali. Periksa tanggal dan sesi.';
      seen.add(key);
      if (item.action !== 'ESCALATE_OWNER' && isSlotPastCutoff(slot.date, slot.session, now)) {
        return 'Batas waktu skip sudah lewat. Hapus atau ubah sesi tersebut.';
      }
    }
  }
  return '';
}

export function quotaChange(actions, packages) {
  return actions.reduce((sum, item) => {
    if (item.action === 'ESCALATE_OWNER' && item.target_slots) return sum - 1 + (item.compensation_quota ?? 0);
    if (item.action === 'RENEW_PACKAGE') return sum + Number(packages.find(p => p.id === item.package_id)?.meals_included ?? 0);
    return sum;
  }, 0);
}

// Only use complete kitchen instructions. Mixed messages and corrections stay manual.
function dietaryPrefill(draft, item) {
  const fragments = (draft.dietary_notes || '').split(/[.!;\n]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
  const notes = [];
  const additions = new Set();
  for (const fragment of fragments) {
    const text = fragment.replace(/^(tolong|mohon) /, '').replace(/ (ya|dong)$/, '');
    if (/^(tanpa (bawang( putih| merah)?|cabai|sambal|santan|gula|garam|pedas)|tidak pedas|jangan pedas|nasi (sedikit|setengah( porsi)?)|pisahkan wadah( saya)?|sambal dipisah)$/.test(text)) {
      notes.push(text[0].toUpperCase() + text.slice(1) + '.');
      continue;
    }
    const match = text.match(/^(?:(?:saya |aku |tambah(?:kan)? )?alergi (?:sama |terhadap |pada )?(.+)|tambah(?:kan)? (.+) ke (?:daftar )?alergi(?: saya)?(?: juga)?)$/);
    if (!match) return item;
    for (const food of (match[1] || match[2]).split(/,\s*(?:dan )?| dan | serta | & /)) {
      if (!draft.allergens?.includes(food)) return item;
      additions.add(food);
    }
  }
  const existing = new Set(item.allergens.map(a => a.toLowerCase()));
  const known = new Set(item.dietary_notes.split(/[.;\n]/).map(s => s.trim().toLowerCase()));
  const extra = [...new Set(notes)].filter(s => !known.has(s.slice(0, -1).toLowerCase()));
  return {
    ...item,
    allergens: [...item.allergens, ...[...additions].filter(a => !existing.has(a))],
    dietary_notes: [item.dietary_notes, ...extra].filter(Boolean).join('\n'),
  };
}

export function initialActions(draft, customer) {
  const primary = newAction(draft.ai_action, customer, draft);
  const dietary = primary.action === 'UPDATE_DIETARY';
  if (!dietary && !draft.dietary_notes && !draft.allergens?.length) return [primary];
  const base = newAction('UPDATE_DIETARY', customer);
  const item = dietaryPrefill(draft, base);
  if (dietary || primary.action === 'QUERY_ONLY') return [item];
  if (item !== base && item.dietary_notes === base.dietary_notes && item.allergens.length === base.allergens.length) {
    return [primary];
  }
  return [primary, item];
}
