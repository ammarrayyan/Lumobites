'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Bell, MessageCircle } from 'lucide-react';
import { getSessionAuthHeaders } from '@/lib/authHelper';

export default function NotificationBell({
  email,
}: {
  email: string;
  isOpen?: boolean;
  setIsOpen?: (open: boolean) => void;
}) {
  const [unreadCount, setUnreadCount] = useState(0);

  const fetchUnreadSummary = useCallback(async () => {
    if (!email) return;
    try {
      const res = await fetch(`/api/messages/inbox?summary=1&t=${Date.now()}`, {
        headers: getSessionAuthHeaders(),
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        const total = Number(data?.counts?.alertUnread || 0);
        setUnreadCount(Number.isFinite(total) ? total : 0);
      }
    } catch {
      // Ignore background poll error
    }
  }, [email]);

  useEffect(() => {
    if (!email) return;
    const t = window.setTimeout(() => {
      fetchUnreadSummary();
    }, 0);

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchUnreadSummary();
      }
    }, 10000);

    const handleRefresh = () => fetchUnreadSummary();
    window.addEventListener('focus', handleRefresh);
    window.addEventListener('lumo-inbox-updated', handleRefresh);
    document.addEventListener('visibilitychange', handleRefresh);

    return () => {
      window.clearTimeout(t);
      window.clearInterval(interval);
      window.removeEventListener('focus', handleRefresh);
      window.removeEventListener('lumo-inbox-updated', handleRefresh);
      document.removeEventListener('visibilitychange', handleRefresh);
    };
  }, [email, fetchUnreadSummary]);

  if (!email) return null;

  return (
    <div className="relative">
      <Link
        href="/messages?tab=alerts"
        data-testid="navbar-messages-bell"
        className="relative p-2 rounded-full hover:bg-gray-100 transition-transform active:scale-95 flex items-center justify-center text-gray-600 bell-btn text-decoration-none"
        aria-label="Open notifications"
      >
        <Bell size={20} />
        {unreadCount > 0 && (
          <span
            data-testid="navbar-bell-unread-badge"
            className="absolute -top-0.5 -right-0.5 bg-red-500 text-white text-[9px] font-bold min-w-[16px] h-[16px] px-1 rounded-full flex items-center justify-center border-2 border-white animate-pulse"
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </Link>
    </div>
  );
}

// Messages shortcut shown next to the bell on larger screens (phones use the bottom bar).
export function MessagesNavButton({ email, hideOnPhone = false }: { email: string; hideOnPhone?: boolean }) {
  const [unread, setUnread] = useState(0);

  const load = useCallback(async () => {
    if (!email) return;
    try {
      const res = await fetch(`/api/messages/inbox?summary=1&t=${Date.now()}`, {
        headers: getSessionAuthHeaders(),
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        const n = Number(data?.counts?.chatUnread || 0);
        setUnread(Number.isFinite(n) ? n : 0);
      }
    } catch {
      // ignore background poll error
    }
  }, [email]);

  useEffect(() => {
    if (!email) return;
    const t = window.setTimeout(load, 0);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 10000);
    window.addEventListener('focus', load);
    window.addEventListener('lumo-inbox-updated', load);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(interval);
      window.removeEventListener('focus', load);
      window.removeEventListener('lumo-inbox-updated', load);
    };
  }, [email, load]);

  if (!email) return null;

  return (
    <Link
      href="/messages"
      data-testid="navbar-messages-button"
      className={`${hideOnPhone ? 'hidden md:flex' : 'flex'} relative p-2 rounded-full hover:bg-gray-100 transition-transform active:scale-95 items-center justify-center text-gray-600 text-decoration-none`}
      aria-label="Open messages"
    >
      <MessageCircle size={20} />
      {unread > 0 && (
        <span
          data-testid="navbar-messages-unread-badge"
          className="absolute -top-0.5 -right-0.5 bg-red-500 text-white text-[9px] font-bold min-w-[16px] h-[16px] px-1 rounded-full flex items-center justify-center border-2 border-white"
        >
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </Link>
  );
}
