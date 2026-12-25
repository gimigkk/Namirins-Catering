import React, {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { Check, ChevronDown } from 'lucide-react';
import './Select.css';

const HOVER_BUFFER_PX = 28;
const HOVER_CLOSE_DELAY_MS = 200;

const SelectContext = createContext(null);

function isInsideSafeZone(x, y, triggerEl, contentEl) {
  const tr = triggerEl.getBoundingClientRect();
  const cr = contentEl.getBoundingClientRect();
  const left = Math.min(tr.left, cr.left) - HOVER_BUFFER_PX;
  const top = Math.min(tr.top, cr.top) - HOVER_BUFFER_PX;
  const right = Math.max(tr.right, cr.right) + HOVER_BUFFER_PX;
  const bottom = Math.max(tr.bottom, cr.bottom) + HOVER_BUFFER_PX;
  return x >= left && x <= right && y >= top && y <= bottom;
}

function collectLabels(node, labels) {
  React.Children.forEach(node, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === SelectItem || child.type?.displayName === 'SelectItem') {
      if (child.props.value !== undefined) {
        labels.set(String(child.props.value), child.props.children);
      }
      return;
    }
    if (child.props?.children) {
      collectLabels(child.props.children, labels);
    }
  });
}

function getEnabledOptions(contentEl) {
  if (!contentEl) return [];
  return Array.from(contentEl.querySelectorAll('[role="option"]:not([aria-disabled="true"])'));
}

