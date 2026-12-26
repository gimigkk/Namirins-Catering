import React, { useEffect, useRef, useState } from 'react';
import './ReviewAction.css';
import { Drawer } from '../../../components/Drawer.jsx';
import { Panel } from '../../../components/Panel.jsx';
import { IconChevronRight, IconClose, IconMinus, IconPlus } from '../../../components/Icons.jsx';
import { DietaryEditor } from '../../../components/DietaryEditor.jsx';
import { actionLabels, eligibleMeals, expandedSlots, newAction, resolutions, resolveEscalation } from '../../../lib/hitlActions.js';

const sessions = { morning: 'Pagi', afternoon: 'Sore', both: 'Keduanya' };

export function slotLabel(slot) {
  if (!slot.date) return 'Pilih tanggal';
  return new Date(slot.date).toLocaleDateString('id-ID', {
    timeZone: 'Asia/Jakarta', weekday: 'short', day: 'numeric', month: 'short',
  }) + (slot.session ? ', ' + sessions[slot.session] : '');
}

function describe(item, packages, customer) {
  if (item.target_slots) return [
    ...item.target_slots.map(slotLabel),
    item.compensation_quota && '+' + item.compensation_quota + ' pengganti',
  ].filter(Boolean).join(', ');
  if (item.allergens) {
    const prior = customer?.allergens || [];
    const notes = customer?.dietary_notes || '';
    return [
      notes !== item.dietary_notes && (notes ? notes + ' → ' : '') + ((item.dietary_notes || '').replace(/[.,;\s]+$/, '') || 'Catatan dihapus'),
      ...item.allergens.filter(a => !prior.includes(a)).map(a => 'Alergi: ' + a),
      ...prior.filter(a => !item.allergens.includes(a)).map(a => 'Hapus alergi ' + a),
    ].filter(Boolean).join(', ') || 'Tinjau pesan pelanggan';
  }
  if (item.package_id) return packages.find(p => p.id === item.package_id)?.name;
  if (item.action === 'RENEW_PACKAGE') return 'Pilih paket';
  if (item.action === 'QUERY_ONLY' || item.urgent_resolution) return 'Tanpa perubahan daftar masak';
  return '';
}

export function ReviewAction({ actions, customer, packages, draft, deliveries, now, validate, onChange, busy }) {
  const [editing, setEditing] = useState(null);
  const available = Object.keys(actionLabels).filter(key => key !== 'QUERY_ONLY' && !actions.some(a => a.action === key));
  return (
    <div className="surface-card review-list">
      {actions.map((item, index) => {
        const title = resolutions[item.urgent_resolution] || actionLabels[item.action] ||
          (item.action === 'ESCALATE_OWNER' ? 'Tentukan penanganan' : 'Pilih tindakan');
        const detail = describe(item, packages, customer);
        return (
          <button key={item.action} data-review-index={index} type="button" disabled={busy} onClick={() => setEditing(index)}>
            <span>{title}{detail && <small>{detail}</small>}</span>
            <IconChevronRight className="size-4 shrink-0 text-slate-400" />
          </button>
        );
      })}
      {available.length > 0 && actions.every(a => a.action && a.action !== 'QUERY_ONLY') &&
        <button type="button" disabled={busy} className="review-add" onClick={() => setEditing(actions.length)}>
          <IconPlus className="size-4" /> Tambah tindakan
        </button>}
      {editing !== null && <Editor {...{ actions, customer, packages, draft, deliveries, now, validate }} index={editing}
        close={() => setEditing(null)} save={next => { onChange(next); setEditing(null); }} />}
    </div>
  );
}

