import { createFocusTrap, type FocusTrap } from 'focus-trap';

/**
 * Behaviour for every bottom sheet in the app, added from outside so no sheet's markup changes:
 *  - keyboard / screen-reader focus stays inside the open sheet (focus-trap);
 *  - on touch screens, dragging the sheet header down closes it, through the sheet's own close
 *    button, so a sheet that refuses to close (busy, unsaved) simply springs back.
 * Sheets are recognised by the existing `.sheet-overlay > .sheet` structure.
 */

const DRAG_CLOSE_DISTANCE = 90;
const DRAG_CLOSE_SPEED = 0.5; // px per ms, with at least DRAG_FLICK_MIN_DISTANCE moved
const DRAG_FLICK_MIN_DISTANCE = 30;
const DRAG_START_DISTANCE = 6;

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function wireSheet(overlay: HTMLElement): (() => void) | null {
  const sheet = overlay.querySelector<HTMLElement>(':scope > .sheet');
  if (!sheet) return null;
  const cleanups: Array<() => void> = [];

  // Focus trap. No initial focus is forced, so opening a sheet never pops the keyboard up on its own.
  if (!sheet.hasAttribute('tabindex')) sheet.tabIndex = -1;
  let trap: FocusTrap | null = null;
  try {
    trap = createFocusTrap(sheet, {
      fallbackFocus: sheet,
      initialFocus: false,
      escapeDeactivates: false,
      clickOutsideDeactivates: false,
      allowOutsideClick: true,
      returnFocusOnDeactivate: false,
      preventScroll: true,
    });
    trap.activate();
    cleanups.push(() => trap?.deactivate({ returnFocus: false }));
  } catch {
    trap = null;
  }

  // Swipe the header down to close.
  const head = sheet.querySelector<HTMLElement>(':scope > .sheet-head');
  const closeButton = head?.querySelector<HTMLButtonElement>('.sheet-close') ?? null;
  if (head && closeButton) {
    let pointerId = -1;
    let startY = 0;
    let startTime = 0;
    let offset = 0;
    let dragging = false;
    let timers: number[] = [];

    const later = (fn: () => void, ms: number) => {
      const id = window.setTimeout(fn, ms);
      timers.push(id);
    };

    const springBack = () => {
      sheet.style.transition = prefersReducedMotion() ? 'none' : 'transform 0.18s ease-out';
      sheet.style.transform = '';
      later(() => {
        sheet.style.transition = '';
      }, 220);
    };

    const finish = (event: PointerEvent) => {
      if (!dragging || event.pointerId !== pointerId) return;
      dragging = false;
      const elapsed = Math.max(1, event.timeStamp - startTime);
      const closes = event.type === 'pointerup'
        && (offset > DRAG_CLOSE_DISTANCE || (offset > DRAG_FLICK_MIN_DISTANCE && offset / elapsed > DRAG_CLOSE_SPEED));
      if (!closes) {
        springBack();
        return;
      }
      sheet.style.transition = prefersReducedMotion() ? 'none' : 'transform 0.16s ease-in';
      sheet.style.transform = 'translateY(100%)';
      later(() => {
        closeButton.click();
        // A sheet that stayed open (disabled close, confirmation) comes back.
        later(() => {
          if (sheet.isConnected) springBack();
        }, 300);
      }, prefersReducedMotion() ? 0 : 150);
    };

    const onDown = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || dragging) return;
      if ((event.target as HTMLElement | null)?.closest('button, a, input, select, textarea')) return;
      dragging = true;
      pointerId = event.pointerId;
      startY = event.clientY;
      startTime = event.timeStamp;
      offset = 0;
    };

    const onMove = (event: PointerEvent) => {
      if (!dragging || event.pointerId !== pointerId) return;
      offset = Math.max(0, event.clientY - startY);
      if (offset < DRAG_START_DISTANCE) return;
      sheet.style.transition = 'none';
      sheet.style.transform = `translateY(${offset}px)`;
    };

    head.addEventListener('pointerdown', onDown);
    head.addEventListener('pointermove', onMove);
    head.addEventListener('pointerup', finish);
    head.addEventListener('pointercancel', finish);
    cleanups.push(() => {
      head.removeEventListener('pointerdown', onDown);
      head.removeEventListener('pointermove', onMove);
      head.removeEventListener('pointerup', finish);
      head.removeEventListener('pointercancel', finish);
      timers.forEach((id) => window.clearTimeout(id));
      timers = [];
    });
  }

  return () => cleanups.forEach((cleanup) => cleanup());
}

/** Starts watching the page for sheets. Returns a function that stops and cleans up everything. */
export function installSheetBehavior(root: HTMLElement = document.body): () => void {
  const wired = new Map<HTMLElement, () => void>();
  let frame = 0;

  const sync = () => {
    frame = 0;
    for (const [overlay, cleanup] of wired) {
      if (!overlay.isConnected) {
        cleanup();
        wired.delete(overlay);
      }
    }
    root.querySelectorAll<HTMLElement>('.sheet-overlay').forEach((overlay) => {
      if (wired.has(overlay)) return;
      const cleanup = wireSheet(overlay);
      if (cleanup) wired.set(overlay, cleanup);
    });
  };

  const observer = new MutationObserver(() => {
    if (!frame) frame = requestAnimationFrame(sync);
  });
  observer.observe(root, { childList: true, subtree: true });
  sync();

  return () => {
    observer.disconnect();
    if (frame) cancelAnimationFrame(frame);
    wired.forEach((cleanup) => cleanup());
    wired.clear();
  };
}
