import React, { useState } from 'react';
import { IconPencil } from './Icons.jsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './Select.jsx';
import { CANONICAL_ALLERGENS } from '../data/previewData.js';

export function DietaryEditor({ notes, allergens, onNotes, onAllergens, evidence, suggestions = [] }) {
  const [removing, setRemoving] = useState(null);
  const [custom, setCustom] = useState(null);
  const recorded = new Set(allergens.map(name => name.toLowerCase()));
  const options = [...new Set([...CANONICAL_ALLERGENS, ...suggestions])]
    .filter(name => !recorded.has(name.toLowerCase()));
  const label = custom?.text.trim().toLowerCase();
  const duplicate = label && recorded.has(label);

  function select(value, index) {
    setRemoving(null);
    if (value === '__custom__') {
      setCustom({ index, text: '' });
      return;
    }
    if (!value || recorded.has(value.toLowerCase())) return;
    onAllergens(index === undefined ? [...allergens, value] : allergens.map((a, i) => i === index ? value : a));
    setCustom(null);
  }

  function picker(index) {
    const editing = index !== undefined;
    const menuItems = (
      <>
        {options.map((name) => (
          <SelectItem key={name} value={name}>
            {name[0].toUpperCase() + name.slice(1)}
          </SelectItem>
        ))}
        <SelectItem value="__custom__">Lainnya…</SelectItem>
      </>
    );

    if (editing) {
      return (
        <Select value="" onValueChange={(v) => select(v, index)}>
          <SelectTrigger
            aria-label={'Edit alergi ' + allergens[index]}
            className="!w-11 !h-11 !min-h-11 !p-0 !border-0 !bg-transparent !shadow-none !justify-center text-[#871a26] rounded-lg hover:!bg-black/5 [&_.ui-select-value]:!flex-none [&_.ui-select-chevron]:hidden"
          >
            <IconPencil className="size-[18px]" />
          </SelectTrigger>
          <SelectContent align="end" className="min-w-[160px]">
            {menuItems}
          </SelectContent>
        </Select>
      );
    }

    return (
      <div className="mt-2">
        <Select value="" onValueChange={(v) => select(v, undefined)}>
          <SelectTrigger
            aria-label="Tambah alergi"
            className="w-full min-h-12 text-[#871a26] font-medium [&_[data-placeholder]]:text-[#871a26]"
          >
            <SelectValue placeholder="+ Tambah alergi" />
          </SelectTrigger>
          <SelectContent>{menuItems}</SelectContent>
        </Select>
      </div>
    );
  }

  return (
    <div className="space-y-3 text-sm text-left">
      {evidence && <blockquote className="bg-slate-50 rounded-xl px-3 py-2 text-slate-700">
        <div className="text-xs mb-1 text-slate-500">Pesan pelanggan</div>
        <p className="whitespace-pre-line max-h-28 overflow-auto">{evidence}</p>
      </blockquote>}
      <label className="block font-semibold">Catatan untuk dapur
        <textarea rows={2} maxLength={2000} value={notes} onChange={e => onNotes(e.target.value)}
          placeholder="Contoh: Tanpa bawang, nasi setengah porsi"
          className="block mt-2 w-full rounded-xl border border-slate-200 p-3 text-base font-normal" />
      </label>
      <div>
        <p className="font-semibold">Alergi pelanggan</p>
        {allergens.map((name, index) => (
          <div key={name} className={`flex items-center gap-2 ${index ? 'border-t border-slate-100' : ''}`}>
            <span className="flex-1 min-w-0 break-words capitalize">{name}</span>
            {removing === name ? <>
              <button type="button" className="min-h-11" onClick={() => setRemoving(null)}>Batal</button>
              <button type="button" className="min-h-11 text-red-700" onClick={() => {
                onAllergens(allergens.filter(a => a !== name)); setRemoving(null);
              }}>Ya, hapus</button>
            </> : <div className="flex items-center">
              {picker(index)}
              <button type="button" className="grid size-11 place-items-center rounded-lg text-red-700" aria-label={'Hapus ' + name}
                onClick={() => { setCustom(null); setRemoving(name); }}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7" />
                </svg>
              </button>
            </div>}
          </div>
        ))}
        {custom ? <div className="mt-2">
          <label className="block text-slate-600">
            {custom.index === undefined ? 'Alergi lainnya' : 'Ganti alergi ' + allergens[custom.index] + ' dengan'}
            <input autoFocus maxLength={64} value={custom.text} placeholder="Nama bahan"
              className="mt-1 rounded-xl border border-slate-200 w-full p-3 text-base"
              onChange={e => setCustom({ ...custom, text: e.target.value })}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); select(label, custom.index); } }} />
          </label>
          {duplicate && <p role="status">Alergi sudah ada.</p>}
          <div className="flex justify-end gap-5">
            <button type="button" className="min-h-11" onClick={() => setCustom(null)}>Batal</button>
            <button type="button" disabled={!label || duplicate} className="min-h-11 text-[#871a26] disabled:opacity-40"
              onClick={() => select(label, custom.index)}>{custom.index === undefined ? 'Tambah' : 'Ganti'}</button>
          </div>
        </div> : picker()}
      </div>
    </div>
  );
}
