'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import NotificationBell from './NotificationBell';
import ShareButton from './ShareButton';
import { Footprints, MessageSquare, Settings, LogOut, Sparkles, Utensils, Bell, Check, Globe, Menu, X, Building2, HelpCircle, User, MapPin, ChevronDown, Calendar, PawPrint, Crown } from 'lucide-react';
import { app, getToken, getMessaging } from '@/lib/firebase';
import { getSignedInUserEmail, getSessionAuthHeaders, clearStaleClientAuth, signOutUser } from '@/lib/authHelper';
import { useScrollLock } from '@/lib/useScrollLock';
import { FEATURES_ENABLED } from '@/lib/featureFlags';

const getInitialProEmail = () => {
  try {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('lumo_pro_email') || '';
    }
  } catch (e) {}
  return '';
};

const getInitialSitterEmail = () => {
  try {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('lumo_sitter_email') || '';
    }
  } catch (e) {}
  return '';
};

const getInitialIsSignedIn = () => {
  try {
    if (typeof window !== 'undefined') {
      const email = getSignedInUserEmail();
      const isAdminBypass = localStorage.getItem('lumo_admin_bypass') === 'true';
      const isOwnerEmail = email?.toLowerCase().trim() === 'premierpetnutritionllc@gmail.com' || email?.toLowerCase().trim() === 'reviewer@lumobites.net';
      return !!(isAdminBypass || isOwnerEmail || email);
    }
  } catch (e) {}
  return false;
};

const getInitialIsPro = () => {
  try {
    if (typeof window !== 'undefined') {
      const email = localStorage.getItem('lumo_pro_email');
      const isAdminBypass = localStorage.getItem('lumo_admin_bypass') === 'true';
      const isOwnerEmail = email?.toLowerCase().trim() === 'premierpetnutritionllc@gmail.com' || email?.toLowerCase().trim() === 'reviewer@lumobites.net';
      return !!(isAdminBypass || isOwnerEmail);
    }
  } catch (e) {}
  return false;
};

interface NavbarProps {
  initialEmail?: string;
}

