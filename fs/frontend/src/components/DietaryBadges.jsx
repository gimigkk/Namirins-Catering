import React from 'react';

export function DietaryBadges({ allergens = [], dietaryNotes = '', className = '' }) {
  const list = Array.isArray(allergens) ? allergens.filter(Boolean) : [];
  const note = typeof dietaryNotes === 'string' ? dietaryNotes.trim() : '';
  if (list.length === 0 && !note) return null;

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {list.map((alg) => (
        <span key={alg} className="badge-allergen">
          <span className="badge-allergen-dot" aria-hidden="true" />
          <span>Alergi: {alg}</span>
        </span>
      ))}
      {note && <span className="badge-preference">{note}</span>}
    </div>
  );
}
