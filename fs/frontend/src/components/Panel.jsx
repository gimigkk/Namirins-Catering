import React from 'react';
import { ChevronDown } from 'lucide-react';
import './Panel.css';

/**
 * Unified Admin 2-layer frosted tray / 1-layer flat panel wrapper.
 * - Slots: header (custom node or title/icon/meta shorthand), toolbar (on tray above inner card),
 *   children (wrapped in #ffffff inner card when nested=true, direct on tray when nested=false),
 *   footer (on tray below inner card).
 * - Variants: tone ('default' | 'ok' | 'danger'), nested (true | false).
 * - Optional accordion: collapsible + collapseMode ('mobile' | 'always') + open + onToggle.
 */
export function Panel({
  as: Tag = 'section',
  tone = 'default',
  nested = true,
  header,
  title,
  headingId,
  headingAs: HeadingTag = 'h2',
  icon,
  meta,
  metaTone = 'default',
  collapsible = false,
  collapseMode = 'mobile',
  open = true,
  onToggle,
  toolbar,
  footer,
  ariaLabel,
  bodyPad = 'none',
  className = '',
  bodyClassName = '',
  role,
  ariaBusy,
  children,
}) {
  const hasShorthandHeader = Boolean(title !== undefined && title !== null && title !== '') || Boolean(meta);
  const headingContent = (
    <>
      {icon && <span className="panel-title-icon" aria-hidden="true">{icon}</span>}
      <span>{title}</span>
    </>
  );

  const renderHeader = () => {
    if (header !== undefined && header !== null) {
      return header;
    }
    if (!hasShorthandHeader) return null;

    if (collapsible) {
      return (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="panel-head-btn"
          data-collapse-mode={collapseMode}
        >
          <HeadingTag id={headingId} className="panel-title">
            {headingContent}
          </HeadingTag>
          <span className="panel-head-right">
            {meta && (
              <span className="panel-meta" data-tone={metaTone}>
                {meta}
              </span>
            )}
            <ChevronDown
              className="panel-chevron"
              data-open={open ? 'true' : 'false'}
              data-collapse-mode={collapseMode}
              aria-hidden="true"
            />
          </span>
        </button>
      );
    }

    return (
      <div className="panel-head">
        <HeadingTag id={headingId} className="panel-title">
          {headingContent}
        </HeadingTag>
        {meta && (
          <span className="panel-meta" data-tone={metaTone}>
            {meta}
          </span>
        )}
      </div>
    );
  };

  const isHidden = Boolean(collapsible && !open);
  const showToolbar = Boolean(toolbar) && !(collapsible && collapseMode === 'always' && !open);
  const showFooter = Boolean(footer) && !(collapsible && collapseMode === 'always' && !open);

  return (
    <Tag
      role={role}
      aria-busy={ariaBusy}
      aria-label={headingId ? undefined : ariaLabel}
      aria-labelledby={headingId}
      data-tone={tone}
      data-nested={nested ? 'true' : 'false'}
      data-collapse-mode={collapsible ? collapseMode : undefined}
      data-open={collapsible ? (open ? 'true' : 'false') : undefined}
      className={`panel ${className}`.trim()}
    >
      {renderHeader()}

      {showToolbar && (
        <div
          className="panel-toolbar"
          data-hidden={isHidden ? 'true' : undefined}
          data-collapse-mode={collapsible ? collapseMode : undefined}
        >
          {toolbar}
        </div>
      )}

      {nested ? (
        <div
          data-pad={bodyPad}
          data-hidden={isHidden ? 'true' : undefined}
          data-collapse-mode={collapsible ? collapseMode : undefined}
          className={`panel-card ${bodyClassName}`.trim()}
        >
          {children}
        </div>
      ) : (
        children
      )}

      {showFooter && (
        <div
          className="panel-footer"
          data-hidden={isHidden ? 'true' : undefined}
          data-collapse-mode={collapsible ? collapseMode : undefined}
        >
          {footer}
        </div>
      )}
    </Tag>
  );
}
