import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Info, X } from 'lucide-react';
import './Toast.css';

const EXIT_MS = 220;

function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Reusable floating toast notification for Student, Checkout, and Admin portals.
 * - Slides up with a subtle bounce on enter, slides down + fades out on exit.
 * - Respects prefers-reduced-motion and preserves exact message text for screen readers/E2E.
 */
export function Toast({
  message,
  tone = 'success',
  role,
  noticeKey,
  onClose,
  action,
  closeLabel = 'Tutup pesan',
  aboveNav = false,
}) {
  const [rendered, setRendered] = useState(() => (
    message
      ? {
        message,
        tone,
        role,
        closeLabel,
        aboveNav,
        actionLabel: action?.label || null,
        hasClose: Boolean(onClose),
        animKey: 1,
      }
      : null
  ));
  const [phase, setPhase] = useState('in');

  const exitTimerRef = useRef(null);
  const seqRef = useRef(message ? 1 : 0);
  const lastRef = useRef(message ? { message, tone, noticeKey } : null);
  const onCloseRef = useRef(onClose);
  const onActionRef = useRef(action?.onClick);
  onCloseRef.current = onClose;
  onActionRef.current = action?.onClick;

  const actionLabel = action?.label || null;
  const hasClose = Boolean(onClose);

  useEffect(() => {
    window.clearTimeout(exitTimerRef.current);
    exitTimerRef.current = null;

    if (message) {
      const prevMeta = lastRef.current;
      const isNew = !prevMeta
        || prevMeta.message !== message
        || prevMeta.tone !== tone
        || (noticeKey !== undefined && prevMeta.noticeKey !== noticeKey);
      if (isNew) {
        seqRef.current += 1;
        lastRef.current = { message, tone, noticeKey };
      }
      setPhase('in');
      setRendered((prev) => ({
        message,
        tone,
        role,
        closeLabel,
        aboveNav,
        actionLabel,
        hasClose,
        animKey: isNew || !prev ? seqRef.current : prev.animKey,
      }));
      return undefined;
    }

    lastRef.current = null;
    if (prefersReducedMotion()) {
      setRendered(null);
      return undefined;
    }

    setPhase('out');
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      setRendered(null);
    }, EXIT_MS);
    return undefined;
  }, [message, tone, role, noticeKey, closeLabel, aboveNav, actionLabel, hasClose]);

  useEffect(() => () => window.clearTimeout(exitTimerRef.current), []);

  if (!rendered) return null;

  const currentTone = rendered.tone || 'success';
  const resolvedRole = rendered.role ?? (currentTone === 'error' ? 'alert' : 'status');
  const isError = currentTone === 'error';
  const isInfo = currentTone === 'info';
  const isExiting = phase === 'out';
  const Icon = isError ? AlertCircle : isInfo ? Info : Check;

  return (
    <div
      key={rendered.animKey}
      className={`toast toast--${currentTone}${rendered.aboveNav ? ' toast--above-nav' : ''}${isExiting ? ' toast--out' : ' toast--in'}`}
      role={isExiting ? undefined : resolvedRole}
      aria-live={isExiting ? undefined : (resolvedRole === 'alert' ? 'assertive' : 'polite')}
      aria-hidden={isExiting ? 'true' : undefined}
    >
      <span className="toast__badge" aria-hidden="true">
        <Icon size={isError ? 15 : 14} strokeWidth={2.75} />
      </span>
      <span className="toast__text">{rendered.message}</span>
      {rendered.actionLabel && (
        <button
          type="button"
          className="toast__action"
          tabIndex={isExiting ? -1 : undefined}
          onClick={() => { if (!isExiting) onActionRef.current?.(); }}
        >
          {rendered.actionLabel}
        </button>
      )}
      {rendered.hasClose && (
        <button
          type="button"
          className="toast__close"
          aria-label={rendered.closeLabel}
          tabIndex={isExiting ? -1 : undefined}
          onClick={() => { if (!isExiting) onCloseRef.current?.(); }}
        >
          <X size={15} strokeWidth={2.5} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
