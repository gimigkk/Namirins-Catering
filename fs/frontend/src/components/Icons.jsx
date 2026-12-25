import React from 'react';
import loadEmptyIcon from '../generated/load-empty-128.avif';
import loadLightIcon from '../generated/load-light-128.avif';
import loadMediumIcon from '../generated/load-medium-128.avif';
import loadHighIcon from '../generated/load-high-128.avif';
import loadPeakIcon from '../generated/load-peak-128.avif';
import navHomeMask from '../assets/illustrations/nav-home.png';
import navQueueMask from '../assets/illustrations/nav-queue.png';
import navManifestMask from '../assets/illustrations/nav-manifest.png';
import navCustomersMask from '../assets/illustrations/nav-customers.png';
import navSettingsMask from '../assets/illustrations/nav-settings.png';

// Bespoke inline SVG icon set matching the exact editorial wireframe iconography
// (R-04: custom kitchen pot/bowl/mug load tiers + functional navigation glyphs)

export function IconHome({ className = 'w-5 h-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 10.5L12 3.5l8.5 7" />
      <path d="M5.5 9.5V20a1 1 0 001 1h11a1 1 0 001-1V9.5" />
      <path d="M9.5 21v-6.5h5V21" />
    </svg>
  );
}

export function IconInbox({ className = 'w-5 h-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M3 13h5l1.5 2.5h5L16 13h5" />
    </svg>
  );
}

export function IconUser({ className = 'w-5 h-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="3.8" />
      <path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" />
    </svg>
  );
}

export function IconSliders({ className = 'w-5 h-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h16" />
      <circle cx="9" cy="7" r="2" fill="currentColor" />
      <circle cx="15" cy="12" r="2" fill="currentColor" />
      <circle cx="10" cy="17" r="2" fill="currentColor" />
    </svg>
  );
}

export function IconBell({ className = 'w-5 h-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6.5 9.5a5.5 5.5 0 0111 0c0 4.5 2 6 2 6h-15s2-1.5 2-6z" />
      <path d="M10 19a2 2 0 004 0" />
    </svg>
  );
}

export function IconArrowLeft({ className = 'w-5 h-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 12H5" />
      <path d="M11 6l-6 6 6 6" />
    </svg>
  );
}

export function IconArrowUpRight({ className = 'w-5 h-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 17L17 7" />
      <path d="M8 7h9v9" />
    </svg>
  );
}

export function IconChevronRight({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

export function IconCheckCircle({ className = 'w-5 h-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 12.2l2.3 2.3 4.8-5" />
    </svg>
  );
}

export function IconDoubleCheck({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 13l4 4L15 8" />
      <path d="M8.5 13l4 4L21.5 8" />
    </svg>
  );
}

export function IconWhatsApp({ className = 'w-5 h-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 11.5A8 8 0 018.4 18.7L4 20l1.3-4.2A8 8 0 1120 11.5z" />
      <path d="M9.5 9.2c.2-.5.6-.6 1-.4l1.1.8c.3.2.3.6.1.9l-.4.5c.6 1 1.4 1.7 2.4 2.2l.5-.4c.3-.2.7-.2.9.1l.8 1.1c.2.4.1.8-.4 1-.9.4-2.2.3-3.8-.6-1.6-.9-2.8-2.3-3.3-3.7-.3-.8-.1-1.2.1-1.5z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconArchive({ className = 'w-5 h-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="4" rx="1" />
      <path d="M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8" />
      <path d="M10 12h4" />
    </svg>
  );
}

export function IconLock({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 018 0v4" />
    </svg>
  );
}

export function IconClose({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function IconPlus({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function IconMinus({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M5 12h14" />
    </svg>
  );
}

export function IconSidebarToggle({ className = 'w-5 h-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M9 4v16" />
    </svg>
  );
}

export function IconClipboardList({ className = 'w-5 h-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="4" width="14" height="17" rx="2.5" />
      <path d="M9 4.5a2 2 0 012-2h2a2 2 0 012 2v1H9v-1z" />
      <path d="M9 10h6M9 14h6M9 18h4" />
    </svg>
  );
}

export function IconCopy({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
    </svg>
  );
}

export function IconPencil({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4L16.5 3.5z" />
    </svg>
  );
}

export function IconTrash({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

// Kitchen Load Tier Icons (custom editorial cookware illustrations for "Beban dapur")
export function KitchenLoadIcon({ portions, className = 'w-5 h-5' }) {
  let src = loadEmptyIcon;
  let extra = '';
  if (portions > 85) src = loadPeakIcon;
  else if (portions > 65) src = loadHighIcon;
  else if (portions > 40) {
    src = loadMediumIcon;
    extra = 'translate-x-[11.7%]';
  }
  else if (portions > 0) src = loadLightIcon;
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      draggable={false}
      width={128}
      height={128}
      className={`${className} ${extra} object-contain select-none`}
    />
  );
}

// Imagen-generated monochrome silhouette icons for primary navigation (tinted via CSS mask-image)
function NavMaskIcon({ src, className = 'w-[22px] h-[22px]' }) {
  return (
    <span
      aria-hidden="true"
      className={`nav-mask-icon ${className}`}
      style={{ WebkitMaskImage: `url(${src})`, maskImage: `url(${src})` }}
    />
  );
}

export const IconNavHome = (props) => <NavMaskIcon src={navHomeMask} {...props} />;
export const IconNavQueue = (props) => <NavMaskIcon src={navQueueMask} {...props} />;
export const IconNavManifest = (props) => <NavMaskIcon src={navManifestMask} {...props} />;
export const IconNavCustomers = (props) => <NavMaskIcon src={navCustomersMask} {...props} />;
export const IconNavSettings = (props) => <NavMaskIcon src={navSettingsMask} {...props} />;
