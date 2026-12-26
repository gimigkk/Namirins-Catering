import React, { useState } from 'react';
import avatar01 from '../generated/avatar-01-96.avif';
import avatar02 from '../generated/avatar-02-96.avif';
import avatar03 from '../generated/avatar-03-96.avif';
import avatar04 from '../generated/avatar-04-96.avif';
import avatar05 from '../generated/avatar-05-96.avif';
import avatar06 from '../generated/avatar-06-96.avif';
import avatar07 from '../generated/avatar-07-96.avif';
import avatar08 from '../generated/avatar-08-96.avif';
import avatar09 from '../generated/avatar-09-96.avif';

const MOCK_AVATARS = [
  avatar01,
  avatar02,
  avatar03,
  avatar04,
  avatar05,
  avatar06,
  avatar07,
  avatar08,
  avatar09,
];

const PALETTES = [
  { bg: '#FFF4D2', text: '#8A3B00' },
  { bg: '#FDECEC', text: '#A91605' },
  { bg: '#FEF0E6', text: '#9A3412' },
  { bg: '#E6F5EC', text: '#166534' },
  { bg: '#FDE8D7', text: '#5C3A2E' },
  { bg: '#E6F4F1', text: '#115E59' },
];

function getInitials(name) {
  const trimmed = String(name || 'NA').trim();
  if (/^[+\d\s\-@a-z.]+$/.test(trimmed) && /\d{5,}/.test(trimmed)) return '?';
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function isRawContact(name) {
  const trimmed = String(name || '').trim();
  return /^[+\d\s\-@a-z.]+$/.test(trimmed) && /\d{5,}/.test(trimmed);
}

function getPalette(name) {
  let hash = 0;
  const str = String(name || 'NA');
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) % PALETTES.length;
  }
  return PALETTES[Math.abs(hash)];
}

function getAvatarUrl(name) {
  let hash = 0;
  const str = String(name || 'NA');
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) % MOCK_AVATARS.length;
  }
  return MOCK_AVATARS[Math.abs(hash)];
}

export function Avatar({ name, src, size = 'md', dark = false, className = '' }) {
  const [imgFailed, setImgFailed] = useState(false);
  const sizes = {
    xs: 'w-6 h-6 text-[10px]',
    sm: 'w-8 h-8 text-xs',
    md: 'w-11 h-11 text-sm',
    lg: 'w-12 h-12 text-base',
  };
  const pxSizes = { xs: 24, sm: 32, md: 44, lg: 48 };
  const px = pxSizes[size] || 44;

  const photoUrl = src || (!dark && !isRawContact(name) ? getAvatarUrl(name) : null);

  if (photoUrl && !imgFailed) {
    return (
      <img
        src={photoUrl}
        alt={name || 'Avatar'}
        width={px}
        height={px}
        loading="lazy"
        decoding="async"
        onError={() => setImgFailed(true)}
        className={`inline-block rounded-full object-cover object-top shrink-0 select-none border border-white/80 ${sizes[size]} ${className}`}
      />
    );
  }

  if (dark) {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-full bg-[#2B0602] text-[#FCE130] font-bold shrink-0 select-none ${sizes[size]} ${className}`}
        aria-hidden="true"
      >
        {getInitials(name)}
      </span>
    );
  }

  const palette = getPalette(name);
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full font-bold shrink-0 select-none border border-white/80 ${sizes[size]} ${className}`}
      style={{ backgroundColor: palette.bg, color: palette.text }}
      aria-hidden="true"
    >
      {getInitials(name)}
    </span>
  );
}
