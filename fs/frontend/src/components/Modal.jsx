import React, { useEffect, useRef } from 'react';
import { IconClose } from './Icons.jsx';

export function Modal({ open, onClose, title, subtitle, children }) {
  const panelRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    panelRef.current?.focus();

    function handleKey(e) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
      if (prev && typeof prev.focus === 'function') prev.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel" ref={panelRef} tabIndex={-1}>
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h2 id="modal-title" className="text-lg font-extrabold text-[#240905] leading-snug">
              {title}
            </h2>
            {subtitle && <p className="text-sm text-[#5C3A2E] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="w-11 h-11 rounded-full bg-[#FFF8EB] border border-[#E8D6B5] hover:bg-[#FFF4D2] text-[#240905] inline-flex items-center justify-center shrink-0"
          >
            <IconClose className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
