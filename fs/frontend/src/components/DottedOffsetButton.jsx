import React from 'react';

// Originkit-inspired Dotted Offset Primary Button:
// - Stationary outer <a>/<button> holds the exact resting hit-box (zero hover rattle on the shadow band).
// - Inner .lp-dob-face lifts up-left with spring timing, tightens corner radius, and casts a hard 0-blur offset shadow.
// - Pressing (:active) flattens the face back down, then springs out again on release.
export function DottedOffsetButton({
  variant = 'red',
  shadowColor,
  offset = 6,
  href,
  onClick,
  target,
  rel,
  type = 'button',
  className = '',
  faceClassName = '',
  style,
  children,
  ...rest
}) {
  const isLink = typeof href === 'string' && href.length > 0;
  const Tag = isLink ? 'a' : 'button';
  const cssVars = {
    '--dob-offset': `${offset}px`,
    ...(shadowColor ? { '--dob-shadow': shadowColor } : {}),
    ...style,
  };

  return (
    <Tag
      {...rest}
      href={isLink ? href : undefined}
      target={isLink ? target : undefined}
      rel={isLink ? rel : undefined}
      type={isLink ? undefined : type}
      onClick={onClick}
      style={cssVars}
      className={`lp-dob lp-dob-${variant} ${className}`.trim()}
    >
      <span className={`lp-dob-face ${faceClassName}`.trim()}>{children}</span>
    </Tag>
  );
}
