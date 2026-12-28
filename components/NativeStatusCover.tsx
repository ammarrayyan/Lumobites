'use client';

import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';

/**
 * In the iPhone/Android app the page runs under the clock/battery area, but the browser engine
 * may report that area as 0px tall. Give the cream strip behind the clock a real height
 * (at least 59px, or the real safe-area size when it is larger) so scrolling content never shows
 * through behind the clock. Does nothing on the website.
 */
export default function NativeStatusCover() {
  useEffect(() => {
    try {
      if (!Capacitor.isNativePlatform()) return;
      document.documentElement.style.setProperty('--lumo-status-cover', 'max(env(safe-area-inset-top, 0px), 59px)');
    } catch {}
  }, []);
  return null;
}
