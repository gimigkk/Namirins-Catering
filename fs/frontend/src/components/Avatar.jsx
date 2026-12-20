import React, { useState } from 'react';

const MOCK_AVATARS = [
  '/avatars/avatar-01.jpg',
  '/avatars/avatar-02.jpg',
  '/avatars/avatar-03.jpg',
  '/avatars/avatar-04.jpg',
  '/avatars/avatar-05.jpg',
  '/avatars/avatar-06.jpg',
  '/avatars/avatar-07.jpg',
  '/avatars/avatar-08.jpg',
  '/avatars/avatar-09.jpg',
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
  const parts = String(name || 'NA').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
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

  const photoUrl = src || (!dark ? getAvatarUrl(name) : null);

  if (photoUrl && !imgFailed) {
    return (
      <img
        src={photoUrl}
        alt={name || 'Avatar'}
        loading="lazy"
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
