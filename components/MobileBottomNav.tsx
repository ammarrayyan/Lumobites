'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Home, PawPrint, MapPin, Utensils, Building2 } from 'lucide-react';

interface BottomNavTab {
  label: string;
  ariaLabel: string;
  lines: string[];
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  href: string;
  isActive: boolean;
  isRaised?: boolean;
}

export default function MobileBottomNav() {
  const pathname = usePathname();
  const router = useRouter();

  const isFoodActive = pathname === '/scan' || pathname === '/supplies';
  const isShelterActive = pathname.startsWith('/adoption');

  const tabs: BottomNavTab[] = [
    {
      label: 'Become a Sitter',
      ariaLabel: 'Become a Sitter',
      lines: ['Become a', 'Sitter'],
      icon: PawPrint,
      href: '/petsitting?tab=sitter',
      isActive: pathname === '/petsitting',
    },
    {
      label: 'Report Lost/Found',
      ariaLabel: 'Report Lost or Found Pet',
      lines: ['Report', 'Lost/Found'],
      icon: MapPin,
      href: '/lost-pets?action=report',
      isActive: pathname.startsWith('/lost-pets'),
    },
    {
      label: 'Home',
      ariaLabel: 'Home',
      lines: ['Home'],
      icon: Home,
      href: '/',
      isActive: pathname === '/',
      isRaised: true,
    },
    {
      label: 'Partner Shelter',
      ariaLabel: 'Partner Shelter',
      lines: ['Partner', 'Shelter'],
      icon: Building2,
      href: '/adoption/shelter',
      isActive: isShelterActive,
    },
    {
      label: 'Pet Food',
      ariaLabel: 'Pet Food',
      lines: ['Pet Food'],
      icon: Utensils,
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

  const activeIndex = tappedIndex !== null ? tappedIndex : (currentActiveIndex >= 0 ? currentActiveIndex : 2);
  const isRaisedActive = activeIndex >= 0 && tabs[activeIndex]?.isRaised;

  return (
    <nav
      aria-label="Mobile navigation"
      data-testid="mobile-bottom-nav"
      className="lg:hidden px-1 flex items-center justify-between w-[calc(100%-12px)] max-w-[430px] h-[72px] relative select-none"
      style={{
        position: 'fixed',
        bottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 9999,
        backgroundColor: '#FFFFFF',
        borderRadius: '36px',
        border: '1px solid #E8DDD4',
        pointerEvents: 'auto',
      }}
    >
      {/* Crisp Flat Active Pill */}
      {activeIndex >= 0 && !isRaisedActive && (
        <div 
          className="absolute pointer-events-none transition-all duration-200 ease-out"
          style={{
            top: '5px',
            bottom: '5px',
            width: `calc(${100 / tabs.length}% + 4px)`,
            left: `calc(${activeIndex * (100 / tabs.length)}% - 2px)`,
            borderRadius: '24px',
            backgroundColor: '#F7F3EE',
            border: '1px solid #E8DDD4',
            zIndex: 1,
          }}
        />
      )}

      {tabs.map((tab, idx) => {
        const Icon = tab.icon;
        const isActive = activeIndex === idx;

        if (tab.isRaised) {
          return (
            <Link
              key={tab.label}
              href={tab.href}
              prefetch={false}
              onClick={(e) => handleTabClick(e, tab.href, idx)}
              className="relative flex flex-col items-center justify-center h-full flex-1 cursor-pointer select-none group z-20"
              style={{ textDecoration: 'none' }}
              aria-label="Home"
            >
              {/* Elevated Flat Circular Button */}
              <div 
                className="w-[50px] h-[50px] rounded-full flex items-center justify-center transition-colors duration-150"
                style={{
                  transform: 'translateY(-14px)',
                  background: isActive ? '#8B5E3C' : '#FAF5EE',
                  border: isActive ? '3px solid #FFFFFF' : '2px solid #E8DDD4',
                }}
              >
                <Icon
                  className="w-[23px] h-[23px] transition-colors duration-150"
                  style={{
                    color: isActive ? '#FFFFFF' : '#8B5E3C',
                    fill: isActive ? 'currentColor' : 'none',
                    strokeWidth: 2,
                  }}
                />
              </div>

              {/* Label */}
              <span
                className="text-[11px] sm:text-[11.5px] font-bold tracking-tight select-none transition-colors duration-150"
                style={{
                  marginTop: '-11px',
                  color: isActive ? '#5C381E' : '#666666',
                }}
              >
                {tab.label}
              </span>
            </Link>
          );
        }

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
            {/* Icon */}
            <Icon
              className="w-[18px] h-[18px] shrink-0 relative z-10 transition-colors duration-150"
              style={{
                color: isActive ? '#191919' : '#666666',
                fill: isActive ? 'currentColor' : 'none',
                strokeWidth: 2,
              }}
            />

            {/* Two-line compact label (no clipping/truncation at 360px+) */}
            <span
              className="text-[10px] sm:text-[10.5px] font-bold tracking-tight leading-[1.12] text-center select-none relative z-10 transition-colors duration-150 flex flex-col items-center"
              style={{
                color: isActive ? '#191919' : '#666666',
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

