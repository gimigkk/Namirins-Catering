import React, { useEffect, useRef, useState } from 'react';
import { extractApiError } from '../../lib/api.js';
import { Panel } from '../../components/Panel.jsx';
import { DietaryBadges } from '../../components/DietaryBadges.jsx';
import { isAddressComplete, parseAddressState, serializeAddressState } from '../../components/AddressFields.jsx';
import { MenuScheduleNotice } from '../../components/MenuPreferencePicker.jsx';
import { DeliveryFields } from './DeliveryFields.jsx';

export function useDeliveryDetails(checkout, setCheckout, onSaveProfile, setFeedback) {
  const [fullName, setFullName] = useState(checkout.customer_name || '');
  const [address, setAddress] = useState(() => parseAddressState(checkout));
  const [dietaryNotes, setDietaryNotes] = useState(checkout.customer_dietary_notes || '');
  const [allergens, setAllergens] = useState(checkout.customer_allergens || []);
  const [editing, setEditing] = useState(() => !isAddressComplete(checkout) || !fullName.trim());
  const [savingDetails, setSavingDetails] = useState(false);
  const [detailsSavedAt, setDetailsSavedAt] = useState('');
  const nameInputRef = useRef(null);
  const clusterInputRef = useRef(null);
  const customClusterRef = useRef(null);
  const detailInputRef = useRef(null);

  function buildProfilePatch() {
    const serialized = serializeAddressState(address);
    return {
      full_name: fullName.trim(),
      dorm_cluster: serialized.dorm_cluster,
      room_detail: serialized.room_detail,
      dietary_notes: dietaryNotes.trim(),
      allergens,
    };
  }

  function validateDetails(patch) {
    if (!patch.full_name) {
      nameInputRef.current?.focus();
      setFeedback({ text: 'Nama lengkap wajib diisi.', error: true });
      return false;
    }
    if (!isAddressComplete(patch)) {
      if (!address.clusterChoice) clusterInputRef.current?.focus();
      else if (address.clusterChoice === '__OTHER__' && !address.customCluster.trim()) customClusterRef.current?.focus();
      else detailInputRef.current?.focus();
      setFeedback({
        text: 'Lengkapi klaster pengantaran dan detail lokasi / alamat lengkap sebelum mengirim bukti bayar.',
        error: true,
      });
      return false;
    }
    return true;
  }

  function hasProfileChanges(patch) {
    if (!checkout) return true;
    const prevAllergens = Array.isArray(checkout.customer_allergens) ? checkout.customer_allergens : [];
    return (
      patch.full_name !== (checkout.customer_name || '')
      || patch.dorm_cluster !== (checkout.dorm_cluster || '')
      || patch.room_detail !== (checkout.room_detail || '')
      || patch.dietary_notes !== (checkout.customer_dietary_notes || '')
      || JSON.stringify(patch.allergens) !== JSON.stringify(prevAllergens)
    );
  }

  async function saveDetailsIfNeeded(patch, { forceFeedback = false } = {}) {
    if (!hasProfileChanges(patch)) {
      if (forceFeedback) setFeedback({ text: 'Detail pengantaran sudah tersimpan.', error: false });
      return true;
    }
    setSavingDetails(true);
    try {
      await onSaveProfile?.(patch);
      setCheckout((prev) => (prev ? {
        ...prev,
        customer_name: patch.full_name,
        dorm_cluster: patch.dorm_cluster,
        room_detail: patch.room_detail,
        customer_dietary_notes: patch.dietary_notes,
        customer_allergens: patch.allergens,
      } : prev));
      setDetailsSavedAt(new Date().toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Jakarta',
      }));
      if (forceFeedback) {
        setFeedback({ text: 'Detail pengantaran & catatan dapur berhasil disimpan.', error: false });
      }
      return true;
    } catch (err) {
      setFeedback({ text: extractApiError(err, 'Gagal menyimpan detail pengantaran.'), error: true });
      return false;
    } finally {
      setSavingDetails(false);
    }
  }

  async function handleSaveDetails() {
    setFeedback(null);
    const patch = buildProfilePatch();
    if (!validateDetails(patch)) return;
    if (await saveDetailsIfNeeded(patch, { forceFeedback: true })) setEditing(false);
  }

  return {
    fields: { fullName, setFullName, address, setAddress, dietaryNotes, setDietaryNotes,
      allergens, setAllergens, nameInputRef, clusterInputRef, customClusterRef, detailInputRef },
    addressReady: isAddressComplete(serializeAddressState(address)),
    editing, setEditing, savingDetails, detailsSavedAt, handleSaveDetails,
    buildProfilePatch, validateDetails, saveDetailsIfNeeded,
  };
}

export function DeliveryPanel({ details, data, busy }) {
  const { editing, setEditing, fields, savingDetails, detailsSavedAt, handleSaveDetails } = details;
  const { fullName, address, allergens, dietaryNotes } = fields;
  const { dorm_cluster, room_detail } = serializeAddressState(address);
  const editRef = useRef(null);
  const wasEditing = useRef(editing);
  useEffect(() => {
    if (wasEditing.current !== editing) {
      const target = editing ? fields.nameInputRef : editRef;
      target.current?.focus();
      wasEditing.current = editing;
    }
  }, [editing, fields.nameInputRef]);

  return (
    <Panel title="Pengantaran & dapur" bodyPad="sm"
      meta={detailsSavedAt && !editing ? 'Tersimpan ' + detailsSavedAt : null}>
      {!editing && (
        <div className="order-line">
          <div>
            <strong>{fullName}</strong>
            <p>{!room_detail.startsWith(dorm_cluster + ' / ') && dorm_cluster + ' · '}{room_detail}</p>
            <DietaryBadges allergens={allergens} dietaryNotes={dietaryNotes} />
          </div>
          <button ref={editRef} type="button" className="student-link" disabled={busy} onClick={() => setEditing(true)}>
            Ubah
          </button>
        </div>
      )}
      {editing && (
        <fieldset disabled={busy} className="student-fields">
          <DeliveryFields idPrefix="chk" required {...fields} />
          <p>Perubahan juga disimpan ke profil dan catatan dapur.</p>
          <button type="button" disabled={busy} className="btn-ghost" onClick={handleSaveDetails}>
            {savingDetails ? 'Menyimpan…' : 'Simpan Detail'}
          </button>
        </fieldset>
      )}
      <MenuScheduleNotice options={data.menu_options} todayMenu={data.today_menu} />
    </Panel>
  );
}