function Editor({ actions, index, customer, packages, draft, deliveries, now, validate, close, save }) {
  const menu = useRef(null);
  const original = actions[index];
  const [item, change] = useState(original || {});
  const [choosing, choose] = useState(!original?.action || original.action === 'QUERY_ONLY' ||
    original.urgent_resolution === 'LOG_ESCALATION_ONLY' ||
    (original?.action === 'ESCALATE_OWNER' && !original.urgent_resolution));
  const { action, urgent_resolution, target_slots: slots, compensation_quota: count } = item;
  const urgent = action === 'ESCALATE_OWNER';
  const patch = fields => change({ ...item, ...fields });
  const selected = expandedSlots(item).filter(s => s.date && s.session);
  const pack = packages.find(p => p.id === item.package_id);
  const price = p => 'Rp' + Number(p.price_idr).toLocaleString('id-ID');
  const options = urgent ? resolutions : actionLabels;
  const title = choosing ? (urgent ? 'Penanganan laporan' : original ? 'Pilih tindakan' : 'Tambah tindakan')
    : resolutions[urgent_resolution] || actionLabels[action];
  const batch = actions.slice();
  batch[index] = item;
  const conflict = selected.some(slot => actions.some((other, i) => i !== index &&
    expandedSlots(other).some(s => s.date === slot.date && s.session === slot.session)));
  const error = !choosing && (validate([item]) || (conflict && 'Porsi sudah dipilih di tindakan lain.'));
  const quota = Number(customer?.remaining_quota);
  const delta = urgent ? (count || 0) - 1 : Number(pack?.meals_included || 0);
  const header = (
    <div className="drawer-header modal-header">
      <div className="modal-header-copy">
        <h2 className="modal-title">{title}</h2>
      </div>
      <div className="review-header-actions">
        {!choosing && (
          <details className="review-more" ref={menu}>
            <summary aria-label="Opsi tindakan" className="modal-close-btn">
              <svg width="18" height="18" viewBox="0 0 22 22" fill="currentColor" aria-hidden="true">
                <circle cx="4" cy="11" r="1.8" /><circle cx="11" cy="11" r="1.8" /><circle cx="18" cy="11" r="1.8" />
              </svg>
            </summary>
            <div>
              <button type="button" onClick={() => choose(true)}>
                {urgent ? 'Ganti penanganan' : 'Ganti tindakan'}
              </button>
              {original && !urgent && actions.length > 1 &&
                <button type="button" className="text-red-700" onClick={() => save(actions.filter((_, i) => i !== index))}>
                  Hapus tindakan
                </button>}
            </div>
          </details>
        )}
        <button
          type="button"
          onClick={close}
          aria-label="Batal"
          className="modal-close-btn"
        >
          <IconClose className="w-5 h-5" />
        </button>
      </div>
    </div>
  );

  const footer = choosing ? (
    <button type="button" onClick={close} className="btn-ghost min-h-[44px]">
      Batal
    </button>
  ) : (
    <div className="review-footer-stack">
      {error && !(slots && !selected.length && eligibleMeals(action, deliveries, now).length) &&
        !(action === 'RENEW_PACKAGE' && !pack) && (
          <p role="status" className="text-xs font-semibold text-[#9e1c14] m-0 w-full text-right">
            {error}
          </p>
        )}
      <div className="review-footer-btns">
        <button type="button" onClick={close} className="btn-ghost min-h-[44px]">
          Batal
        </button>
        <button
          className={`${urgent ? 'btn-primary-red' : 'btn-primary-blue'} text-sm min-h-[44px]`}
          type="button"
          disabled={Boolean(error)}
          onClick={() => save(batch)}
        >
          Simpan perubahan
        </button>
      </div>
    </div>
  );

  return (
    <Drawer open onClose={close} view={title} className="modal-panel review-sheet" aria-label={title} onCancel={e => {
        if (!menu.current?.open) return;
        e.preventDefault();
        menu.current.open = false;
        menu.current.querySelector('summary').focus();
      }}
      onPointerDown={e => {
        if (menu.current?.open && !menu.current.contains(e.target)) menu.current.open = false;
      }}
      onKeyDown={e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); }}>
      <Panel
        as="div"
        tone={urgent ? 'danger' : 'default'}
        header={header}
        footer={<div className="modal-footer-row">{footer}</div>}
        bodyPad="none"
        className="modal-shell"
        bodyClassName="modal-body"
      >
        {choosing ? Object.entries(options).filter(([key]) => urgent ||
          (!actions.some((a, i) => i !== index && a.action === key) && (key !== 'QUERY_ONLY' || actions.length === 1 && original)))
          .map(([key, label]) => (
            <button type="button" className="review-option" key={key} onClick={() => {
              if (key === 'LOG_ESCALATION_ONLY' || key === 'QUERY_ONLY') {
                batch[index] = urgent ? resolveEscalation(key) : newAction(key, customer);
                save(batch);
                return;
              }
              if (key !== (urgent ? urgent_resolution : action)) {
                change(urgent ? resolveEscalation(key) : newAction(key, customer));
              }
              choose(false);
            }}>
              <span>{label}{optionHelp[key] && <small>{optionHelp[key]}</small>}</span>
              {key !== 'LOG_ESCALATION_ONLY' && key !== 'QUERY_ONLY' && <IconChevronRight />}
            </button>
          )) : (
          <fieldset className="min-w-0 px-4 py-3 space-y-3 text-sm border-0 m-0" aria-label={title}>
            {slots && <MealPicker {...{ action, selected, deliveries, now, urgent }}
              update={target_slots => patch({ target_slots })} />}
            {count != null && <div className="meal-line">
              <span>Porsi pengganti</span>
              <div className="meal-step">
                <button type="button" aria-label="Kurangi kompensasi" disabled={count <= 1}
                  onClick={() => patch({ compensation_quota: count - 1 })}><IconMinus /></button>
                <strong aria-live="polite">{count}</strong>
                <button type="button" aria-label="Tambah kompensasi" disabled={count >= 10}
                  onClick={() => patch({ compensation_quota: count + 1 })}><IconPlus /></button>
              </div>
            </div>}
            {item.allergens && <DietaryEditor notes={item.dietary_notes} allergens={item.allergens}
              evidence={draft.dietary_notes} suggestions={draft.allergens || []}
              onNotes={dietary_notes => patch({ dietary_notes })} onAllergens={allergens => patch({ allergens })} />}
            {action === 'RENEW_PACKAGE' && <div className="meal-options">
              {packages.map(p => <button key={p.id} type="button" aria-pressed={p.id === item.package_id}
                className="meal-line" onClick={() => patch({ package_id: p.id })}>
                <span>{p.name}<small>{p.meals_included} porsi</small></span>
                <span>{price(p)} {p.id === item.package_id && '✓'}</span>
              </button>)}
              {!packages.length && <p>Tidak ada paket aktif.</p>}
            </div>}
            {customer && (pack || (slots && selected.length > 0 && !error)) &&
              <div className="meal-line meal-impact" aria-live="polite">
                <span>{urgent ? 'Batalkan 1 porsi' : pack ? 'Tambah ' + delta + ' porsi' :
                  selected.length + (action === 'CANCEL_SKIP' ? ' porsi dipulihkan' : ' porsi dipindahkan')}</span>
                <strong>{delta ? 'Kuota ' + quota + ' → ' + (quota + delta) : 'Kuota tetap ' + quota}</strong>
              </div>}
          </fieldset>
        )}
      </Panel>
    </Drawer>
  );
}