// Non-modal Select built on Radix Popover (modal={false}): no body pointer-events lock or scroll lock,
// so clicking any other control or sibling Select works immediately in a single click.
export function Select({
  value: valueProp,
  defaultValue,
  onValueChange,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  disabled = false,
  required = false,
  name,
  children,
}) {
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const [container, setContainer] = useState(undefined);
  const [highlightedValue, setHighlightedValue] = useState(null);

  const listboxId = useId();
  const triggerRef = useRef(null);
  const contentRef = useRef(null);
  const closeTimerRef = useRef(null);
  const returnFocusRef = useRef(false);

  const value = valueProp !== undefined ? valueProp : uncontrolledValue;
  const open = openProp !== undefined ? openProp : uncontrolledOpen;
  const isValueControlled = valueProp !== undefined;
  const isOpenControlled = openProp !== undefined;

  const labels = useMemo(() => {
    const map = new Map();
    collectLabels(children, map);
    return map;
  }, [children]);

  const setOpen = useCallback(
    (next, { returnFocus = false } = {}) => {
      returnFocusRef.current = !next && returnFocus;
      if (!isOpenControlled) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [isOpenControlled, onOpenChange],
  );

  const selectValue = useCallback(
    (nextVal) => {
      if (!isValueControlled) setUncontrolledValue(nextVal);
      onValueChange?.(nextVal);
      setOpen(false, { returnFocus: true });
    },
    [isValueControlled, onValueChange, setOpen],
  );

  const registerTrigger = useCallback((node) => {
    triggerRef.current = node;
    const dialog = node?.closest?.('dialog') || undefined;
    setContainer((prev) => (prev === dialog ? prev : dialog));
  }, []);

  const registerContent = useCallback((node) => {
    contentRef.current = node;
  }, []);

  // Desktop-only forgiving hover-leave zone (buffer + delay) that never interferes with touch or keyboard-only users.
  useEffect(() => {
    if (!open || typeof window === 'undefined') return undefined;
    if (!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return undefined;

    const clearTimer = () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };

    const scheduleClose = () => {
      if (closeTimerRef.current !== null) return;
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        setOpen(false, { returnFocus: false });
      }, HOVER_CLOSE_DELAY_MS);
    };

    const handlePointerMove = (e) => {
      if (e.pointerType !== 'mouse') return;
      const triggerEl = triggerRef.current;
      const contentEl = contentRef.current;
      if (!triggerEl || !contentEl) return;
      if (isInsideSafeZone(e.clientX, e.clientY, triggerEl, contentEl)) {
        clearTimer();
      } else {
        scheduleClose();
      }
    };

    const handleDocLeave = () => {
      scheduleClose();
    };

    document.addEventListener('pointermove', handlePointerMove, true);
    document.documentElement.addEventListener('pointerleave', handleDocLeave);
    return () => {
      clearTimer();
      document.removeEventListener('pointermove', handlePointerMove, true);
      document.documentElement.removeEventListener('pointerleave', handleDocLeave);
    };
  }, [open, setOpen]);

  // Reset highlighted option to current value when opening and scroll it into view.
  useEffect(() => {
    if (!open) {
      setHighlightedValue(null);
      return;
    }
    setHighlightedValue(value !== undefined && value !== '' ? String(value) : null);
    const raf = window.requestAnimationFrame(() => {
      const selected = contentRef.current?.querySelector('[role="option"][aria-selected="true"]');
      selected?.scrollIntoView?.({ block: 'nearest' });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, value]);

  const ctx = useMemo(
    () => ({
      value,
      open,
      disabled,
      listboxId,
      labels,
      container,
      triggerRef,
      contentRef,
      returnFocusRef,
      highlightedValue,
      setHighlightedValue,
      registerTrigger,
      registerContent,
      setOpen,
      selectValue,
    }),
    [
      value,
      open,
      disabled,
      listboxId,
      labels,
      container,
      highlightedValue,
      registerTrigger,
      registerContent,
      setOpen,
      selectValue,
    ],
  );

  return (
    <SelectContext.Provider value={ctx}>
      <PopoverPrimitive.Root
        modal={false}
        open={open}
        onOpenChange={(next) => setOpen(next, { returnFocus: false })}
      >
        {children}
      </PopoverPrimitive.Root>
      {(required || name) && (
        <input
          type="text"
          name={name}
          required={required}
          value={value ?? ''}
          onChange={() => {}}
          tabIndex={-1}
          aria-hidden="true"
          className="ui-select-native-proxy"
        />
      )}
    </SelectContext.Provider>
  );
}

export function SelectGroup({ children, className = '', ...props }) {
  return (
    <div role="group" className={className} {...props}>
      {children}
    </div>
  );
}

export function SelectValue({ placeholder = '' }) {
  const ctx = useContext(SelectContext);
  const hasValue = ctx.value !== undefined && ctx.value !== '' && ctx.labels.has(String(ctx.value));
  const label = hasValue ? ctx.labels.get(String(ctx.value)) : placeholder;
  return (
    <span data-placeholder={hasValue ? undefined : ''} className="ui-select-value-text">
      {label}
    </span>
  );
}

export const SelectTrigger = forwardRef(function SelectTrigger(
  { className = '', size = 'md', children, onKeyDown, disabled: disabledProp, ...props },
  forwardedRef,
) {
  const ctx = useContext(SelectContext);
  const isDisabled = ctx.disabled || disabledProp;
  const hasValue = ctx.value !== undefined && ctx.value !== '' && ctx.labels.has(String(ctx.value));

  const setRef = useCallback(
    (node) => {
      ctx.registerTrigger(node);
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    },
    [ctx, forwardedRef],
  );

  const handleKeyDown = (e) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || isDisabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!ctx.open) ctx.setOpen(true);
    }
  };

  return (
    <PopoverPrimitive.Trigger asChild disabled={isDisabled}>
      <button
        ref={setRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={ctx.open}
        aria-controls={ctx.open ? ctx.listboxId : undefined}
        data-state={ctx.open ? 'open' : 'closed'}
        data-size={size}
        data-placeholder={hasValue ? undefined : ''}
        data-disabled={isDisabled ? '' : undefined}
        disabled={isDisabled}
        onKeyDown={handleKeyDown}
        className={`ui-select-trigger ${className}`.trim()}
        {...props}
      >
        <span className="ui-select-value">{children}</span>
        <ChevronDown className="ui-select-chevron" aria-hidden="true" />
      </button>
    </PopoverPrimitive.Trigger>
  );
});

