'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Bell } from 'lucide-react';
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
        const total = Number(data?.counts?.totalUnread || 0);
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
        href="/messages"
        data-testid="navbar-messages-bell"
        className="relative p-2 rounded-full hover:bg-gray-100 transition-transform active:scale-95 flex items-center justify-center text-gray-600 bell-btn text-decoration-none"
        aria-label="Open messages and notifications inbox"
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
