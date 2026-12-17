import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useModalDialog } from '../utils/useModalDialog';

/*
 * The frame every dialog and drawer sits in: a dimmed backdrop and the panel
 * in front of it, animated in and out together (timings in index.css).
 *
 * - Opening mounts the panel in its closed state, then switches it open on the
 *   next frame, so the browser runs the transition instead of skipping it.
 * - Closing switches it to the closed state and unmounts it only once the
 *   transition has ended, so the exit animation plays.
 * - Clicking the backdrop closes it, but only when the press also started
 *   outside the panel, so dragging a text selection out of it doesn't.
 * - Escape, the focus trap and returning focus come from useModalDialog.
 * - Page scrolling is locked while it is on screen.
 * - It is rendered at the end of <body>, so the page's layout (such as the
 *   spacing between <main>'s children) can't shrink it, and a dialog opened
 *   from another one sits on top of it while that one animates out.
 */

type Phase = 'closed' | 'entering' | 'open' | 'exiting';

/** Extra time past the closing transition before unmounting anyway, in case transitionend never fires. */
const EXIT_FALLBACK_MARGIN_MS = 100;

/** The longest transition (duration + delay) on an element, in ms, as index.css sets it. */
function transitionMs(el: Element | null): number {
  if (!el) return 0;
  const cs = getComputedStyle(el);
  const toMs = (list: string) => list.split(',').map((v) => parseFloat(v) * (v.trim().endsWith('ms') ? 1 : 1000) || 0);
  const durations = toMs(cs.transitionDuration);
  const delays = toMs(cs.transitionDelay);
  return Math.max(0, ...durations.map((d, i) => d + (delays[i % delays.length] ?? 0)));
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

// Several dialogs can be open at once (one opened from another), so the
// page's scrolling comes back only when the last one has gone. When scroll
// bars are always shown, hiding the page's one would shift the page sideways,
// so the same width is added as padding while it is hidden.
let scrollLocks = 0;
let savedOverflow = '';
let savedPaddingRight = '';
function lockScroll() {
  if (scrollLocks++ === 0) {
    const body = document.body;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    savedOverflow = body.style.overflow;
    savedPaddingRight = body.style.paddingRight;
    if (scrollbarWidth > 0) {
      const current = parseFloat(getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = `${current + scrollbarWidth}px`;
    }
    body.style.overflow = 'hidden';
  }
}
function unlockScroll() {
  if (--scrollLocks === 0) {
    document.body.style.overflow = savedOverflow;
    document.body.style.paddingRight = savedPaddingRight;
  }
}

interface DialogShellProps {
  open: boolean;
  /** Called by the backdrop, Escape, and any close button the dialog wires to it. */
  onClose: () => void;
  /** A drawer slides in from the right; a modal fades in. */
  variant: 'drawer' | 'modal';
  /** The id of the dialog's title. */
  labelledBy?: string;
  /** Layout of the full-screen layer, such as centring a modal. */
  layerClassName?: string;
  /** The backdrop's colour and blur. */
  backdropClassName: string;
  /** The panel's own size and styling. */
  panelClassName: string;
  children: React.ReactNode;
}

export const DialogShell: React.FC<DialogShellProps> = ({
  open,
  onClose,
  variant,
  labelledBy,
  layerClassName = '',
  backdropClassName,
  panelClassName,
  children,
}) => {
  const [phase, setPhase] = useState<Phase>(open ? 'entering' : 'closed');
  const panelRef = useModalDialog(open, onClose);
  const pressStartedOutside = useRef(false);

  // Follow the open prop: start entering or exiting when it changes.
  if (open && (phase === 'closed' || phase === 'exiting')) {
    setPhase('entering');
  } else if (!open && (phase === 'entering' || phase === 'open')) {
    setPhase(prefersReducedMotion() ? 'closed' : 'exiting');
  }

  // Entering: the panel is on the page in its closed state. Make the browser
  // lay that out, then switch to open on the next frame so it transitions.
  useEffect(() => {
    if (phase !== 'entering') return;
    void panelRef.current?.getBoundingClientRect();
    const frame = requestAnimationFrame(() => setPhase('open'));
    return () => cancelAnimationFrame(frame);
  }, [phase, panelRef]);

  // Exiting: unmount once the panel's own transition ends, or after a short
  // fallback if transitionend never comes.
  useEffect(() => {
    if (phase !== 'exiting') return;
    const panel = panelRef.current;
    const finish = () => setPhase('closed');
    const onEnd = (e: TransitionEvent) => {
      if (e.target === panel) finish();
    };
    panel?.addEventListener('transitionend', onEnd);
    const fallback = window.setTimeout(finish, transitionMs(panel) + EXIT_FALLBACK_MARGIN_MS);
    return () => {
      panel?.removeEventListener('transitionend', onEnd);
      window.clearTimeout(fallback);
    };
  }, [phase, panelRef]);

  const mounted = phase !== 'closed';
  useEffect(() => {
    if (!mounted) return;
    lockScroll();
    return unlockScroll;
  }, [mounted]);

  if (!mounted) return null;

  const isOutside = (target: EventTarget | null) =>
    !(target instanceof Node && panelRef.current?.contains(target));

  return createPortal(
    <div
      className={`dialog-layer dialog-layer-${variant} fixed inset-0 z-50 ${layerClassName}`}
      data-open={phase === 'open' ? '' : undefined}
      // A closing dialog can't be clicked or focused while it animates out.
      inert={phase === 'exiting'}
      onMouseDown={(e) => {
        pressStartedOutside.current = isOutside(e.target);
      }}
      onClick={(e) => {
        if (open && pressStartedOutside.current && isOutside(e.target)) onClose();
        pressStartedOutside.current = false;
      }}
    >
      <div className={`dialog-backdrop absolute inset-0 ${backdropClassName}`} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        // A modal sits above the backdrop in the layer's flow; a drawer places itself (fixed).
        className={`dialog-panel ${variant === 'modal' ? 'relative' : ''} ${panelClassName} focus:outline-none`}
      >
        {children}
      </div>
    </div>,
    document.body
  );
};
