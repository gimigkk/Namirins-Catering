import React from 'react';
import { AddressFields } from '../../components/AddressFields.jsx';
import { DietaryEditor } from '../../components/DietaryEditor.jsx';

export function DeliveryFields({
  idPrefix, fullName, setFullName, address, setAddress, dietaryNotes, setDietaryNotes,
  allergens, setAllergens, nameInputRef, clusterInputRef, customClusterRef, detailInputRef,
  required = false,
}) {
  return (
    <>
      <div>
        <label className="field-label" htmlFor={idPrefix + '-name'}>Nama Lengkap *</label>
        <input id={idPrefix + '-name'} ref={nameInputRef} required autoComplete="name" type="text"
          maxLength={120} pattern=".*\S.*" value={fullName} onChange={e => setFullName(e.target.value)} />
      </div>
      <AddressFields idPrefix={idPrefix} value={address} onChange={setAddress} required={required}
        clusterRef={clusterInputRef} customClusterRef={customClusterRef} detailRef={detailInputRef} />
      <DietaryEditor notes={dietaryNotes} allergens={allergens}
        onNotes={setDietaryNotes} onAllergens={setAllergens} />
    </>
  );
}
