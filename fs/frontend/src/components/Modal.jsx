import React, { useId } from 'react';
import { Drawer } from './Drawer.jsx';
import { IconClose } from './Icons.jsx';

export function Modal({ open, onClose, title, subtitle, children }) {
  const titleId = useId();
  return (
    <Drawer open={open} onClose={onClose} view={title} className="modal-panel" aria-labelledby={titleId}>
      <div className="drawer-header flex items-start justify-between gap-3 mb-4">
        <div>
          <h2 id={titleId} className="text-lg font-extrabold text-[#240905] leading-snug">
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
    </Drawer>
  );
}
