import React, { useMemo, useRef, useState } from 'react';
import { ImagePlus, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Panel } from '../../../components/Panel.jsx';
import { Modal } from '../../../components/Modal.jsx';
import { MenuThumb } from '../../../components/MenuThumb.jsx';
import { SegmentedControl } from '../../../components/SegmentedControl.jsx';
import { photo } from '../../../lib/foodAssets';
import { compressPaymentProof } from '../../../lib/imageCompress.js';
import { CANONICAL_ALLERGENS } from '../../../data/previewData.js';
import './MenuCatalogTab.css';

const DEFAULT_CATEGORIES = ['Bento', 'Rice Bowl', 'Bento & Bowl', 'Lainnya'];

function sameList(a, b) {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((v) => setA.has(v));
}

export function MenuItemModal({
  open,
  item,
  onClose,
  onSave,
  onUploadPhoto,
  onDeletePhoto,
}) {
  const isEdit = Boolean(item?.id);
  const [name, setName] = useState(item?.name || '');
  const [category, setCategory] = useState(item?.category || 'Bento');
  const [description, setDescription] = useState(item?.description || '');
  const [allergens, setAllergens] = useState(item?.allergens || []);
  const [noAllergens, setNoAllergens] = useState(Boolean(item?.id && !(item?.allergens?.length)));
  const [customOpen, setCustomOpen] = useState(false);
  const [customAllergen, setCustomAllergen] = useState('');
  const [pendingPhoto, setPendingPhoto] = useState(null); // { blob, mime, previewUrl }
  const [removePhoto, setRemovePhoto] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [shake, setShake] = useState(false);
  const nameRef = useRef(null);
  const descRef = useRef(null);
  const customRef = useRef(null);
  const fileRef = useRef(null);

  React.useEffect(() => {
    if (!open) return;
    const initAllergens = Array.isArray(item?.allergens) ? item.allergens : [];
    setName(item?.name || '');
    setCategory(item?.category || 'Bento');
    setDescription(item?.description || '');
    setAllergens(initAllergens);
    setNoAllergens(Boolean(item?.id && initAllergens.length === 0));
    setCustomOpen(false);
    setCustomAllergen('');
    setPendingPhoto(null);
    setRemovePhoto(false);
    setDragOver(false);
    setError('');
    setShake(false);
  }, [open, item]);

  React.useEffect(() => {
    return () => {
      if (pendingPhoto?.previewUrl) URL.revokeObjectURL(pendingPhoto.previewUrl);
    };
  }, [pendingPhoto]);

  const categoryChoices = useMemo(() => {
    if (category && !DEFAULT_CATEGORIES.includes(category)) return [...DEFAULT_CATEGORIES, category];
    return DEFAULT_CATEGORIES;
  }, [category]);

  const allergenChoices = useMemo(() => {
    const merged = new Set(CANONICAL_ALLERGENS);
    for (const a of allergens) merged.add(a);
    return Array.from(merged);
  }, [allergens]);

  const allergenConfirmed = noAllergens || allergens.length > 0;
  const formValid = name.trim().length >= 2 && description.trim().length > 0 && allergenConfirmed;

  const isDirty = useMemo(() => {
    if (!isEdit) return formValid || Boolean(pendingPhoto);
    return (
      name.trim() !== (item?.name || '').trim()
      || category !== (item?.category || 'Bento')
      || description.trim() !== (item?.description || '').trim()
      || !sameList(allergens, Array.isArray(item?.allergens) ? item.allergens : [])
      || Boolean(pendingPhoto)
      || removePhoto
    );
  }, [isEdit, formValid, item, name, category, description, allergens, pendingPhoto, removePhoto]);

  async function processFile(file) {
    if (!file) return;
    setError('');
    try {
      const compressed = await compressPaymentProof(file);
      const previewUrl = URL.createObjectURL(compressed.blob);
      setPendingPhoto({ blob: compressed.blob, mime: compressed.mime, previewUrl });
      setRemovePhoto(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membaca foto.');
    }
  }

  function toggleAllergen(value) {
    setNoAllergens(false);
    setError('');
    setAllergens((prev) => (prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]));
  }

  function toggleNoAllergens() {
    setError('');
    setNoAllergens((prev) => {
      const next = !prev;
      if (next) {
        setAllergens([]);
        setCustomOpen(false);
        setCustomAllergen('');
      }
      return next;
    });
  }

  function addCustomAllergen() {
    const cleaned = customAllergen.trim().toLowerCase();
    if (!cleaned) return;
    if (cleaned.length > 40) {
      setError('Nama alergen maksimal 40 karakter.');
      return;
    }
    setNoAllergens(false);
    setAllergens((prev) => (prev.includes(cleaned) ? prev : [...prev, cleaned]));
    setCustomAllergen('');
    setCustomOpen(false);
    setError('');
  }

  function triggerShake(msg, targetRef) {
    setError(msg);
    setShake(true);
    targetRef?.current?.focus();
    window.setTimeout(() => setShake(false), 320);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = name.trim();
    const trimmedDesc = description.trim();
    if (trimmed.length < 2) {
      triggerShake('Nama menu minimal 2 karakter.', nameRef);
      return;
    }
    if (!trimmedDesc) {
      triggerShake('Isi deskripsi menu, atau ketik "-" bila tidak ada.', descRef);
      return;
    }
    if (!allergenConfirmed) {
      triggerShake('Pilih alergen yang ada, atau tekan "Tidak ada (-)".', null);
      return;
    }
    setSaving(true);
    setError('');
    try {
      const saved = await onSave({
        id: item?.id ?? null,
        name: trimmed,
        category: category.trim() || 'Bento',
        description: trimmedDesc,
        allergens: noAllergens ? [] : allergens,
      });
      if (saved?.id) {
        if (pendingPhoto) {
          await onUploadPhoto(saved.id, pendingPhoto.blob, pendingPhoto.mime);
        } else if (removePhoto && item?.has_photo) {
          await onDeletePhoto(saved.id);
        }
      }
      onClose(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan menu. Coba lagi.');
    } finally {
      setSaving(false);
    }
  }

  const customSrc = pendingPhoto?.previewUrl || (!removePhoto ? item?.photo_url : null);
  const fallbackSlot = !customSrc ? (item?.default_photo_slot || null) : null;
  const hasVisiblePhoto = Boolean(customSrc || fallbackSlot);
  const canDeleteCustom = Boolean(pendingPhoto || (item?.has_photo && !removePhoto));
  const submitMuted = saving || !formValid || (isEdit && !isDirty);

  return (
    <Modal
      open={open}
      onClose={() => onClose(null)}
      title={isEdit ? 'Ubah Menu' : 'Tambah Menu Baru'}
      footer={(
        <button
          type="submit"
          form="menu-item-form"
          className={`btn-primary-blue text-sm w-full min-h-[44px] ${submitMuted ? 'menu-save-muted' : ''} ${shake ? 'menu-form-shake' : ''}`}
          aria-disabled={submitMuted ? 'true' : undefined}
        >
          {saving ? 'Menyimpan…' : isEdit ? 'Simpan Menu' : 'Tambah Menu'}
        </button>
      )}
    >
        <form id="menu-item-form" onSubmit={handleSubmit} className="menu-form-stack">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              processFile(file);
            }}
          />

          <div
            role="button"
            tabIndex={0}
            className="menu-photo-drop"
            data-has-photo={hasVisiblePhoto ? 'true' : undefined}
            data-drag={dragOver ? 'true' : undefined}
            aria-label={hasVisiblePhoto ? 'Ganti foto menu' : 'Unggah foto menu'}
            onClick={() => fileRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileRef.current?.click();
              }
            }}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              processFile(e.dataTransfer?.files?.[0]);
            }}
          >
            {customSrc ? (
              <img src={customSrc} alt="" />
            ) : fallbackSlot ? (
              <img {...photo(fallbackSlot, '460px')} alt="" />
            ) : (
              <div className="menu-photo-empty">
                <ImagePlus className="w-6 h-6 text-[#7b1e2b]" aria-hidden="true" />
                <strong>Unggah foto menu</strong>
                <span>Opsional · JPG, PNG, WebP (maks 3 MB)</span>
              </div>
            )}
            {hasVisiblePhoto && (
              <>
                <div className="menu-photo-scrim" aria-hidden="true" />
                <div className="menu-photo-bar">
                  {canDeleteCustom && (
                    <button
                      type="button"
                      aria-label="Hapus foto kustom"
                      className="menu-photo-pill menu-photo-pill-danger"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (pendingPhoto) setPendingPhoto(null);
                        else setRemovePhoto(true);
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                  <span className="menu-photo-pill">
                    <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" /> Ganti foto
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="menu-form-field">
            <label htmlFor="menu-name-input" className="menu-form-label">Nama Menu</label>
            <input
              ref={nameRef}
              id="menu-name-input"
              type="text"
              value={name}
              maxLength={120}
              placeholder="Contoh: Chicken Katsu Saus Mentai"
              onChange={(e) => { setName(e.target.value); setError(''); }}
              className="menu-form-input"
            />
          </div>

          <div className="menu-form-field">
            <span className="menu-form-label">Kategori</span>
            <div className="menu-pill-row" role="group" aria-label="Pilih kategori menu">
              {categoryChoices.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className="menu-opt-pill"
                  aria-pressed={category === cat}
                  onClick={() => setCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="menu-form-field">
            <label htmlFor="menu-desc-input" className="menu-form-label">
              Deskripsi <span className="menu-form-label-opt">(ketik &ldquo;-&rdquo; bila tidak ada)</span>
            </label>
            <textarea
              ref={descRef}
              id="menu-desc-input"
              rows={2}
              value={description}
              maxLength={280}
              placeholder="Lauk, sayur, dan keterangan kemasan — atau ketik -"
              onChange={(e) => { setDescription(e.target.value); setError(''); }}
              className="menu-form-textarea"
            />
          </div>

          <div className="menu-form-field">
            <span className="menu-form-label">
              Alergen{' '}
              <span className="menu-form-label-opt">
                ({noAllergens ? 'tidak ada' : allergens.length ? `${allergens.length} dipilih` : 'wajib pilih atau -'})
              </span>
            </span>
            <div className="menu-pill-row" role="group" aria-label="Pilih alergen menu">
              <button
                type="button"
                data-tone="none"
                className="menu-opt-pill"
                aria-pressed={noAllergens}
                onClick={toggleNoAllergens}
              >
                Tidak ada (-)
              </button>
              {allergenChoices.map((alg) => (
                <button
                  key={alg}
                  type="button"
                  data-tone="allergen"
                  className="menu-opt-pill capitalize"
                  aria-pressed={allergens.includes(alg)}
                  onClick={() => toggleAllergen(alg)}
                >
                  {alg}
                </button>
              ))}
              <button
                type="button"
                data-tone="add"
                className="menu-opt-pill"
                onClick={() => {
                  setCustomOpen((prev) => !prev);
                  window.setTimeout(() => customRef.current?.focus(), 0);
                }}
              >
                + Lainnya
              </button>
            </div>
            {customOpen && (
              <div className="menu-custom-allergen-row">
                <input
                  ref={customRef}
                  type="text"
                  value={customAllergen}
                  maxLength={40}
                  placeholder="Ketik alergen kustom (mis. wijen)"
                  aria-label="Alergen kustom"
                  onChange={(e) => setCustomAllergen(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomAllergen();
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn-ghost text-xs min-h-[40px] px-3 shrink-0"
                  onClick={addCustomAllergen}
                >
                  Tambah
                </button>
              </div>
            )}
          </div>

          {error && <p role="alert" className="text-xs font-bold text-[#b42318]">{error}</p>}
        </form>
      </Modal>
  );
}

export function MenuCatalogTab({
  items,
  loading,
  error,
  onRetry,
  onSaveItem,
  onUploadPhoto,
  onDeletePhoto,
  onToggleArchive,
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('ALL');
  const [togglingId, setTogglingId] = useState(null);
  const [modalItem, setModalItem] = useState(null); // null=closed, {}=create, item=edit

  const categories = useMemo(() => {
    const set = new Set();
    for (const item of items) {
      if (item.category) set.add(item.category);
    }
    return ['ALL', ...Array.from(set)];
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((item) => {
        if (category !== 'ALL' && item.category !== category) return false;
        if (q && !`${item.name} ${item.category} ${item.description}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => Number(b.is_active !== false) - Number(a.is_active !== false) || a.name.localeCompare(b.name, 'id'));
  }, [items, query, category]);

  const categoryOptions = useMemo(
    () => categories.map((cat) => ({ id: cat, label: cat === 'ALL' ? 'Semua' : cat })),
    [categories],
  );

  async function handleToggleActive(item) {
    if (!onToggleArchive || togglingId) return;
    setTogglingId(item.id);
    try {
      await onToggleArchive(item, item.is_active === false);
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div className="flex flex-col gap-[var(--panel-gap)]">
      <Panel nested={false} bodyPad="sm" className="manifest-enter">
        <div className="menu-catalog-panel-body">
          <div className="menu-catalog-toolbar">
          <div className="menu-catalog-search">
            <Search className="w-4 h-4" aria-hidden="true" />
            <input
              type="search"
              value={query}
              placeholder="Cari nama menu…"
              aria-label="Cari katalog menu"
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn-primary-blue menu-catalog-add-btn"
            aria-label="Tambah menu baru"
            onClick={() => setModalItem({})}
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Tambah</span>
            <span className="hidden sm:inline">Tambah Menu</span>
          </button>
        </div>

        <div className="menu-catalog-filters">
          <SegmentedControl
            mode="tabs"
            size="sm"
            ariaLabel="Filter kategori menu"
            className="menu-catalog-seg"
            value={category}
            onChange={setCategory}
            options={categoryOptions}
          />
        </div>
        </div>
      </Panel>

      {error && (
        <Panel tone="danger" bodyPad="sm">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-semibold text-[#8a231c]">{error}</p>
            <button type="button" className="btn-ghost text-xs" onClick={onRetry}>Coba lagi</button>
          </div>
        </Panel>
      )}

      {loading ? (
        <div className="menu-catalog-grid" role="status" aria-label="Memuat katalog menu">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="surface-card p-3 space-y-2.5 animate-pulse">
              <div className="aspect-[4/3] w-full rounded-xl bg-[#e8e3df]" />
              <div className="h-4 w-2/3 rounded bg-[#e8e3df]" />
              <div className="h-3 w-full rounded bg-[#ede9e5]" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Panel bodyPad="md">
          <div className="text-center py-6 space-y-2">
            <p className="text-sm font-bold text-[#3f2822]">
              {items.length === 0 ? 'Belum ada menu di katalog' : 'Tidak ada menu yang cocok'}
            </p>
            <p className="text-xs text-[#65524b]">
              {items.length === 0
                ? 'Tambahkan menu pertama lengkap dengan fotonya untuk dipakai di jadwal mingguan.'
                : 'Coba ubah kata kunci atau filter kategori.'}
            </p>
            {items.length === 0 ? (
              <button type="button" className="btn-primary-blue text-xs mt-2" onClick={() => setModalItem({})}>
                <Plus className="w-4 h-4" aria-hidden="true" /> Tambah Menu Pertama
              </button>
            ) : (
              <button
                type="button"
                className="btn-ghost text-xs mt-2"
                onClick={() => { setQuery(''); setCategory('ALL'); }}
              >
                Reset filter
              </button>
            )}
          </div>
        </Panel>
      ) : (
        <div className="menu-catalog-grid manifest-enter manifest-enter-delay">
          {filtered.map((item) => {
            const isActive = item.is_active !== false;
            const hasAnyPhoto = Boolean(item.has_photo || item.default_photo_slot);
            return (
              <Panel
                key={item.id}
                as="article"
                nested={true}
                header={(
                  <div className="menu-card-head">
                    <span className="panel-title">{item.category}</span>
                    <div className="menu-card-head-right">
                      {!isActive ? (
                        <span className="menu-card-archived-label">Nonaktif</span>
                      ) : !hasAnyPhoto ? (
                        <span className="panel-meta">Tanpa foto</span>
                      ) : null}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isActive}
                        aria-label={isActive ? `Nonaktifkan ${item.name}` : `Aktifkan ${item.name}`}
                        title={isActive ? 'Aktif di jadwal' : 'Nonaktif — klik untuk aktifkan'}
                        disabled={togglingId === item.id}
                        onClick={() => handleToggleActive(item)}
                        className="warm-switch"
                      >
                        <span className="warm-switch-thumb" />
                      </button>
                    </div>
                  </div>
                )}
                bodyPad="none"
                className="menu-card"
                bodyClassName="menu-card-surface"
                data-archived={!isActive ? 'true' : undefined}
                footer={(
                  <button
                    type="button"
                    className="menu-card-edit-btn"
                    onClick={() => setModalItem(item)}
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Ubah Menu</span>
                  </button>
                )}
              >
                <MenuThumb
                  item={item}
                  size="lg"
                  sizes="(max-width: 639px) 108px, (max-width: 1023px) 46vw, 280px"
                  className="menu-card-photo"
                />
                <div className="menu-card-copy">
                  <h3 className="menu-card-title">{item.name}</h3>
                  {item.description && item.description !== '-' && (
                    <p className="menu-card-desc">{item.description}</p>
                  )}
                  {item.allergens?.length > 0 && (
                    <span className="menu-card-allergens">Alergen: {item.allergens.join(', ')}</span>
                  )}
                </div>
              </Panel>
            );
          })}
        </div>
      )}

      <MenuItemModal
        open={modalItem !== null}
        item={modalItem?.id ? modalItem : null}
        onClose={() => setModalItem(null)}
        onSave={onSaveItem}
        onUploadPhoto={onUploadPhoto}
        onDeletePhoto={onDeletePhoto}
      />
    </div>
  );
}
