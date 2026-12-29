'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { getSignedInUserEmail, getSessionAuthHeaders } from '@/lib/authHelper';

interface BottomNavTab {
  label: string;
  ariaLabel: string;
  lines: string[];
  href: string;
  isActive: boolean;
  isRaised?: boolean;
  badge?: number;
}

export default function MobileBottomNav() {
  const pathname = usePathname();
  const router = useRouter();

  const isFoodActive = pathname === '/scan' || pathname === '/supplies';
  const isShelterActive = pathname.startsWith('/adoption/shelter');

  const [chatUnread, setChatUnread] = useState(0);
  const fetchChatUnread = useCallback(async () => {
    try {
      if (!getSignedInUserEmail()) {
        setChatUnread(0);
        return;
      }
      const res = await fetch(`/api/messages/inbox?summary=1&t=${Date.now()}`, {
        headers: getSessionAuthHeaders(),
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        const n = Number(data?.counts?.chatUnread || 0);
        setChatUnread(Number.isFinite(n) ? n : 0);
      }
    } catch {
      // ignore background poll errors
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(fetchChatUnread, 0);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') fetchChatUnread();
    }, 15000);
    window.addEventListener('focus', fetchChatUnread);
    window.addEventListener('lumo-inbox-updated', fetchChatUnread);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(interval);
      window.removeEventListener('focus', fetchChatUnread);
      window.removeEventListener('lumo-inbox-updated', fetchChatUnread);
    };
  }, [fetchChatUnread, pathname]);

  const tabs: BottomNavTab[] = [
    {
      label: 'Messages',
      ariaLabel: 'Messages',
      lines: ['Messages'],
      href: '/messages',
      isActive: pathname.startsWith('/messages'),
      badge: chatUnread,
    },
    {
      label: 'Sitter',
      ariaLabel: 'Sitter',
      lines: ['Sitter'],
      href: '/petsitting?tab=sitter',
      isActive: pathname === '/petsitting',
    },
    {
      label: 'Home',
      ariaLabel: 'Home',
      lines: ['Home'],
      href: '/',
      isActive: pathname === '/',
      isRaised: true,
    },
    {
      label: 'Partner Shelter',
      ariaLabel: 'Partner Shelter',
      lines: ['Partner', 'Shelter'],
      href: '/adoption/shelter',
      isActive: isShelterActive,
    },
    {
      label: 'Pet Food',
      ariaLabel: 'Pet Food',
      lines: ['Pet Food'],
      href: '/scan',
      isActive: isFoodActive,
    },
  ];

  const currentActiveIndex = tabs.findIndex(tab => tab.isActive);
  const [tappedState, setTappedState] = useState<{ pathname: string; idx: number } | null>(null);
  const tappedIndex = tappedState && tappedState.pathname === pathname ? tappedState.idx : null;

  // App resume recovery: reset any stuck state when returning from background
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleResume = () => {
      setTappedState(null);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleResume();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handleResume);
    window.addEventListener('focus', handleResume);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handleResume);
      window.removeEventListener('focus', handleResume);
    };
  }, []);

  const handleTabClick = (e: React.MouseEvent, href: string, idx: number) => {
    e.preventDefault();
    if (typeof window !== 'undefined' && window.location.pathname + window.location.search === href) return;
    setTappedState({ pathname, idx });
    router.push(href);
  };

  const activeIndex = tappedIndex !== null ? tappedIndex : currentActiveIndex;
  const isRaisedActive = false;

  return (
    <nav
      aria-label="Mobile navigation"
      data-testid="mobile-bottom-nav"
      className="lg:hidden px-2 flex items-center justify-between w-full relative select-none"
      style={{
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        height: 'calc(72px + env(safe-area-inset-bottom, 0px))',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        zIndex: 9999,
        backgroundColor: '#FFFFFF',
        borderRadius: 0,
        borderTop: '1px solid #E8DDD4',
        pointerEvents: 'auto',
      }}
    >
      {/* Crisp Flat Active Pill */}
      {activeIndex >= 0 && !isRaisedActive && (
        <div 
          className="absolute pointer-events-none transition-all duration-200 ease-out"
          style={{
            top: '5px',
            bottom: 'calc(5px + env(safe-area-inset-bottom, 0px))',
            width: `calc(${(100 / tabs.length)}% - 4px)`,
            left: `calc(${activeIndex * (100 / tabs.length)}% + 2px)`,
            borderRadius: '24px',
            backgroundColor: '#F7F3EE',
            border: '1px solid #E8DDD4',
            zIndex: 1,
          }}
        />
      )}

      {tabs.map((tab, idx) => {
        const isActive = activeIndex === idx;

        return (
          <Link
            key={tab.label}
            href={tab.href}
            prefetch={false}
            aria-label={tab.ariaLabel}
            onClick={(e) => handleTabClick(e, tab.href, idx)}
            className="relative flex flex-col items-center justify-center h-full flex-1 min-w-0 cursor-pointer gap-0.5 select-none z-10 px-0.5"
            style={{ textDecoration: 'none' }}
          >
            {!!tab.badge && tab.badge > 0 && (
              <span
                data-testid="bottom-nav-messages-badge"
                className="absolute top-2.5 right-1.5 z-20 bg-red-500 text-white text-[9px] font-bold min-w-[16px] h-[16px] px-1 rounded-full flex items-center justify-center border-2 border-white"
              >
                {tab.badge > 9 ? '9+' : tab.badge}
              </span>
            )}

            {/* Two-line compact label (no clipping/truncation at 360px+) */}
            <span
              className="text-[12px] sm:text-[12.5px] font-medium tracking-tight leading-[1.15] text-center select-none relative z-10 transition-colors duration-150 flex flex-col items-center"
              style={{
                color: isActive ? '#8B5E3C' : '#6B5646',
                fontWeight: isActive ? 700 : 500,
              }}
            >
              {tab.lines.map((line) => (
                <span key={line} className="whitespace-nowrap">
                  {line}
                </span>
              ))}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

