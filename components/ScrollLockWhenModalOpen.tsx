'use client';

import { useEffect } from 'react';

// When a pop-up / sheet with a dark backdrop is open, stop the page behind it from scrolling.
export default function ScrollLockWhenModalOpen() {
  useEffect(() => {
    let locked = false;
    let prevBody = '';
    let prevHtml = '';

    const hasOpenModal = () => {
      const nodes = document.querySelectorAll<HTMLElement>(
        '[role="dialog"][aria-modal="true"], [class*="fixed"][class*="inset-0"][class*="bg-black"], .modal-overlay, [data-testid="pet-details-sheet"]'
      );
      for (const el of Array.from(nodes)) {
        const cs = window.getComputedStyle(el);
        if (cs.position === 'fixed' && cs.display !== 'none' && cs.visibility !== 'hidden' && el.offsetHeight > 0) {
          return true;
        }
      }
      return false;
    };

    const apply = () => {
      const shouldLock = hasOpenModal();
      if (shouldLock === locked) return;
      locked = shouldLock;
      const body = document.body;
      const html = document.documentElement;
      if (shouldLock) {
        prevBody = body.style.overflow;
        prevHtml = html.style.overflow;
        body.style.overflow = 'hidden';
        html.style.overflow = 'hidden';
      } else {
        body.style.overflow = prevBody;
        html.style.overflow = prevHtml;
      }
    };

    let raf = 0;
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(apply);
    };

    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
    schedule();

    return () => {
      observer.disconnect();
      cancelAnimationFrame(raf);
      if (locked) {
        document.body.style.overflow = prevBody;
        document.documentElement.style.overflow = prevHtml;
      }
    };
  }, []);

  return null;
}