const optionHelp = {
  LOG_ESCALATION_ONLY: 'Daftar masak dan kuota tetap.',
  CANCEL_PORTION_ONLY: 'Batalkan satu porsi tanpa pengganti.',
  COMPENSATE_QUOTA: 'Batalkan satu porsi dan tentukan penggantinya.',
  QUERY_ONLY: 'Tutup tanpa mengubah pesanan.',
};

function MealPicker({ action, selected, deliveries, now, urgent, update }) {
  const eligible = eligibleMeals(action, deliveries, now);
  const same = (a, b) => a.date === b.date && a.session === b.session;
  const dates = [...new Set([...eligible, ...selected].map(s => s.date))].sort();
  function toggle(slot) {
    if (selected.some(s => same(s, slot))) update(selected.filter(s => !same(s, slot)));
    else update(urgent ? [slot] : [...selected, slot]);
  }
  const list = useRef(null);
  useEffect(() => {
    const active = list.current.querySelector('[aria-pressed=true]');
    if (active) list.current.scrollTop = active.closest('[role=group]').offsetTop - 54;
  }, []);
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="font-semibold">{urgent ? 'Porsi terdampak' :
          action === 'CANCEL_SKIP' ? 'Porsi yang di-skip' : 'Pilih sesi makan'}</span>
        {dates.length > 3 && <span className="text-xs text-slate-500">{dates.length} hari, gulir ↓</span>}
      </div>
      <div ref={list} className="meal-options relative">
        {dates.map(date => (
          <div key={date} className="meal-line" role="group" aria-label={slotLabel({ date })}>
            <span>{slotLabel({ date })}</span>
            <div className="meal-sessions">
              {['morning', 'afternoon'].map(session => {
                const slot = { date, session };
                const active = selected.some(s => same(s, slot));
                const available = eligible.some(s => same(s, slot));
                return <button key={session} type="button" disabled={(!active && !available) || (!active && !urgent && selected.length >= 100)}
                  aria-pressed={active} onClick={() => toggle(slot)}>
                  {sessions[session]}{active && !available ? ' ×' : ''}
                </button>;
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