export default function Navbar({ initialEmail = '' }: NavbarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const [isBellOpen, setIsBellOpen] = useState(false);
  const [showPushBanner, setShowPushBanner] = useState(false);

  // Toggle hamburger — close bell if open
  const handleHamburgerClick = () => {
    setIsBellOpen(false);
    setShowProMenu(false);
    setIsOpen(!isOpen);
  };

  // Toggle bell — close hamburger if open
  const handleBellClick = (openState: boolean) => {
    setIsOpen(false);
    setShowProMenu(false);
    setIsBellOpen(openState);
  };

  // Toggle sign in — close everything else
  const handleSignInClick = (show: boolean) => {
    setIsOpen(false);
    setIsBellOpen(false);
    setShowProMenu(false);
    setShowUpgradeMenu(false);
    if (show && typeof window !== 'undefined' && !signInEmail) {
      const saved = getSignedInUserEmail();
      if (saved) setSignInEmail(saved);
    }
    setShowSignInModal(show);
  };

  // Toggle upgrade menu — close everything else
  const handleUpgradeMenuClick = (show: boolean) => {
    setIsOpen(false);
    setIsBellOpen(false);
    setShowProMenu(false);
    setShowUpgradeMenu(show);
  };
  const [isPro, setIsPro] = useState(() => {
    if (initialEmail) {
      const isOwnerEmail = initialEmail.toLowerCase().trim() === 'premierpetnutritionllc@gmail.com' || initialEmail.toLowerCase().trim() === 'reviewer@lumobites.net';
      if (isOwnerEmail) return true;
    }
    return false;
  });
  const [isSignedIn, setIsSignedIn] = useState(!!initialEmail);
  const [proEmail, setProEmail] = useState(initialEmail);
  const [sitterEmail, setSitterEmail] = useState('');
  const [shelterEmail, setShelterEmail] = useState('');
  const [showProMenu, setShowProMenu] = useState(false);
  const [showDesktopMoreMenu, setShowDesktopMoreMenu] = useState(false);
  const [showUpgradeMenu, setShowUpgradeMenu] = useState(false);
  const [showSignInModal, setShowSignInModal] = useState(false);
  useScrollLock(isOpen || showSignInModal);
  const [signInStep, setSignInStep] = useState<'email' | 'code'>('email');
  const [signInEmail, setSignInEmail] = useState('');
  const [signInCode, setSignInCode] = useState('');
  const [signInError, setSignInError] = useState('');
  const [signInLoading, setSignInLoading] = useState(false);
  const [alreadyProMsg, setAlreadyProMsg] = useState(false);
  const [currentLang, setCurrentLang] = useState('en');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [hasTermsAccepted, setHasTermsAccepted] = useState(true);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const accepted = localStorage.getItem('lumo_terms_accepted') === 'true';
      setHasTermsAccepted(accepted);
    }
  }, [showSignInModal]);

  const checkProStatusForVerifiedEmail = (verifiedEmail: string) => {
    if (typeof window === 'undefined' || !verifiedEmail) return;
    const isOwnerEmail =
      verifiedEmail.toLowerCase().trim() === 'premierpetnutritionllc@gmail.com' ||
      verifiedEmail.toLowerCase().trim() === 'reviewer@lumobites.net';
    if (isOwnerEmail) {
      setIsPro(true);
      return;
    }

    fetch('/api/stripe/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: verifiedEmail }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data?.isPro) {
          setIsPro(true);
        } else {
          setIsPro(false);
        }
      })
      .catch((err) => {
        console.error('[Lumo Subscription] Failed to sync status with Supabase:', err);
      });
  };

  const verifyServerSession = async () => {
    if (typeof window === 'undefined') return;
    try {
      const res = await fetch('/api/account/session', {
        method: 'GET',
        headers: getSessionAuthHeaders(),
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();

      if (data && data.signedIn && data.email) {
        const verifiedEmail = String(data.email).toLowerCase().trim();
        if (data.sessionToken) {
          localStorage.setItem('lumo_account_session_token', data.sessionToken);
        }
        localStorage.setItem('lumo_pro_email', verifiedEmail);
        document.cookie = `lumo_pro_email=${encodeURIComponent(verifiedEmail)}; path=/; max-age=2592000; SameSite=Lax`;

        setProEmail(verifiedEmail);
        setSitterEmail(localStorage.getItem('lumo_sitter_email') || '');
        setShelterEmail(localStorage.getItem('lumo_shelter_email') || '');
        setIsSignedIn(true);
        checkProStatusForVerifiedEmail(verifiedEmail);
      } else {
        // Server confirmed no valid session — clear any stale localStorage/cookies
        clearStaleClientAuth();
        setIsPro(false);
        setIsSignedIn(false);
        setProEmail('');
        setSitterEmail('');
        setShelterEmail('');
        setShowProMenu(false);
      }
    } catch (err) {
      console.error('[Navbar] Failed to verify session with server:', err);
    }
  };

  const syncStatus = () => {
    if (typeof window === 'undefined') return;
    verifyServerSession();
  };

  useEffect(() => {
    verifyServerSession();
    
    if (typeof window !== 'undefined' && window.location.search.includes('signin=true')) {
      setShowSignInModal(true);
      setSignInStep('email');
      setSignInError('');
    }
    
    const match = document.cookie.match(/(?:^|;)\s*googtrans=([^;]*)/);
    if (match) {
      const parts = match[1].split('/');
      if (parts.length > 2) {
        const langCode = parts[2];
        setCurrentLang(langCode);
        document.documentElement.dir = langCode === 'ar' ? 'rtl' : 'ltr';
      }
    }
    
    // Add listeners for custom state synchronization
    window.addEventListener('lumo-pro-update', syncStatus);
    window.addEventListener('storage', syncStatus);

    const handleOpenSignIn = () => {
      handleSignInClick(true);
      setSignInStep('email');
      setSignInError('');
    };
    window.addEventListener('lumo-open-signin', handleOpenSignIn);

    return () => {
      window.removeEventListener('lumo-pro-update', syncStatus);
      window.removeEventListener('storage', syncStatus);
      window.removeEventListener('lumo-open-signin', handleOpenSignIn);
    };
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const email = proEmail || sitterEmail || localStorage.getItem('lumo_pro_email') || localStorage.getItem('lumo_sitter_email');
      const dismissed = localStorage.getItem('lumo_push_banner_dismissed') === 'true';
      const supportsPush = 'Notification' in window && 'serviceWorker' in navigator;
      
      if (email && !dismissed && supportsPush && Notification.permission === 'default') {
        setShowPushBanner(true);
      } else {
        setShowPushBanner(false);
      }
    }
  }, [isSignedIn, proEmail, sitterEmail]);

  const handleEnableNotifications = async () => {
    try {
      if (!('Notification' in window)) return;
      const permission = await Notification.requestPermission();
      if (permission === 'granted') {
        const messaging = getMessaging(app);
        const token = await getToken(messaging, {
          vapidKey: process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY
        });
        
        if (token) {
          const email = proEmail || sitterEmail || localStorage.getItem('lumo_pro_email') || localStorage.getItem('lumo_sitter_email');
          if (email) {
            await fetch('/api/push/register', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ email, token, device: navigator.userAgent })
            });
            console.log('[Navbar] Registered token for:', email);
          }
        }
        setShowPushBanner(false);
      } else {
        localStorage.setItem('lumo_push_banner_dismissed', 'true');
        setShowPushBanner(false);
      }
    } catch (err) {
      console.error('[Navbar] Error enabling notifications:', err);
      setShowPushBanner(false);
    }
  };

  const handleSignOut = async () => {
    if (typeof window !== 'undefined') {
      // Clear all reaction data on sign out
      try {
        const keys = Object.keys(localStorage);
        keys.forEach(key => {
          if (key.startsWith('reacted_') || key === 'lumo_device_id') {
            localStorage.removeItem(key);
          }
        });
      } catch (e) {}
    }
    setIsPro(false);
    setIsSignedIn(false);
    setProEmail('');
    setSitterEmail('');
    setShelterEmail('');
    setShowProMenu(false);
    setIsOpen(false);

    await signOutUser({ redirectTo: '/', reload: true });
  };

  const handleUpgradeCheckout = async (prefilledEmail?: string) => {
    if (prefilledEmail) {
      setSignInEmail(prefilledEmail.trim());
    }
    setSignInStep('email');
    setSignInError('');
    setAlreadyProMsg(false);
    handleSignInClick(true);
  };

  const handleSignInSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signInEmail || !signInEmail.includes('@')) {
      setSignInError('Please enter a valid email address.');
      return;
    }
    setSignInLoading(true);
    setSignInError('');
    try {
      const cleanEmail = signInEmail.toLowerCase().trim();
      const res = await fetch('/api/stripe/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail })
      });
      
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || data.message || 'Failed to send verification code. Please try again.');
      }
      
      setSignInStep('code');
    } catch(err: any) {
      setSignInError(err.message || 'Failed to send verification code.');
    } finally {
      setSignInLoading(false);
    }
  };

  const handleSignInVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = signInEmail.toLowerCase().trim();
    const cleanCode = signInCode.replace(/\D/g, '').trim();
    if (cleanCode.length !== 6) {
      setSignInError('Please enter the 6-digit verification code.');
      return;
    }

    setSignInLoading(true);
    setSignInError('');
    try {
      const res = await fetch('/api/stripe/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, code: cleanCode })
      });
      
      const verifyData = await res.json();
      if (!res.ok) {
        throw new Error(verifyData.error || 'Invalid or expired verification code.');
      }

      localStorage.setItem('lumo_pro_email', cleanEmail);
      localStorage.setItem('lumo_terms_accepted', 'true');
      document.cookie = `lumo_pro_email=${cleanEmail}; path=/; max-age=2592000`; // 30 days
      const mintedToken = verifyData.sessionToken || verifyData.token;
      if (mintedToken) {
        localStorage.setItem('lumo_account_session_token', mintedToken);
      }
      if (verifyData.isSitter) {
        localStorage.setItem('lumo_sitter_email', cleanEmail);
        if (verifyData.sitterId) {
          localStorage.setItem('lumo_sitter_id', verifyData.sitterId);
        }
      }
      localStorage.setItem('lumo_session_started_at', new Date().toISOString());
      syncStatus();
      setShowSignInModal(false);
      setSignInStep('email');
      setSignInCode('');
      setSignInEmail('');

      if (verifyData.existed) {
        alert('Welcome back! ✨');
      } else {
        alert('Account created! 🐾');
      }
      
      // Force status re-check
      const statusRes = await fetch('/api/stripe/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail })
      });
      const data = await statusRes.json();
      if (data.isPro) {
        setIsPro(true);
      } else {
        setIsPro(false);
      }
      setIsSignedIn(true);
      setProEmail(cleanEmail);
      window.dispatchEvent(new Event('lumo-pro-update'));
      
      const redirect = localStorage.getItem('lumo_redirect_after_login');
      if (redirect) {
        localStorage.removeItem('lumo_redirect_after_login');
        router.push(redirect);
      }
      
    } catch(err: any) {
      setSignInError(err.message || 'Verification failed. Please try again.');
    } finally {
      setSignInLoading(false);
    }
  };

  return (
    <>
    <nav 
      className="fixed top-0 left-0 right-0 z-50 border-b border-[#EEEEEE]"
      style={{ 
        paddingTop: 'env(safe-area-inset-top, 0px)',
        backgroundColor: 'white',
      }}
    >
      {/* Desktop & Mobile Header Container */}
      <div className="px-4 md:px-6 xl:px-[48px] h-[72px] flex items-center justify-between">
        <div className="flex items-center">
          {/* Hamburger Menu Toggle */}
          <button 
            className="xl:hidden mr-3 text-[#8B5E3C] p-2 hover:bg-[#FDF9F5] rounded-lg transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
            onClick={handleHamburgerClick}
          >
            {isOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
          
          {/* Left: Logo */}
          <Link
            href="/"
            data-testid="navbar-logo-link"
            onClick={(e) => {
              setIsOpen(false);
              setShowProMenu(false);
              setShowDesktopMoreMenu(false);
              setIsBellOpen(false);
              setShowUpgradeMenu(false);
              if (pathname === '/') {
                e.preventDefault();
                const prefersReduced =
                  typeof window !== 'undefined' &&
                  window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
              }
            }}
            className="flex items-center"
            style={{ textDecoration: 'none' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', transform: 'scale(1.4)', transformOrigin: 'left center', margin: '-15px 0' }} className="origin-left">
              <img src="/Logo.png" alt="Lumo Bites" className="h-[40px] w-auto block object-contain" />
            </div>
          </Link>
        </div>

        {/* Right: Desktop Links & Share */}
        <div className="hidden xl:flex items-center gap-2 lg:gap-4 xl:gap-6 ml-auto">
          {FEATURES_ENABLED.desktopHomepageMap ? (
            <>
              <Link
                href="/#home-map"
                onClick={() => setShowDesktopMoreMenu(false)}
                data-testid="navbar-desktop-map-link"
                className="text-[#666666] font-medium hover:text-[#8B5E3C] transition-colors flex items-center nav-link whitespace-nowrap"
                style={{ fontSize: 'var(--text-nav)' }}
              >
                <MapPin className="w-4 h-4 inline-block mr-1.5 align-middle text-[#8B5E3C]" />
                Map
              </Link>

              <div className="relative">
                <button
                  type="button"
                  data-testid="navbar-desktop-more-btn"
                  onClick={() => {
                    setShowProMenu(false);
                    setIsBellOpen(false);
                    setShowDesktopMoreMenu(!showDesktopMoreMenu);
                  }}
                  aria-expanded={showDesktopMoreMenu}
                  className="relative z-50 text-[#666666] font-medium hover:text-[#8B5E3C] transition-colors flex items-center gap-1 nav-link whitespace-nowrap bg-transparent border-none cursor-pointer p-0"
                  style={{ fontSize: 'var(--text-nav)' }}
                >
                  <span>More</span>
                  <ChevronDown className={`w-4 h-4 transition-transform ${showDesktopMoreMenu ? 'rotate-180' : ''}`} />
                </button>
                {showDesktopMoreMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-40 bg-transparent cursor-default"
                      onClick={() => setShowDesktopMoreMenu(false)}
                    />
                    <div
                      data-testid="navbar-desktop-more-menu"
                      className="absolute right-0 mt-2.5 w-60 bg-white border border-[#E8DDD4] rounded-2xl shadow-[0_12px_40px_rgba(0,0,0,0.12)] p-2 z-50 flex flex-col gap-0.5 text-left"
                    >
                      {[
                        { href: '/scan', label: 'Food Scan' },
                        { href: '/chat', label: 'Find Food' },
                        { href: '/twin', label: 'Pet Twin' },
                        { href: '/lost-pets', label: 'Lost & Found Pets' },
                        { href: '/adoption', label: 'Adopt a Pet' },
                        { href: '/petsitting', label: 'Pet Sitters' },
                        { href: '/city-board', label: 'Community Board' },
                        { href: '/explore', label: 'Explore Community' },
                        { href: '/supplies', label: 'Pet Supplies' },
                        { href: '/adoption/shelter', label: 'Partner Portal' },
                        { href: '/contact', label: 'Help & Support' },
                      ].map((item) => (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setShowDesktopMoreMenu(false)}
                          className="w-full px-3 py-2 rounded-xl text-xs font-bold text-[#3B2410] hover:bg-[#FDF9F5] hover:text-[#8B5E3C] transition-colors no-underline"
                        >
                          {item.label}
                        </Link>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Pet Sitting */}
              <Link href="/petsitting" className="text-[#666666] font-medium hover:text-[#8B5E3C] transition-colors flex items-center nav-link whitespace-nowrap" style={{ fontSize: 'var(--text-nav)' }}>
                <svg className="w-4 h-4 inline-block mr-1.5 align-middle text-[#8B5E3C]" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
                </svg>
                Pet Sitting
              </Link>

              {/* Adoption */}
              <Link href="/adoption" className="text-[#666666] font-medium hover:text-[#8B5E3C] transition-colors flex items-center nav-link whitespace-nowrap" style={{ fontSize: 'var(--text-nav)' }}>
                <Footprints className="w-4 h-4 inline-block mr-1.5 align-middle text-[#8B5E3C]" />
                Adoption
              </Link>

              {/* Scan Food */}
              <Link href="/scan" className="text-[#666666] font-medium hover:text-[#8B5E3C] transition-colors flex items-center nav-link whitespace-nowrap" style={{ fontSize: 'var(--text-nav)' }}>
                <svg className="w-4 h-4 inline-block mr-1.5 align-middle" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                Scan Food
              </Link>

              {/* Find Food */}
              <Link href="/chat" className="text-[#666666] font-medium hover:text-[#8B5E3C] transition-colors flex items-center nav-link whitespace-nowrap" style={{ fontSize: 'var(--text-nav)' }}>
                <Utensils className="w-4 h-4 inline-block mr-1.5 align-middle text-[#8B5E3C]" strokeWidth={2.5} />
                Find Food
              </Link>

              {/* Lost Pets */}
              <Link href="/lost-pets" className="text-[#666666] font-medium hover:text-[#8B5E3C] transition-colors flex items-center nav-link whitespace-nowrap" style={{ fontSize: 'var(--text-nav)' }}>
                <Footprints className="w-4 h-4 inline-block mr-1.5 align-middle text-[#8B5E3C]" strokeWidth={2.5} />
                Lost Pets
              </Link>

              {/* City Board */}
              <Link href="/city-board" className="text-[#666666] font-medium hover:text-[#8B5E3C] transition-colors flex items-center nav-link whitespace-nowrap" style={{ fontSize: 'var(--text-nav)' }}>
                <MessageSquare className="w-4 h-4 inline-block mr-1.5 align-middle text-[#8B5E3C]" strokeWidth={2.5} />
                City Board
              </Link>

              {/* Pet Supplies */}
              <Link href="/supplies" className="text-[#666666] font-medium hover:text-[#8B5E3C] transition-colors flex items-center nav-link whitespace-nowrap" style={{ fontSize: 'var(--text-nav)' }}>
                <svg className="w-4 h-4 inline-block mr-1.5 align-middle text-[#666666] hover:text-[#8B5E3C]" fill="currentColor" viewBox="0 0 24 24">
                  <circle cx="4.5" cy="11.5" r="2.5" />
                  <circle cx="9.5" cy="7.5" r="2.5" />
                  <circle cx="14.5" cy="7.5" r="2.5" />
                  <circle cx="19.5" cy="11.5" r="2.5" />
                  <path d="M12 21.5c-3 0-5.5-2.5-5.5-5.5s2.5-4.5 5.5-4.5 5.5 1.5 5.5 4.5-2.5 5.5-5.5 5.5z" />
                </svg>
                Pet Supplies
              </Link>

              {/* Pet Twin */}
              <Link href="/twin" className="text-[#8B5E3C] font-bold hover:underline transition-all flex items-center nav-link whitespace-nowrap" style={{ fontSize: 'var(--text-nav)' }}>
                <svg className="w-4 h-4 inline-block mr-1.5 align-middle text-[#8B5E3C]" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 21l-.813-5.096L3 15l5.096-.813L9 9l.813 5.096L15 15l-5.096.813zM19.071 4.929l-.244 1.533-.244-1.533L17.05 4.685l1.533-.244.244-1.533.244 1.533 1.533.244-1.533.244z" />
                </svg>
                Pet Twin
              </Link>

              {/* Explore */}
              <Link href="/explore" className="text-[#666666] font-medium hover:text-[#8B5E3C] transition-colors flex items-center nav-link whitespace-nowrap" style={{ fontSize: 'var(--text-nav)' }}>
                <Globe className="w-4 h-4 inline-block mr-1.5 align-middle text-[#8B5E3C]" strokeWidth={2.5} />
                Explore
              </Link>
            </>
          )}

          <div className="pl-2 lg:pl-4 border-l border-[#EEEEEE] flex items-center gap-2 lg:gap-4 min-w-[120px] justify-end" suppressHydrationWarning={true}>
            <ShareButton />
            {(proEmail || sitterEmail || shelterEmail) && (
              <NotificationBell 
                email={proEmail || sitterEmail || shelterEmail} 
                isOpen={isBellOpen} 
                setIsOpen={handleBellClick} 
              />
            )}
            
            {!isSignedIn && (
              <>
                {/* Desktop only - simplified */}
                <div className="hidden md:flex flex-col items-center relative group">
                  <button 
                    onClick={() => { handleSignInClick(true); setSignInStep('email'); setSignInError(''); }}
                    className="bg-[#8B5E3C] hover:bg-[#734A2E] text-white px-6 py-2 rounded-xl font-medium transition-colors shadow-sm"
                  >
                    Sign In
                  </button>
                  {/* Tooltip to avoid breaking navbar layout */}
                  <div className="absolute top-[120%] opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none bg-white border border-[#E8DDD4] shadow-md rounded-lg p-3 w-[250px] right-0 z-50 text-center">
                    <p className="text-xs text-gray-500">
                      New or returning? Use the same button — enter your email to continue.
                    </p>
                  </div>
                </div>

                {/* Mobile - keep exactly as is */}
                <div className="md:hidden relative">
                  <button
                    onClick={() => handleUpgradeMenuClick(!showUpgradeMenu)}
                    className="bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-bold px-4 py-1.5 rounded-full shadow-sm transition-colors flex items-center gap-1"
                  >
                    Create Free Account <Sparkles className="w-3 h-3" />
                  </button>
                  {showUpgradeMenu && (
                    <>
                      <div className="fixed inset-0 z-40 bg-transparent cursor-default" onClick={() => setShowUpgradeMenu(false)} />
                      <div className="absolute right-0 mt-2.5 w-64 bg-white border border-[#D97706]/30 rounded-2xl shadow-[0_12px_40px_rgba(0,0,0,0.12)] p-2 z-50 flex flex-col gap-1 animate-fade-in text-left">
                        <button 
                          onClick={() => { setShowUpgradeMenu(false); handleUpgradeCheckout(); }} 
                          className="w-full text-left bg-[#FFFBF5] hover:bg-[#F5EDE4] border border-[#E8D5C0] rounded-xl p-3 transition-colors cursor-pointer"
                        >
                          <span className="block text-[#8B5E3C] font-bold text-sm mb-1">🌟 Create Your Free Account</span>
                          <span className="block text-[#666666] text-[11px] mb-1.5 leading-tight">Verified sitters + email recalls + unlimited scans</span>
                        </button>
                        <div className="flex items-center my-2 px-3">
                          <div className="flex-grow border-t border-gray-150"></div>
                          <span className="flex-shrink mx-2 text-[10px] text-gray-400 font-bold uppercase tracking-wider">or</span>
                          <div className="flex-grow border-t border-gray-150"></div>
                        </div>
                        <div className="px-3 pb-2 pt-1 text-center flex flex-col gap-1.5">
                          <span className="text-[11px] text-gray-500 font-bold leading-tight">Already have an account?</span>
                          <button
                            onClick={() => { setShowUpgradeMenu(false); handleSignInClick(true); setSignInStep('email'); setSignInError(''); }}
                            className="w-full bg-[#8B5E3C] hover:bg-[#734A2E] text-white text-[11px] font-bold py-2.5 px-4 rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1 shadow-sm"
                            style={{
                              marginBottom: 'env(safe-area-inset-bottom, 20px)'
                            }}
                          >
                            Sign in to access your account →
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </>
            )}

            {isSignedIn && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    setIsBellOpen(false);
                    setShowProMenu(!showProMenu);
                  }}
                  aria-label="Account menu"
                  className="w-8 h-8 rounded-full bg-[#C17D3C] hover:bg-[#B06D2B] text-white font-[800] flex items-center justify-center text-[13px] shadow-[0_2px_8px_rgba(193,125,60,0.25)] border-none transition-transform hover:scale-105 active:scale-95 select-none cursor-pointer"
                  title={proEmail || sitterEmail || shelterEmail || 'My Account'}
                >
                  {(proEmail || sitterEmail || shelterEmail || 'U').charAt(0).toUpperCase()}
                </button>
                {showProMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-40 bg-transparent cursor-default"
                      onClick={() => setShowProMenu(false)}
                    />
                    <div className="absolute right-0 mt-2.5 w-56 bg-white border border-[#E8DDD4] rounded-2xl shadow-[0_12px_40px_rgba(0,0,0,0.12)] p-2 z-50 flex flex-col gap-1 animate-fade-in text-left">
                      {(proEmail || sitterEmail || shelterEmail) && (
                        <div className="px-3 py-2 border-b border-gray-100">
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                            Signed in as
                          </span>
                          <span className="block text-xs font-bold text-[#3B2410] truncate">
                            {proEmail || sitterEmail || shelterEmail}
                          </span>
                        </div>
                      )}
                      {FEATURES_ENABLED.desktopHomepageMap && (
                        <>
                          <Link
                            href="/petsitting?tab=owner"
                            onClick={() => setShowProMenu(false)}
                            className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-[#3B2410] hover:bg-[#FDF9F5] transition-colors flex items-center gap-2 no-underline"
                          >
                            <Calendar className="w-4 h-4 text-[#8B5E3C]" />
                            Bookings
                          </Link>
                          <Link
                            href="/account?tab=pets"
                            onClick={() => setShowProMenu(false)}
                            className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-[#3B2410] hover:bg-[#FDF9F5] transition-colors flex items-center gap-2 no-underline"
                          >
                            <PawPrint className="w-4 h-4 text-[#8B5E3C]" />
                            Pets
                          </Link>
                          <Link
                            href="/account?tab=subscription"
                            onClick={() => setShowProMenu(false)}
                            className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-[#3B2410] hover:bg-[#FDF9F5] transition-colors flex items-center gap-2 no-underline"
                          >
                            <Crown className="w-4 h-4 text-[#8B5E3C]" />
                            Membership
                          </Link>
                        </>
                      )}
                      <Link
                        href="/account"
                        onClick={() => setShowProMenu(false)}
                        className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-[#3B2410] hover:bg-[#FDF9F5] transition-colors flex items-center gap-2 no-underline"
                      >
                        <User className="w-4 h-4 text-[#8B5E3C]" />
                        My Account
                      </Link>
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 transition-colors flex items-center gap-2 cursor-pointer border-none bg-transparent text-left"
                      >
                        <LogOut className="w-4 h-4 text-red-500" />
                        Sign Out
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex xl:hidden items-center gap-2 ml-auto min-w-[76px] justify-end" suppressHydrationWarning={true}>
          <ShareButton />
          {(proEmail || sitterEmail || shelterEmail) && (
            <NotificationBell 
              email={proEmail || sitterEmail || shelterEmail} 
              isOpen={isBellOpen} 
              setIsOpen={handleBellClick} 
            />
          )}

          {!isSignedIn ? (
            <button
              onClick={() => { handleSignInClick(true); setSignInStep('email'); setSignInError(''); }}
              className="bg-[#C17D3C] hover:bg-[#B06D2B] text-white text-xs font-bold px-4 py-1.5 rounded-full shadow-sm transition-colors cursor-pointer border-none"
            >
              Sign In
            </button>
          ) : (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setIsBellOpen(false);
                  setShowProMenu(!showProMenu);
                }}
                aria-label="Account menu"
                className="w-8 h-8 rounded-full bg-[#C17D3C] hover:bg-[#B06D2B] text-white font-[800] flex items-center justify-center text-[13px] shadow-[0_2px_8px_rgba(193,125,60,0.25)] border-none transition-transform hover:scale-105 active:scale-95 select-none cursor-pointer"
                title={proEmail || sitterEmail || shelterEmail || 'My Account'}
              >
                {(proEmail || sitterEmail || shelterEmail || 'U').charAt(0).toUpperCase()}
              </button>
              {showProMenu && (
                <>
                  <div
                    className="fixed inset-0 z-40 bg-transparent cursor-default"
                    onClick={() => setShowProMenu(false)}
                  />
                  <div className="absolute right-0 mt-2.5 w-56 bg-white border border-[#E8DDD4] rounded-2xl shadow-[0_12px_40px_rgba(0,0,0,0.12)] p-2 z-50 flex flex-col gap-1 animate-fade-in text-left">
                    {(proEmail || sitterEmail || shelterEmail) && (
                      <div className="px-3 py-2 border-b border-gray-100">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                          Signed in as
                        </span>
                        <span className="block text-xs font-bold text-[#3B2410] truncate">
                          {proEmail || sitterEmail || shelterEmail}
                        </span>
                      </div>
                    )}
                    <Link
                      href="/account"
                      onClick={() => setShowProMenu(false)}
                      className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-[#3B2410] hover:bg-[#FDF9F5] transition-colors flex items-center gap-2 no-underline"
                    >
                      <User className="w-4 h-4 text-[#8B5E3C]" />
                      My Account
                    </Link>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 transition-colors flex items-center gap-2 cursor-pointer border-none bg-transparent text-left"
                    >
                      <LogOut className="w-4 h-4 text-red-500" />
                      Sign Out
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Mobile Menu Dropdown */}
      {isOpen && (
        <div 
          className="xl:hidden absolute top-[72px] left-0 w-full bg-white border-b border-[#EEEEEE] shadow-lg z-50 animate-fade-in"
          style={{
            paddingBottom: 'env(safe-area-inset-bottom, 20px)'
          }}
        >
          <div className="flex flex-col p-4 gap-2">

            {/* Pet Sitting (mobile) */}
            <Link href="/petsitting" onClick={() => setIsOpen(false)} className="px-4 py-3 text-[#666666] font-medium hover:bg-[#FDF9F5] hover:text-[#8B5E3C] rounded-xl transition-colors flex items-center gap-2 text-decoration-none">
              <svg className="w-4 h-4 inline-block align-middle text-[#8B5E3C]" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
              </svg>
              Pet Sitting
            </Link>

            {/* Adoption (mobile) */}
            <Link href="/adoption" onClick={() => setIsOpen(false)} className="px-4 py-3 text-[#666666] font-medium hover:bg-[#FDF9F5] hover:text-[#8B5E3C] rounded-xl transition-colors flex items-center gap-2 text-decoration-none">
              <Footprints className="w-4 h-4 inline-block align-middle text-[#8B5E3C]" />
              Adoption
            </Link>

            <Link 
              href="/scan" 
              className="px-4 py-3 text-[#666666] font-medium hover:bg-[#FDF9F5] hover:text-[#8B5E3C] rounded-xl transition-colors flex items-center animate-fade-in text-decoration-none"
              onClick={() => setIsOpen(false)}
            >
              <svg className="w-4 h-4 inline-block mr-2.5 align-middle" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              Scan Food
            </Link>

            {/* Find Food */}
            <Link 
              href="/chat" 
              className="px-4 py-3 text-[#666666] font-medium hover:bg-[#FDF9F5] hover:text-[#8B5E3C] rounded-xl transition-colors flex items-center animate-fade-in text-decoration-none"
              onClick={() => setIsOpen(false)}
            >
              <Utensils className="w-4 h-4 inline-block mr-2.5 align-middle text-[#8B5E3C]" strokeWidth={2.5} />
              Find Food
            </Link>

            {/* Lost Pets */}
            <Link href="/lost-pets" onClick={() => setIsOpen(false)} className="px-4 py-3 text-[#666666] font-medium hover:bg-[#FDF9F5] hover:text-[#8B5E3C] transition-colors flex items-center gap-2 rounded-xl text-decoration-none">
              <Footprints className="w-4 h-4 text-[#8B5E3C]" strokeWidth={2.5} />
              Lost Pets
            </Link>

            {/* City Board */}
            <Link href="/city-board" onClick={() => setIsOpen(false)} className="px-4 py-3 text-[#666666] font-medium hover:bg-[#FDF9F5] hover:text-[#8B5E3C] transition-colors flex items-center gap-2 rounded-xl text-decoration-none">
              <MessageSquare className="w-4 h-4 text-[#8B5E3C]" strokeWidth={2.5} />
              City Board
            </Link>

            <Link 
              href="/supplies" 
              className="px-4 py-3 text-[#666666] font-medium hover:bg-[#FDF9F5] hover:text-[#8B5E3C] rounded-xl transition-colors flex items-center animate-fade-in text-decoration-none"
              onClick={() => setIsOpen(false)}
            >
              <svg className="w-4 h-4 inline-block mr-2.5 align-middle" fill="currentColor" viewBox="0 0 24 24">
                <circle cx="4.5" cy="11.5" r="2.5" />
                <circle cx="9.5" cy="7.5" r="2.5" />
                <circle cx="14.5" cy="7.5" r="2.5" />
                <circle cx="19.5" cy="11.5" r="2.5" />
                <path d="M12 21.5c-3 0-5.5-2.5-5.5-5.5s2.5-4.5 5.5-4.5 5.5 1.5 5.5 4.5-2.5 5.5-5.5 5.5z" />
              </svg>
              Pet Supplies
            </Link>
            <Link 
              href="/twin" 
              className="px-4 py-3 text-[#8B5E3C] font-bold hover:bg-[#FDF9F5] rounded-xl transition-colors flex items-center animate-fade-in text-decoration-none"
              onClick={() => setIsOpen(false)}
            >
              <svg className="w-4 h-4 inline-block mr-2.5 align-middle text-[#8B5E3C]" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 21l-.813-5.096L3 15l5.096-.813L9 9l.813 5.096L15 15l-5.096.813zM19.071 4.929l-.244 1.533-.244-1.533L17.05 4.685l1.533-.244.244-1.533.244 1.533 1.533.244-1.533.244z" />
              </svg>
              Pet Twin
            </Link>

            {/* Explore (mobile) */}
            <Link 
              href="/explore" 
              className="px-4 py-3 text-[#666666] font-medium hover:bg-[#FDF9F5] hover:text-[#8B5E3C] rounded-xl transition-colors flex items-center animate-fade-in text-decoration-none"
              onClick={() => setIsOpen(false)}
            >
              <Globe className="w-4 h-4 inline-block mr-2.5 align-middle text-[#8B5E3C]" strokeWidth={2.5} />
              Explore Community
            </Link>

            {/* Partner Portal (mobile) */}
            <Link 
              href="/adoption/shelter" 
              className="px-4 py-3 text-[#666666] font-medium hover:bg-[#FDF9F5] hover:text-[#8B5E3C] rounded-xl transition-colors flex items-center animate-fade-in text-decoration-none"
              onClick={() => setIsOpen(false)}
            >
              <Building2 className="w-4 h-4 inline-block mr-2.5 align-middle text-[#8B5E3C]" strokeWidth={2.5} />
              Partner Portal
            </Link>

            {/* Help & Support (mobile) */}
            <Link 
              href="/contact" 
              className="px-4 py-3 text-[#666666] font-medium hover:bg-[#FDF9F5] hover:text-[#8B5E3C] rounded-xl transition-colors flex items-center animate-fade-in text-decoration-none"
              onClick={() => setIsOpen(false)}
            >
              <HelpCircle className="w-4 h-4 inline-block mr-2.5 align-middle text-[#8B5E3C]" strokeWidth={2.5} />
              Help & Support
            </Link>
          </div>
        </div>
      )}
    </nav>
    {showPushBanner && (
      <div className="fixed top-[78px] left-1/2 -translate-x-1/2 z-[45] bg-gradient-to-r from-[#FFFBF5] to-[#FAF6F4] border border-[#E8D5C0] shadow-md rounded-full px-4 py-1.5 text-center flex items-center justify-center gap-3 animate-fade-in max-w-[90vw] md:max-w-md">
        <span className="text-xs text-[#8B5E3C] font-bold flex items-center gap-1.5 truncate">
          <Bell className="w-4 h-4 text-[#8B5E3C] shrink-0" /> Enable notifications for updates
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleEnableNotifications}
            className="bg-[#8B5E3C] hover:bg-[#7A5234] text-white text-[11px] font-bold px-3 py-1 rounded-full transition-colors cursor-pointer"
          >
            Enable
          </button>
          <button
            onClick={() => {
              localStorage.setItem('lumo_push_banner_dismissed', 'true');
              setShowPushBanner(false);
            }}
            className="text-[#8B7E7D] hover:text-[#4A3E3D] text-[11px] font-bold px-2 py-1 transition-colors cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      </div>
    )}
      {showSignInModal && (
        <div 
          className="modal-overlay fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm animate-fade-in px-4 overflow-y-auto"
          style={{
            paddingBottom: 'env(safe-area-inset-bottom, 20px)',
            paddingTop: 'env(safe-area-inset-top, 20px)',
            minHeight: '100dvh'
          }}
        >
          <div className="bg-white rounded-3xl p-6 md:p-8 w-full max-w-md shadow-2xl relative my-auto">
            <button 
              onClick={() => { setShowSignInModal(false); setSignInStep('email'); setSignInError(''); setAlreadyProMsg(false); }}
              className="absolute top-4 right-4 w-8 h-8 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 transition-colors"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path></svg>
            </button>

            <h2 className="text-2xl font-black text-[#3B2410] mb-2 text-center">
              {signInStep === 'email' ? 'Sign In' : 'Verify Code'}
            </h2>
            <p className="text-center text-[#666666] text-sm mb-6">
              {signInStep === 'email' ? 'Enter your email to access your account.' : `We sent a code to ${signInEmail}`}
            </p>

            {alreadyProMsg && (
              <div className="mb-4 p-4 bg-green-50 border border-green-200 rounded-xl text-center">
                <p className="text-green-700 font-bold text-sm mb-1 flex items-center justify-center gap-1">
                  <Check className="w-4 h-4 text-green-700 stroke-[3]" /> You are already a PRO member!
                </p>
                <p className="text-green-600 text-xs">Sign in below to access your account.</p>
              </div>
            )}

            {signInError === 'not_pro' ? (
              <div className="mb-4 p-4 bg-red-50 border border-red-100 rounded-2xl flex flex-col items-center gap-3 text-center w-full">
                <p className="text-red-600 font-bold text-sm leading-relaxed">
                  No PRO subscription found for this email. Please upgrade to PRO first.
                </p>
                <button
                  type="button"
                  onClick={() => handleUpgradeCheckout(signInEmail)}
                  className="w-full py-3.5 rounded-xl bg-[#8B5E3C] hover:bg-[#7A5234] text-white font-bold text-sm shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  Upgrade to PRO →
                </button>
                <button
                  type="button"
                  onClick={() => { setSignInStep('email'); setSignInCode(''); setSignInError(''); }}
                  className="text-xs text-gray-400 hover:text-gray-600 hover:underline font-bold"
                >
                  Try another email
                </button>
              </div>
            ) : (
              <>
                {signInError && (
                  <div className="mb-4 p-3 bg-red-50 border border-red-100 text-red-600 rounded-xl text-sm text-center flex flex-col items-center gap-1">
                    <span>{signInError}</span>
                    {signInError.includes('Code expired') && (
                      <button
                        type="button"
                        onClick={() => handleSignInSendCode({ preventDefault: () => {} } as React.FormEvent)}
                        className="text-xs font-bold text-[#8B5E3C] hover:underline mt-1 cursor-pointer bg-transparent border-none"
                      >
                        Still nothing? Resend Code
                      </button>
                    )}
                  </div>
                )}

                {signInStep === 'email' ? (
                  <form onSubmit={handleSignInSendCode} className="flex flex-col gap-4">
                    <div className="flex flex-col gap-1.5">
                      <input
                        type="email"
                        value={signInEmail}
                        onChange={e => setSignInEmail(e.target.value)}
                        placeholder="name@example.com"
                        className="w-full px-4 py-3 rounded-xl border-2 border-[#E8D5C0] focus:border-[#8B5E3C] focus:ring-0 transition-colors outline-none"
                        required
                      />
                      {signInEmail.trim() && (
                        <button
                          type="button"
                          onClick={() => {
                            clearStaleClientAuth();
                            setSignInEmail('');
                            setSignInError('');
                            window.dispatchEvent(new Event('lumo-pro-update'));
                          }}
                          className="text-xs font-bold text-[#8B5E3C] hover:underline self-end cursor-pointer bg-transparent border-none p-0"
                        >
                          Not you? Clear saved email.
                        </button>
                      )}
                    </div>
                    {!hasTermsAccepted && (
                      <label className="flex items-start gap-2.5 my-1 cursor-pointer select-none text-left">
                        <input
                          type="checkbox"
                          checked={termsAccepted}
                          onChange={(e) => setTermsAccepted(e.target.checked)}
                          className="mt-0.5 w-4 h-4 text-[#8B5E3C] border-[#E8D5C0] rounded-sm focus:ring-[#8B5E3C]"
                        />
                        <span className="text-[11px] text-[#666666] leading-normal font-medium">
                          I agree to the{' '}
                          <Link href="/terms" className="text-[#8B5E3C] font-bold hover:underline" target="_blank" onClick={(e) => e.stopPropagation()}>
                            Terms of Service
                          </Link>
                          ,{' '}
                          <Link href="/privacy" className="text-[#8B5E3C] font-bold hover:underline" target="_blank" onClick={(e) => e.stopPropagation()}>
                            Privacy Policy
                          </Link>{' '}
                          and{' '}
                          <Link href="/community-guidelines" className="text-[#8B5E3C] font-bold hover:underline" target="_blank" onClick={(e) => e.stopPropagation()}>
                            Community Guidelines
                          </Link>
                          .
                        </span>
                      </label>
                    )}
                    <button
                      type="submit"
                      disabled={signInLoading || (!hasTermsAccepted && !termsAccepted)}
                      className="w-full py-3.5 rounded-xl bg-[#8B5E3C] hover:bg-[#7A5234] text-white font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {signInLoading ? 'Sending...' : 'Send Code'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleSignInVerify} className="flex flex-col gap-4">
                    <div className="bg-[#FAF6F4] border border-[#E8DDD4] text-[#8B5E3C] rounded-xl p-3 text-xs leading-relaxed text-center font-medium mt-1 mb-1 animate-fade-in">
                      📧 Code sent! Check your inbox — and don't forget to check your spam/junk folder if you don't see it within a minute.
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={signInCode}
                      onChange={e => setSignInCode(e.target.value)}
                      placeholder="••••••"
                      className="w-full px-4 py-3 rounded-xl border-2 border-[#E8D5C0] focus:border-[#8B5E3C] focus:ring-0 transition-colors outline-none text-center text-lg tracking-[0.2em] font-bold"
                      maxLength={6}
                      required
                    />
                    <button
                      type="submit"
                      disabled={signInLoading}
                      className="w-full py-3.5 rounded-xl bg-[#8B5E3C] hover:bg-[#7A5234] text-white font-bold transition-colors disabled:opacity-70"
                    >
                      {signInLoading ? 'Verifying...' : 'Verify & Sign In'}
                    </button>

                    <div className="mt-2 flex flex-col gap-2 border-t border-[#E8D5C0] pt-4">
                      <div className="text-center text-xs text-[#8B7E7D]">
                        Didn't receive the code? Check your spam or junk folder.
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSignInSendCode({ preventDefault: () => {} } as React.FormEvent)}
                        className="text-sm font-bold text-[#8B5E3C] hover:underline text-center"
                      >
                        Still nothing? Resend Code
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => { setSignInStep('email'); setSignInCode(''); setSignInError(''); }}
                      className="text-sm font-bold text-gray-500 hover:text-gray-700 hover:underline text-center mt-2"
                    >
                      Use a different email
                    </button>
                  </form>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
