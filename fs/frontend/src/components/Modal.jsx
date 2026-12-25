import React, { useId } from 'react';
import { Drawer } from './Drawer.jsx';
import { Panel } from './Panel.jsx';
import { IconClose } from './Icons.jsx';

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  tone = 'default',
  footer,
  bodyPad = 'md',
  children,
}) {
  const titleId = useId();

  const header = (
    <div className="drawer-header modal-header">
      <div className="modal-header-copy">
        <h2 id={titleId} className="modal-title">
          {title}
        </h2>
        {subtitle && <p className="modal-subtitle">{subtitle}</p>}
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Tutup dialog"
        className="modal-close-btn"
      >
        <IconClose className="w-5 h-5" />
      </button>
    </div>
  );

  return (
    <Drawer open={open} onClose={onClose} view={title} className="modal-panel" aria-labelledby={titleId}>
      <Panel
        as="div"
        tone={tone}
        header={header}
        footer={footer ? <div className="modal-footer-row">{footer}</div> : undefined}
        bodyPad={bodyPad}
        className="modal-shell"
        bodyClassName="modal-body"
      >
        {children}
      </Panel>
    </Drawer>
  );
}
