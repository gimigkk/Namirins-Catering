import React from 'react';
import { Utensils } from 'lucide-react';
import { photo } from '../lib/foodAssets';

export function MenuThumb({ item, size = 'md', sizes = '120px', className = '' }) {
  const src = item?.photo_url || null;
  const slotId = !src ? (item?.default_photo_slot || item?.slotId || null) : null;
  const sizeClass = size === 'sm'
    ? 'w-10 h-10 rounded-lg'
    : size === 'preview'
      ? 'w-28 h-[84px] rounded-xl'
      : size === 'lg'
        ? 'aspect-[4/3] w-full rounded-xl'
        : 'w-12 h-12 rounded-lg';

  if (src) {
    return (
      <div className={`${sizeClass} overflow-hidden bg-[#f2ede9] shrink-0 ${className}`}>
        <img src={src} alt="" loading="lazy" className="w-full h-full object-cover" />
      </div>
    );
  }
  if (slotId) {
    return (
      <div className={`${sizeClass} overflow-hidden bg-[#f2ede9] shrink-0 ${className}`}>
        <img {...photo(slotId, sizes)} alt="" loading="lazy" className="w-full h-full object-cover" />
      </div>
    );
  }
  return (
    <div
      className={`${sizeClass} bg-[#f2ede9] text-[#8d746a] inline-flex items-center justify-center shrink-0 ${className}`}
      aria-hidden="true"
    >
      <Utensils className={size === 'lg' ? 'w-7 h-7' : 'w-4 h-4'} />
    </div>
  );
}
