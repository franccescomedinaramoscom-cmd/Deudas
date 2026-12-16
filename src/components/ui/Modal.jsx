import React, { useEffect, useId, useRef } from 'react';
import { AlertCircleIcon, CloseIcon } from './Icons.jsx';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function Modal({
  title,
  subtitle = '',
  onClose,
  busy = false,
  wide = false,
  errorText = '',
  children
}) {
  const titleId = useId();
  const dialogRef = useRef(null);
  const previousFocusRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const busyRef = useRef(busy);
  onCloseRef.current = onClose;
  busyRef.current = busy;

  useEffect(() => {
    previousFocusRef.current = document.activeElement;
    const dialogEl = dialogRef.current;

    const raf = requestAnimationFrame(() => {
      if (!dialogEl) return;
      const focusables = dialogEl.querySelectorAll(FOCUSABLE_SELECTOR);
      if (focusables.length > 0) {
        (dialogEl.querySelector("input, select") || focusables[0]).focus();
      } else {
        dialogEl.focus();
      }
    });

    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        if (!busyRef.current) {
          e.preventDefault();
          onCloseRef.current();
        }
        return;
      }

      if (e.key === 'Tab' && dialogEl) {
        const focusables = Array.from(dialogEl.querySelectorAll(FOCUSABLE_SELECTOR));
        if (!focusables.length) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !dialogEl.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !dialogEl.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', handleKeyDown);
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus();
      }
    };
  }, []);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={e => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={'modal' + (wide ? ' modal-wide' : '')}
      >
        <div className="modal-head">
          <div className="modal-title-group">
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p className="modal-subtitle">{subtitle}</p>}
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            disabled={busy}
            aria-label="Cerrar ventana"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        {errorText && (
          <div className="inline-alert inline-alert-danger" role="alert">
            <AlertCircleIcon size={16} />
            <span>{errorText}</span>
          </div>
        )}

        <div className="modal-body">{children}</div>
      </section>
    </div>
  );
}
