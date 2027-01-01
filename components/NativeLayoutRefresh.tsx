'use client';

import { useEffect } from 'react';

/**
 * Native app only. On a cold start the phone can measure the screen edges (safe area)
 * before the page is fully settled, leaving blank bands at the top and bottom until the
 * user switches tabs. Nudge the browser to re-measure a few times right after opening
 * and whenever the app comes back to the front.
 */
export default function NativeLayoutRefresh() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const isNative = (window as any).Capacitor?.isNativePlatform?.() === true;
    if (!isNative) return;

    const timers: ReturnType<typeof setTimeout>[] = [];
    const resetZoom = () => {
      // If the phone left the page slightly zoomed in, rewrite the viewport tag to snap it back to 100%.
      const scale = window.visualViewport?.scale ?? 1;
      if (Math.abs(scale - 1) < 0.01) return;
      const meta = document.querySelector('meta[name="viewport"]');
      if (!meta) return;
      const original = meta.getAttribute('content') || '';
      meta.setAttribute('content', 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover');
      timers.push(setTimeout(() => meta.setAttribute('content', original), 150));
    };
    const remeasure = () => {
      try {
        resetZoom();
        window.dispatchEvent(new Event('resize'));
        window.scrollTo(0, 0);
        void document.body.offsetHeight;
      } catch {
        // ignore
      }
    };
    const burst = () => {
      [50, 400, 1200, 2500].forEach((ms) => timers.push(setTimeout(remeasure, ms)));
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') burst();
    };

    burst();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', burst);
    return () => {
      timers.forEach(clearTimeout);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', burst);
    };
  }, []);

  return null;
}
