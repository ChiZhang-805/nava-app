import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { reducedMotionPreferred, resistedSheetOffset, selectionHaptic, sheetDismissProgress, shouldDismissSheet } from "../services/appleMotion";
import "./bottom-sheet.css";

type BottomSheetProps = {
  children: ReactNode;
  label: string;
  closeLabel: string;
  onClose: () => void;
  busy?: boolean;
  className?: string;
};

const focusable = 'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** One presentation boundary for compact, non-dimming app sheets. Mount while open. */
export default function BottomSheet({ children, label, closeLabel, onClose, busy = false, className = "" }: BottomSheetProps) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const previousFocusRef = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const dialogRef = useRef<HTMLElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const grabberRef = useRef<HTMLButtonElement>(null);
  const callbacks = useRef({ onClose, busy });
  callbacks.current = { onClose, busy };
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [closing, setClosing] = useState(false);
  const drag = useRef<{ id: number; y: number; distance: number; lastY: number; lastTime: number; velocityY: number; armed: boolean } | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ignoreClick = useRef(false);

  const dismiss = () => {
    if (callbacks.current.busy || closeTimer.current) return;
    setClosing(true);
    const duration = reducedMotionPreferred() ? 0 : 210;
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null;
      if (!callbacks.current.busy) callbacks.current.onClose();
      else setClosing(false);
    }, duration);
  };
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;

  useEffect(() => {
    setHost(anchorRef.current?.closest<HTMLElement>(".phone-frame") ?? document.body);
    return () => { if (closeTimer.current) clearTimeout(closeTimer.current); };
  }, []);

  useEffect(() => {
    if (!host || !dialogRef.current) return;
    const previousFocus = previousFocusRef.current;
    const portal = dialogRef.current.parentElement;
    // Preserve both keyboard and VoiceOver modality while leaving the screen visually unchanged.
    const siblings = Array.from(host.children).filter((node): node is HTMLElement => node instanceof HTMLElement && node !== portal);
    const originalInert = siblings.map((node) => node.inert);
    grabberRef.current?.focus({ preventScroll: true });
    siblings.forEach((node) => { node.inert = true; });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        dismissRef.current();
      }
      if (event.key !== "Tab") return;
      const elements = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(focusable) ?? []).filter((node) => node.getClientRects().length > 0);
      const first = elements[0];
      const last = elements[elements.length - 1];
      if (!first) { event.preventDefault(); dialogRef.current?.focus(); return; }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      siblings.forEach((node, index) => { node.inert = originalInert[index]; });
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [host]);

  const endDrag = (event: PointerEvent<HTMLButtonElement>, cancelled = false) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    drag.current = null;
    ignoreClick.current = current.distance > 6;
    dialogRef.current?.removeAttribute("data-dragging");
    dialogRef.current?.removeAttribute("data-dismiss-armed");
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    const viewportHeight = layerRef.current?.clientHeight || window.innerHeight;
    if (!cancelled && shouldDismissSheet(current.distance, current.velocityY, viewportHeight)) {
      dismiss();
      return;
    }
    dialogRef.current?.style.setProperty("--sheet-drag-y", "0px");
    layerRef.current?.style.setProperty("--sheet-drag-progress", "0");
  };

  return <>
    <span ref={anchorRef} hidden />
    {host && createPortal(
      <div ref={layerRef} className={`nava-bottom-sheet-layer${host === document.body ? " is-viewport" : ""}`} onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}>
        <section ref={dialogRef} className={`nava-bottom-sheet ${className}`} role="dialog" aria-modal="true" aria-label={label} aria-busy={busy || undefined} tabIndex={-1}
          data-closing={closing || undefined}>
          <button ref={grabberRef} type="button" className="nava-bottom-sheet-grabber" aria-label={closeLabel} aria-disabled={busy || undefined}
            onClick={() => { if (ignoreClick.current) { ignoreClick.current = false; return; } dismiss(); }}
            onPointerDown={(event) => {
              if (busy || !event.isPrimary || event.button !== 0) return;
              ignoreClick.current = false;
              const now = performance.now();
              drag.current = { id: event.pointerId, y: event.clientY, distance: 0, lastY: event.clientY, lastTime: now, velocityY: 0, armed: false };
              dialogRef.current?.setAttribute("data-dragging", "true");
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              const current = drag.current;
              if (!current || current.id !== event.pointerId) return;
              const now = performance.now();
              const elapsed = Math.max(1, now - current.lastTime);
              const instantaneousVelocity = (event.clientY - current.lastY) / elapsed;
              current.velocityY = current.velocityY * .58 + instantaneousVelocity * .42;
              current.lastY = event.clientY;
              current.lastTime = now;
              current.distance = Math.max(0, event.clientY - current.y);
              const viewportHeight = layerRef.current?.clientHeight || window.innerHeight;
              const offset = resistedSheetOffset(event.clientY - current.y, viewportHeight);
              const progress = sheetDismissProgress(current.distance, viewportHeight);
              const armed = shouldDismissSheet(current.distance, current.velocityY, viewportHeight);
              dialogRef.current?.style.setProperty("--sheet-drag-y", `${offset}px`);
              layerRef.current?.style.setProperty("--sheet-drag-progress", String(progress));
              if (armed !== current.armed) {
                current.armed = armed;
                dialogRef.current?.toggleAttribute("data-dismiss-armed", armed);
                selectionHaptic(armed ? "medium" : "light");
              }
            }}
            onPointerUp={(event) => endDrag(event)} onPointerCancel={(event) => endDrag(event, true)}>
            <span aria-hidden="true" />
          </button>
          <div className="nava-bottom-sheet-content">{children}</div>
        </section>
      </div>, host)}
  </>;
}