export const SelectContent = forwardRef(function SelectContent(
  { className = '', children, sideOffset = 6, align = 'start', onKeyDown, ...props },
  forwardedRef,
) {
  const ctx = useContext(SelectContext);
  const typeaheadRef = useRef({ query: '', timer: null });

  const setRef = useCallback(
    (node) => {
      ctx.registerContent(node);
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    },
    [ctx, forwardedRef],
  );

  useEffect(
    () => () => {
      if (typeaheadRef.current.timer) window.clearTimeout(typeaheadRef.current.timer);
    },
    [],
  );

  const moveHighlight = (delta) => {
    const options = getEnabledOptions(ctx.contentRef.current);
    if (options.length === 0) return;
    const currentIdx = options.findIndex((el) => el.dataset.value === ctx.highlightedValue);
    let nextIdx;
    if (delta === 'first') nextIdx = 0;
    else if (delta === 'last') nextIdx = options.length - 1;
    else if (currentIdx === -1) nextIdx = delta > 0 ? 0 : options.length - 1;
    else nextIdx = (currentIdx + delta + options.length) % options.length;
    const target = options[nextIdx];
    ctx.setHighlightedValue(target.dataset.value ?? null);
    target.scrollIntoView?.({ block: 'nearest' });
  };

  const handleKeyDown = (e) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveHighlight(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveHighlight(-1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      moveHighlight('first');
    } else if (e.key === 'End') {
      e.preventDefault();
      moveHighlight('last');
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const target = getEnabledOptions(ctx.contentRef.current).find(
        (el) => el.dataset.value === ctx.highlightedValue,
      );
      if (target) ctx.selectValue(target.dataset.value);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const state = typeaheadRef.current;
      state.query += e.key.toLowerCase();
      if (state.timer) window.clearTimeout(state.timer);
      state.timer = window.setTimeout(() => { state.query = ''; }, 500);
      const match = getEnabledOptions(ctx.contentRef.current).find((el) =>
        el.textContent?.trim().toLowerCase().startsWith(state.query),
      );
      if (match) {
        ctx.setHighlightedValue(match.dataset.value ?? null);
        match.scrollIntoView?.({ block: 'nearest' });
      }
    }
  };

  return (
    <PopoverPrimitive.Portal container={ctx.container}>
      <PopoverPrimitive.Content
        ref={setRef}
        id={ctx.listboxId}
        role="listbox"
        sideOffset={sideOffset}
        align={align}
        collisionPadding={12}
        className={`ui-select-content ${className}`.trim()}
        onOpenAutoFocus={(e) => {
          // Focus content container so keyboard navigation works immediately without fighting trigger focus styles.
          e.preventDefault();
          ctx.contentRef.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(e) => {
          // Keep focus where the user clicked/tabbed when dismissed by outside interaction or hover-leave.
          if (!ctx.returnFocusRef.current) {
            e.preventDefault();
            return;
          }
          ctx.returnFocusRef.current = false;
          e.preventDefault();
          ctx.triggerRef.current?.focus({ preventScroll: true });
        }}
        onEscapeKeyDown={(e) => {
          e.stopPropagation();
          ctx.setOpen(false, { returnFocus: true });
        }}
        onPointerDownOutside={(e) => {
          if (ctx.triggerRef.current?.contains(e.target)) return;
          ctx.returnFocusRef.current = false;
        }}
        onKeyDown={handleKeyDown}
        tabIndex={-1}
        {...props}
      >
        <div className="ui-select-viewport">{children}</div>
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  );
});

export function SelectLabel({ className = '', ...props }) {
  return <div className={`ui-select-label ${className}`.trim()} {...props} />;
}

export const SelectItem = forwardRef(function SelectItem(
  { className = '', value, disabled = false, children, onPointerMove, onClick, ...props },
  ref,
) {
  const ctx = useContext(SelectContext);
  const strValue = String(value);
  const selected = ctx.value !== undefined && String(ctx.value) === strValue;
  const highlighted = ctx.highlightedValue === strValue;

  return (
    <div
      ref={ref}
      role="option"
      aria-selected={selected}
      aria-disabled={disabled || undefined}
      data-value={strValue}
      data-state={selected ? 'checked' : 'unchecked'}
      data-highlighted={highlighted ? '' : undefined}
      data-disabled={disabled ? '' : undefined}
      className={`ui-select-item ${className}`.trim()}
      onPointerMove={(e) => {
        onPointerMove?.(e);
        if (!disabled && ctx.highlightedValue !== strValue) {
          ctx.setHighlightedValue(strValue);
        }
      }}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || disabled) return;
        ctx.selectValue(strValue);
      }}
      {...props}
    >
      <span className="ui-select-item-text">{children}</span>
      {selected && (
        <span className="ui-select-indicator" aria-hidden="true">
          <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
        </span>
      )}
    </div>
  );
});
SelectItem.displayName = 'SelectItem';

export function SelectSeparator({ className = '', ...props }) {
  return <div role="separator" className={`ui-select-separator ${className}`.trim()} {...props} />;
}
