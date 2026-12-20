import React from 'react';

// Exact geometrically centered diagonal arrow SVG (Originkit LabelSlideButton spec)
function DiagonalArrowSvg({ size = 14 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="block pointer-events-none"
    >
      <path d="M7 17L17 7" />
      <path d="M7 7h10v10" />
    </svg>
  );
}

// Originkit-inspired Label Slide Button for cross-page navigation (/order, /admin, external WA):
// - Label rolls smoothly upward to its duplicate copy on hover / keyboard :focus-visible.
// - Circular badge swaps two diagonal ↗ arrows along 315° while inverting button & badge colors.
export function LabelSlideButton({
  variant = 'red',
  size = 'md',
  iconSide = 'left',
  href,
  onClick,
  target,
  rel,
  type = 'button',
  className = '',
  children,
  ...rest
}) {
  const isLink = typeof href === 'string' && href.length > 0;
  const Tag = isLink ? 'a' : 'button';
  const arrowSize = size === 'sm' ? 11 : size === 'compact' ? 12 : 14;

  return (
    <Tag
      {...rest}
      href={isLink ? href : undefined}
      target={isLink ? target : undefined}
      rel={isLink ? rel : undefined}
      type={isLink ? undefined : type}
      onClick={onClick}
      className={`lp-lsb lp-lsb-${variant} lp-lsb-${size} ${
        iconSide === 'right' ? 'lp-lsb-icon-right' : ''
      } ${className}`.trim()}
    >
      <span className="lp-lsb-badge" aria-hidden="true">
        <span className="lp-lsb-icon-out">
          <DiagonalArrowSvg size={arrowSize} />
        </span>
        <span className="lp-lsb-icon-in">
          <DiagonalArrowSvg size={arrowSize} />
        </span>
      </span>

      <span className="lp-lsb-text-wrap">
        <span className="lp-lsb-spacer" aria-hidden="true">
          {children}
        </span>
        <span className="lp-lsb-label-out">{children}</span>
        <span className="lp-lsb-label-in" aria-hidden="true">
          {children}
        </span>
      </span>
    </Tag>
  );
}
