import React, { useEffect, useRef, useState } from 'react';
import { Panel } from '../../../components/Panel.jsx';
import { IconPencil, IconPlus, IconTrash } from '../../../components/Icons.jsx';
import { api, extractApiError } from '../../../lib/api.js';

const EMPTY = { title: '', question: '', answer: '', enabled: true };
const FIELDS = [
  ['title', 'Judul', 60, 'Contoh: Penggantian lauk'],
  ['question', 'Pertanyaan pelanggan', 200, 'Apa yang biasanya ditanyakan pelanggan?'],
  ['answer', 'Jawaban atau kebijakan', 400, 'Tuliskan fakta dan ketentuan yang berlaku.'],
];

const STOP_WORDS = new Set([
  'yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'bisa', 'ada', 'apa', 'ini', 'itu',
  'kak', 'min', 'ya', 'ga', 'gak', 'tidak', 'atau', 'kalau', 'kalo', 'dengan', 'saya', 'aku',
]);

function tokenize(text) {
  return new Set(
    String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !STOP_WORDS.has(w)),
  );
}

// Local mock matcher for dev:mock only (live admin always calls POST /admin/config/faq-preview).
function mockPreviewFaq(question, draftItems) {
  const qTokens = tokenize(question);
  let best = null;
  let bestScore = 0;
  for (const item of draftItems) {
    if (!item.enabled) continue;
    const itemTokens = tokenize(`${item.title} ${item.question} ${item.answer}`);
    let overlap = 0;
    for (const token of qTokens) {
      if (itemTokens.has(token)) overlap += 1;
    }
    const qLower = question.toLowerCase();
    const exactMatch = qLower.includes(item.question.toLowerCase()) || qLower.includes(item.title.toLowerCase());
    const score = exactMatch ? overlap + 5 : overlap;
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  if (!best || bestScore === 0) {
    return { reply: null, faq_title: null, takeover: true };
  }
  return {
    reply: `Halo kakk, aku asisten virtual Namirims. ${best.answer}`,
    faq_title: best.title,
    takeover: false,
  };
}

function validate(items) {
  for (const [key, label] of FIELDS) {
    const values = items.map((item) => item[key].trim().toLowerCase());
    if (values.some((value) => !value || /[<>\p{Cc}]/u.test(value))) {
      return `${label} wajib diisi dengan teks biasa dalam satu baris.`;
    }
    if (key !== 'answer' && new Set(values).size !== values.length) return `${label} sudah digunakan.`;
  }
  return '';
}

function autoSize(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

function AutoTextarea({ value, onChange, rows = 1, ...props }) {
  const ref = useRef(null);
  useEffect(() => {
    autoSize(ref.current);
  }, [value]);
  return (
    <textarea
      {...props}
      ref={ref}
      rows={rows}
      value={value}
      onChange={(e) => {
        onChange(e);
        autoSize(e.target);
      }}
    />
  );
}

export function FaqPanel({ config, onSave, demo }) {
  const [edit, setEdit] = useState(null);
  const [remove, setRemove] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState(null);

  if (!config) {
    return (
      <Panel title="FAQ & Kebijakan Bot" headingId="faq-heading">
        <p className="faq-empty">FAQ belum dimuat.</p>
      </Panel>
    );
  }

  const { items, revision } = config;
  const active = items.filter((item) => item.enabled).length;
  const draft = [...items];
  if (edit) draft[edit.index] = edit.item;

  function reset() {
    setError('');
    setResult(null);
    setEdit(null);
    setRemove(null);
  }

  function open(index) {
    reset();
    const item = items[index] || EMPTY;
    setEdit({ index, item, revision });
    setQuestion(item.question);
  }

  async function save(next) {
    const problem = validate(next);
    if (problem) return setError(problem);
    setBusy('save');
    setError('');
    try {
      await onSave({ bot_faqs: { revision: edit?.revision ?? remove?.revision ?? revision, items: next } });
      reset();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function preview() {
    const isEmptyNewRow = edit && edit.index === items.length
      && !edit.item.title.trim() && !edit.item.question.trim() && !edit.item.answer.trim();
    const targets = isEmptyNewRow ? items : draft;
    const problem = validate(targets);
    if (problem) return setError(problem);
    setBusy('test');
    setError('');
    setResult(null);
    try {
      const asked = question.trim();
      if (demo) {
        setResult(mockPreviewFaq(asked, targets));
      } else {
        const { data } = await api.previewFaq({ question: asked, faqs: targets });
        setResult(data);
      }
    } catch (err) {
      setError(extractApiError(err, 'Uji jawaban gagal. FAQ tetap bisa disimpan.'));
    } finally {
      setBusy('');
    }
  }

  function renderEditorRow() {
    return (
      <div className="faq-editor" key="faq-inline-editor">
        <fieldset disabled={!!busy} className="faq-form">
          <legend className="faq-form-legend">{items[edit.index] ? 'Ubah FAQ' : 'Tambah FAQ'}</legend>
          {FIELDS.map(([key, label, limit, placeholder]) => {
            const Field = key === 'title' ? 'input' : AutoTextarea;
            return (
              <div key={key} className="faq-field">
                <label className="settings-field-label" htmlFor={`faq-${key}`}>{label}</label>
                <Field
                  className="settings-input faq-input"
                  id={`faq-${key}`}
                  maxLength={limit}
                  {...(key === 'title' ? {} : { rows: key === 'answer' ? 2 : 1 })}
                  placeholder={placeholder}
                  value={edit.item[key]}
                  onChange={(e) => {
                    setEdit({ ...edit, item: { ...edit.item, [key]: e.target.value.replace(/\s*\n\s*/g, ' ') } });
                    setResult(null);
                    setError('');
                  }}
                />
              </div>
            );
          })}
          <div className="faq-toggle-row">
            <span id="faq-enabled-label" className="faq-toggle-label">Aktif setelah disimpan</span>
            <button
              type="button"
              role="switch"
              aria-checked={edit.item.enabled}
              aria-labelledby="faq-enabled-label"
              className="warm-switch"
              onClick={() => {
                setEdit({ ...edit, item: { ...edit.item, enabled: !edit.item.enabled } });
                setResult(null);
              }}
            >
              <span className="warm-switch-thumb" />
            </button>
          </div>
        </fieldset>

        {error && <p role="alert" className="faq-error faq-error-inline">{error}</p>}

        <div className="faq-actions">
          <button type="button" className="faq-btn-quiet" disabled={!!busy} onClick={reset}>
            Batal
          </button>
          <button
            type="button"
            disabled={!!busy}
            className="btn-primary-blue min-h-[40px] px-4 text-sm"
            onClick={() => save(draft)}
          >
            {busy === 'save' ? 'Menyimpan…' : 'Simpan FAQ'}
          </button>
        </div>
      </div>
    );
  }

  const isAdding = edit?.index === items.length;

  return (
    <Panel
      nested={false}
      title="FAQ & Kebijakan Bot"
      headingId="faq-heading"
      meta={`${active} aktif · ${items.length}/10`}
      className="faq-panel"
    >
      <div className="panel-card faq-list">
        {items.length === 0 && !isAdding ? (
          <p className="faq-empty">Belum ada FAQ. Tambahkan pertanyaan yang sering diterima dapur.</p>
        ) : (
          items.map((item, index) => (
            edit?.index === index ? (
              renderEditorRow()
            ) : (
              <div
                className="faq-row"
                key={item.title}
                data-disabled={item.enabled ? 'false' : 'true'}
              >
                <div className="faq-row-head">
                  <strong className="faq-row-title">{item.title}</strong>
                  <div className="schedule-rule-actions">
                    <button
                      type="button"
                      className="schedule-edit-btn"
                      disabled={!!busy || !!remove || !!edit}
                      aria-label={`Ubah FAQ ${item.title}`}
                      title={`Ubah FAQ ${item.title}`}
                      onClick={() => open(index)}
                    >
                      <IconPencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      className="schedule-edit-btn faq-del-btn"
                      disabled={!!busy || !!remove || !!edit}
                      aria-label={`Hapus FAQ ${item.title}`}
                      title={`Hapus FAQ ${item.title}`}
                      onClick={() => { reset(); setRemove({ index, revision }); }}
                    >
                      <IconTrash className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      className="warm-switch"
                      role="switch"
                      aria-checked={item.enabled}
                      disabled={!!busy || !!remove || !!edit}
                      aria-label={`Aktifkan FAQ ${item.title}`}
                      onClick={() => save(items.map((row, i) => (i === index ? { ...row, enabled: !row.enabled } : row)))}
                    >
                      <span className="warm-switch-thumb" />
                    </button>
                  </div>
                </div>
                <p className="faq-row-q">{item.question}</p>
                <p className="faq-row-a">{item.answer}</p>

                {remove?.index === index && (
                  <div className="faq-confirm">
                    <span>Hapus FAQ ini? Bot tidak akan memakai jawabannya lagi.</span>
                    <div className="faq-actions">
                      <button type="button" className="faq-btn-quiet" disabled={!!busy} onClick={reset}>
                        Batal
                      </button>
                      <button
                        type="button"
                        className="faq-btn-danger"
                        disabled={!!busy}
                        onClick={() => save(items.filter((_, i) => i !== index))}
                      >
                        Ya, hapus
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )
          ))
        )}

        {isAdding && renderEditorRow()}

        {!edit && error && <p role="alert" className="faq-error">{error}</p>}

        {!edit && items.length < 10 && (
          <button
            type="button"
            className="schedule-add-btn"
            disabled={!!busy || !!remove}
            onClick={() => open(items.length)}
          >
            <IconPlus className="w-4 h-4" />
            <span>Tambah FAQ</span>
          </button>
        )}
      </div>

      {!remove && (
        <div className="panel-card faq-preview">
          <div className="faq-preview-head">
            <label className="faq-preview-label" htmlFor="faq-test">Uji jawaban bot</label>
            <span className="faq-foot-hint">
              {demo ? 'Simulasi lokal · tanpa kirim WA' : 'Termasuk draf · tanpa kirim WA'}
            </span>
          </div>
          <div className="faq-preview-row">
            <AutoTextarea
              id="faq-test"
              rows={1}
              maxLength={400}
              className="settings-input faq-preview-input"
              value={question}
              disabled={!!busy}
              placeholder="Tulis contoh pesan pelanggan"
              onChange={(e) => { setQuestion(e.target.value); setResult(null); }}
            />
            <button
              type="button"
              className="faq-test-btn"
              disabled={!!busy || !question.trim()}
              onClick={preview}
            >
              {busy === 'test' ? 'Menguji…' : 'Uji jawaban'}
            </button>
          </div>
          {result && (
            <div
              role="status"
              className={result.takeover ? 'faq-result faq-wa-system' : 'faq-result faq-wa-bubble'}
              data-tone={result.takeover ? 'handoff' : result.faq_title ? 'match' : 'neutral'}
            >
              {result.takeover ? (
                <>
                  <strong>Perlu bantuan admin</strong>
                  <span>{result.reply || 'Bot akan mengalihkan percakapan ke admin tanpa membalas.'}</span>
                </>
              ) : (
                <>
                  <strong className="faq-wa-tag">
                    {result.faq_title ? `FAQ · ${result.faq_title}` : 'Tanpa FAQ'}
                  </strong>
                  <p>{result.reply}</p>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}
