'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Bell,
  Calendar,
  Check,
  CheckCheck,
  ExternalLink,
  Heart,
  Loader2,
  MapPin,
  MessageSquare,
  PawPrint,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { getSessionAuthHeaders, getSignedInUserEmail } from '@/lib/authHelper';
import SignInCard from '@/components/SignInCard';
import type { InboxMessageItem, InboxThreadSummary, InboxThreadType } from '@/lib/inboxThreads';

interface InboxCounts {
  totalUnread: number;
  chatUnread: number;
  sitterUnread: number;
  adoptionUnread: number;
  lostUnread: number;
  alertUnread: number;
  totalThreads: number;
}

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  link: string;
  read: boolean;
  created_at: string;
}

type FilterGroup = 'all' | InboxThreadType | 'alerts';

const TYPE_META: Record<InboxThreadType, { label: string; badgeClass: string }> = {
  sitter: {
    label: 'Sitter',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  adoption: {
    label: 'Adoption',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  lost: {
    label: 'Lost Pet',
    badgeClass: 'bg-red-50 text-red-800 border-red-200',
  },
};

function formatDateHeading(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

function formatTimeLabel(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function MessagesInboxContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const initialTab = (searchParams.get('tab') || '').toLowerCase();
  const paramType = (searchParams.get('type') || '').toLowerCase() as InboxThreadType | '';
  const paramId = searchParams.get('id') || '';
  const paramPt = searchParams.get('pt') || '';
  const legacyParticipant =
    searchParams.get('participant') || searchParams.get('adopter') || searchParams.get('user_email') || '';

  // /messages?tab=alerts is the bell's "Alerts" page; plain /messages is the chat inbox (no alerts mixed in).
  const alertsOnly = initialTab === 'alerts';
  const [chosenGroup, setActiveGroup] = useState<FilterGroup>('all');
  // Follows the address (?tab=alerts) every time it changes, so the bell and the Messages icon switch the page without a refresh.
  const activeGroup: FilterGroup = alertsOnly ? 'alerts' : chosenGroup === 'alerts' ? 'all' : chosenGroup;
  const [isLoading, setIsLoading] = useState(true);
  const [isThreadLoading, setIsThreadLoading] = useState(false);
  const [requiresAuth, setRequiresAuth] = useState(false);

  const [threads, setThreads] = useState<InboxThreadSummary[]>([]);
  const [activeThread, setActiveThread] = useState<InboxThreadSummary | null>(null);
  const [messages, setMessages] = useState<InboxMessageItem[]>([]);
  const [counts, setCounts] = useState<InboxCounts>({
    totalUnread: 0,
    chatUnread: 0,
    sitterUnread: 0,
    adoptionUnread: 0,
    lostUnread: 0,
    alertUnread: 0,
    totalThreads: 0,
  });

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [mobileShowThread, setMobileShowThread] = useState<boolean>(Boolean(paramType && paramId));
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');

  const bottomRef = useRef<HTMLDivElement>(null);

  const loadInbox = useCallback(
    async (opts?: { type?: InboxThreadType; id?: string; pt?: string; legacy?: string }) => {
      try {
        const params = new URLSearchParams();
        if (opts?.type && opts?.id) {
          params.set('type', opts.type);
          params.set('id', opts.id);
          if (opts.pt) params.set('pt', opts.pt);
          else if (opts.legacy) params.set('participant', opts.legacy);
        }
        params.set('t', String(Date.now()));

        const res = await fetch(`/api/messages/inbox?${params.toString()}`, {
          headers: getSessionAuthHeaders(),
          cache: 'no-store',
        });

        if (res.status === 401) {
          setRequiresAuth(true);
          setThreads([]);
          setActiveThread(null);
          setMessages([]);
          return;
        }

        if (!res.ok) return;
        setRequiresAuth(false);
        const data = await res.json();
        setThreads(data.threads || []);
        if (data.counts) setCounts(data.counts);

        if (opts?.type && opts?.id) {
          setActiveThread(data.activeThread || null);
          setMessages(data.messages || []);
          window.dispatchEvent(new Event('lumo-inbox-updated'));
          // Strip legacy email parameters from address bar cleanly
          if (typeof window !== 'undefined' && data.activeThread) {
            const cleanUrl = `/messages?type=${encodeURIComponent(data.activeThread.type)}&id=${encodeURIComponent(data.activeThread.targetId)}`;
            window.history.replaceState({}, '', cleanUrl);
          }
        }
      } catch (err) {
        console.error('[Messages Inbox] Load failed:', err);
      } finally {
        setIsLoading(false);
        setIsThreadLoading(false);
      }
    },
    []
  );

  const loadAlerts = useCallback(async (email: string) => {
    if (!email) return;
    try {
      const res = await fetch(`/api/notifications?email=${encodeURIComponent(email)}&t=${Date.now()}`, {
        headers: getSessionAuthHeaders(),
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        // Chat-message notifications belong in Messages, not in the bell's Alerts list.
        setNotifications(((data.notifications || []) as NotificationItem[]).filter((n) => n.type !== 'new_message'));
      }
    } catch {
      // Ignore alert polling failures
    }
  }, []);

  useEffect(() => {
    const email = getSignedInUserEmail();
    const t = window.setTimeout(() => {
      if (paramType && (paramType === 'sitter' || paramType === 'adoption' || paramType === 'lost') && paramId) {
        setIsThreadLoading(true);
        loadInbox({
          type: paramType,
          id: paramId,
          pt: paramPt,
          legacy: legacyParticipant,
        });
      } else {
        loadInbox();
      }

      if (email) {
        loadAlerts(email);
      }
    }, 0);

    const onAuthChange = () => {
      const nextEmail = getSignedInUserEmail();
      loadInbox();
      if (nextEmail) loadAlerts(nextEmail);
    };
    window.addEventListener('lumo-pro-update', onAuthChange);
    window.addEventListener('lumo-auth-changed', onAuthChange);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('lumo-pro-update', onAuthChange);
      window.removeEventListener('lumo-auth-changed', onAuthChange);
    };
  }, [paramType, paramId, paramPt, legacyParticipant, loadInbox, loadAlerts]);

  useEffect(() => {
    if (!activeThread || requiresAuth) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadInbox({
          type: activeThread.type,
          id: activeThread.targetId,
          pt: activeThread.participantToken,
        });
      }
    }, 8000);
    return () => window.clearInterval(interval);
  }, [activeThread, requiresAuth, loadInbox]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, activeThread?.threadKey]);

  const handleSelectThread = (thread: InboxThreadSummary) => {
    setActiveThread(thread);
    setMobileShowThread(true);
    setIsThreadLoading(true);
    setSendError('');
    loadInbox({
      type: thread.type,
      id: thread.targetId,
      pt: thread.participantToken,
    });
  };

  const handleHideThread = async (target?: InboxThreadSummary) => {
    const thread = target || activeThread;
    if (!thread) return;
    if (!window.confirm('Remove this conversation from your inbox? The other person will still keep their copy.')) return;
    try {
      const res = await fetch('/api/messages/inbox', {
        method: 'DELETE',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          type: thread.type,
          targetId: thread.targetId,
          participantToken: thread.participantToken,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const msg = data.error || `Could not remove this conversation (error ${res.status}).`;
        setSendError(msg);
        window.alert(msg);
        return;
      }
      setThreads(prev => prev.filter(t => t.threadKey !== thread.threadKey));
      if (activeThread?.threadKey === thread.threadKey) {
        setActiveThread(null);
        setMessages([]);
        setMobileShowThread(false);
      }
    } catch {
      setSendError('Could not remove this conversation right now.');
      window.alert('Could not remove this conversation right now. Please check your connection.');
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !draft.trim() || sending) return;
    const text = draft.trim();
    setSending(true);
    setSendError('');
    setDraft('');

    try {
      const res = await fetch('/api/messages/inbox', {
        method: 'POST',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          type: activeThread.type,
          targetId: activeThread.targetId,
          participantToken: activeThread.participantToken,
          message: text,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDraft(text);
        setSendError(data.error || 'Failed to send message.');
        return;
      }
      if (data.message) {
        setMessages((prev) => [...prev, data.message]);
      }
      loadInbox({
        type: activeThread.type,
        id: activeThread.targetId,
        pt: activeThread.participantToken,
      });
    } catch {
      setDraft(text);
      setSendError('Connection issue — please try again.');
    } finally {
      setSending(false);
    }
  };

  const handleMarkAlertRead = async (notif: NotificationItem) => {
    setNotifications((prev) => prev.map((n) => (n.id === notif.id ? { ...n, read: true } : n)));
    fetch('/api/notifications', {
      method: 'PUT',
      headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id: notif.id }),
    })
      .then(() => window.dispatchEvent(new Event('lumo-inbox-updated')))
      .catch(() => {});

    let targetLink = notif.link || '/petsitting';
    // Message alerts always open the chat inside Messages.
    const isMessageAlert = /message/i.test(String(notif.type || '')) || /^new message/i.test(String(notif.title || ''));
    if (isMessageAlert) {
      try {
        const u = new URL(targetLink, window.location.origin);
        const inquiry = u.searchParams.get('inquiry');
        const adopter = u.searchParams.get('adopter');
        if (u.pathname.startsWith('/adoption/shelter/dashboard') && inquiry) {
          targetLink = `/messages?type=adoption&id=${encodeURIComponent(inquiry)}${adopter ? `&adopter=${encodeURIComponent(adopter)}` : ''}`;
        }
      } catch {
        // keep original link
      }
    }
    router.push(targetLink);
  };

  const handleMarkAllAlertsRead = async () => {
    const currentEmail = getSignedInUserEmail();
    if (!currentEmail) return;
    await fetch('/api/notifications', {
      method: 'PUT',
      headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ email: currentEmail.toLowerCase().trim(), all: true }),
    });
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    loadInbox();
    window.dispatchEvent(new Event('lumo-inbox-updated'));
  };

  const handleDeleteAlert = async (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    await fetch(`/api/notifications?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getSessionAuthHeaders(),
    }).catch(() => {});
    window.dispatchEvent(new Event('lumo-inbox-updated'));
  };

  const filteredThreads = useMemo(() => {
    if (activeGroup === 'alerts') return [];
    if (activeGroup === 'all') return threads;
    return threads.filter((t) => t.type === activeGroup);
  }, [threads, activeGroup]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#FDFAF7] flex items-center justify-center p-4">
        <div className="flex items-center gap-2.5 text-sm font-bold text-[#8B5E3C]">
          <RefreshCw className="w-5 h-5 animate-spin" />
          <span>Loading your messages…</span>
        </div>
      </div>
    );
  }

  if (requiresAuth) {
    return (
      <SignInCard
        testId="messages-signin-required"
        icon={<MessageSquare className="w-6 h-6" />}
        title="Sign in to view your Messages"
        text="Your pet sitting, adoption, and lost-pet conversations are private to signed-in participants."
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#FDFAF7] font-sans flex flex-col pt-2 md:pt-20 pb-28 lg:pb-10">
      <div className="max-w-6xl w-full mx-auto px-4 md:px-8 py-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-[#3C2415] tracking-tight flex items-center gap-2.5">
              <MessageSquare className="w-6 h-6 text-[#8B5E3C]" />
              <span>{alertsOnly ? 'Alerts' : 'Messages'}</span>
              {(alertsOnly ? counts.alertUnread : counts.chatUnread) > 0 && (
                <span
                  data-testid="inbox-total-unread-badge"
                  className="bg-red-500 text-white text-xs font-bold px-2.5 py-0.5 rounded-full"
                >
                  {alertsOnly ? counts.alertUnread : counts.chatUnread} unread
                </span>
              )}
            </h1>
            <p className="text-xs sm:text-sm text-[#6B5646] mt-0.5">
              {alertsOnly
                ? 'Updates about your bookings, reports and account.'
                : 'Private conversations across Sitters, Shelters, and Lost & Found Pets. Emails and phone numbers stay hidden.'}
            </p>
          </div>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#8B5E3C] bg-white hover:bg-[#FAF3EC] border border-[#E8DDD4] px-3.5 py-2 rounded-full no-underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Map</span>
          </Link>
        </div>

        {/* Grouped Filter Tabs */}
        {!alertsOnly && (
        <div className="flex flex-wrap items-center gap-2 mb-5" role="tablist" aria-label="Message groups">
          {(
            [
              { key: 'all', label: 'All Chats', badge: counts.chatUnread },
              { key: 'sitter', label: 'Sitters', badge: counts.sitterUnread },
              { key: 'adoption', label: 'Adoption', badge: counts.adoptionUnread },
              { key: 'lost', label: 'Lost Pets', badge: counts.lostUnread },
            ] as const
          ).map((tab) => {
            const isSelected = activeGroup === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isSelected}
                data-testid={`inbox-group-${tab.key}`}
                onClick={() => {
                  setActiveGroup(tab.key);
                }}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs sm:text-sm font-bold transition-colors cursor-pointer border ${
                  isSelected
                    ? 'bg-[#3C2415] text-white border-[#3C2415]'
                    : 'bg-white text-[#3C2415] border-[#E8DDD4] hover:bg-[#FAF3EC]'
                }`}
              >
                <span>{tab.label}</span>
                {tab.badge > 0 && (
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full font-extrabold ${
                      isSelected ? 'bg-white text-[#3C2415]' : 'bg-red-500 text-white'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        )}

        {/* Alerts View */}
        {activeGroup === 'alerts' ? (
          <div className="bg-white border border-[#E8DDD4] rounded-3xl p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F0E8E0]">
              <h2 className="text-base font-black text-[#3C2415] flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#8B5E3C]" />
                Activity Alerts
              </h2>
              {notifications.some((n) => !n.read) && (
                <button
                  type="button"
                  onClick={handleMarkAllAlertsRead}
                  className="text-xs font-bold text-[#8B5E3C] hover:underline bg-transparent border-none cursor-pointer flex items-center gap-1"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  Mark all as read
                </button>
              )}
            </div>
            {notifications.length === 0 ? (
              <p className="text-sm text-[#6B5646] text-center py-8">No alerts yet.</p>
            ) : (
              <div className="divide-y divide-[#F0E8E0]">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    onClick={() => handleMarkAlertRead(n)}
                    className={`py-3.5 px-3 rounded-xl flex items-start justify-between gap-3 cursor-pointer hover:bg-[#FAF6F4] ${
                      !n.read ? 'bg-amber-50/40' : ''
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-[#FAF3EC] flex items-center justify-center shrink-0 mt-0.5">
                        {n.type.includes('access') ? (
                          <ShieldCheck className="w-4 h-4 text-emerald-600" />
                        ) : n.type.includes('booking') || n.type.includes('sitter') ? (
                          <Calendar className="w-4 h-4 text-sky-600" />
                        ) : n.type.includes('lost') ? (
                          <MapPin className="w-4 h-4 text-red-600" />
                        ) : (
                          <Sparkles className="w-4 h-4 text-amber-600" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className={`text-sm ${!n.read ? 'font-black text-[#3C2415]' : 'font-semibold text-[#5E4B3C]'}`}>
                          {n.title}
                        </p>
                        <p className="text-xs text-[#6B5646] mt-0.5 line-clamp-2">{n.message}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Delete alert"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteAlert(n.id);
                      }}
                      className="text-gray-400 hover:text-red-500 p-1 bg-transparent border-none cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* Two-pane desktop / toggleable mobile Inbox + Conversation View */
          <div className="grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] gap-4 items-stretch">
            {/* Left Pane: Grouped Conversation List */}
            <div
              data-testid="inbox-thread-list"
              className={`${
                mobileShowThread && activeThread ? 'hidden lg:flex' : 'flex'
              } flex-col bg-white border border-[#E8DDD4] rounded-3xl overflow-hidden shadow-xs min-h-[460px]`}
            >
              <div className="px-4 py-3 border-b border-[#F0E8E0] bg-[#FAF6F4] flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-wider text-[#8B5E3C]">
                  Conversations ({filteredThreads.length})
                </span>
              </div>

              {filteredThreads.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-2">
                  <MessageSquare className="w-8 h-8 text-[#C4A88B]" />
                  <p className="text-sm font-bold text-[#3C2415]">No conversations yet</p>
                  <p className="text-xs text-[#6B5646]">
                    Chats from Pet Sitting, Adoption shelters, and Lost &amp; Found reports appear here.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[#F0E8E0] overflow-y-auto max-h-[600px]">
                  {filteredThreads.map((thread) => {
                    const isSelected = activeThread?.threadKey === thread.threadKey;
                    const badge = TYPE_META[thread.type];
                    return (
                      <SwipeToDeleteRow key={thread.threadKey} onDelete={() => handleHideThread(thread)}>
                      <button
                        type="button"
                        data-testid={`inbox-thread-${thread.type}-${thread.targetId}`}
                        onClick={() => handleSelectThread(thread)}
                        className={`w-full text-left p-4 transition-colors flex items-start gap-3 border-none cursor-pointer ${
                          isSelected ? 'bg-[#FAF3EC]' : 'bg-white hover:bg-[#FDFAF7]'
                        }`}
                      >
                        <div className="w-11 h-11 rounded-2xl overflow-hidden bg-[#FAF6F4] border border-[#E8DDD4] shrink-0 flex items-center justify-center">
                          {thread.photoUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={thread.photoUrl} alt="" className="w-full h-full object-cover" />
                          ) : thread.type === 'adoption' ? (
                            <Heart className="w-5 h-5 text-emerald-600" />
                          ) : thread.type === 'lost' ? (
                            <MapPin className="w-5 h-5 text-red-600" />
                          ) : (
                            <PawPrint className="w-5 h-5 text-[#8B5E3C]" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge.badgeClass}`}>
                              {badge.label}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[10px] text-[#8B7E7D]">{formatTimeLabel(thread.lastMessageAt)}</span>
                              {thread.unreadCount > 0 && (
                                <span className="bg-red-500 text-white text-[10px] font-bold min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center">
                                  {thread.unreadCount}
                                </span>
                              )}
                            </div>
                          </div>
                          <p className="text-sm font-black text-[#3C2415] truncate">{thread.title}</p>
                          <p className="text-[11px] text-[#6B5646] truncate">{thread.subtitle}</p>
                          <p className="text-xs text-[#4A3E3D] truncate mt-1">{thread.lastMessage}</p>
                        </div>
                      </button>
                      </SwipeToDeleteRow>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Pane: One Unified Conversation View */}
            <div
              data-testid="inbox-conversation-pane"
              className={`${
                mobileShowThread && activeThread ? 'flex' : 'hidden lg:flex'
              } flex-col bg-white border border-[#E8DDD4] rounded-3xl overflow-hidden shadow-xs min-h-[500px]`}
            >
              {!activeThread ? (
                <div className="flex-1 flex flex-col items-center justify-center p-10 text-center gap-2">
                  <MessageSquare className="w-10 h-10 text-[#C4A88B]" />
                  <p className="text-base font-extrabold text-[#3C2415]">Select a conversation</p>
                  <p className="text-xs text-[#6B5646] max-w-xs">
                    Pick any Sitter, Adoption, or Lost Pet thread on the left to read and reply privately.
                  </p>
                </div>
              ) : (
                <>
                  {/* Conversation Header */}
                  <div className="px-4 sm:px-5 py-3.5 border-b border-[#F0E8E0] bg-[#FAF6F4] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => setMobileShowThread(false)}
                        aria-label="Back to messages list"
                        className="lg:hidden p-1.5 rounded-full bg-white border border-[#E8DDD4] text-[#3C2415] cursor-pointer"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h2 className="text-sm sm:text-base font-black text-[#3C2415] truncate">
                            {activeThread.title}
                          </h2>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                              TYPE_META[activeThread.type].badgeClass
                            }`}
                          >
                            {TYPE_META[activeThread.type].label}
                          </span>
                        </div>
                        <p className="text-xs text-[#6B5646] truncate">{activeThread.subtitle}</p>
                      </div>
                    </div>
                    <div className="shrink-0 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleHideThread()}
                      aria-label="Remove conversation from my inbox"
                      data-testid="inbox-hide-thread-btn"
                      className="shrink-0 p-1.5 rounded-full bg-white border border-[#E8DDD4] text-[#8B7E7D] hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <Link
                      href={activeThread.contextHref}
                      className="shrink-0 inline-flex items-center gap-1 text-xs font-bold text-[#8B5E3C] bg-white hover:bg-[#FAF3EC] border border-[#E8DDD4] px-3 py-1.5 rounded-full no-underline"
                    >
                      <span>View</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                    </div>
                  </div>

                  {/* Message Thread */}
                  <div className="flex-1 p-4 sm:p-5 space-y-3 overflow-y-auto max-h-[430px] bg-[#FDFAF7]">
                    {isThreadLoading ? (
                      <div className="flex items-center justify-center py-12 text-xs font-bold text-[#8B5E3C] gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Loading messages…</span>
                      </div>
                    ) : messages.length === 0 ? (
                      <div className="text-center py-12 text-xs text-[#6B5646]">
                        Start the conversation with {activeThread.counterpartName}.
                      </div>
                    ) : (
                      messages.map((msg, idx) => {
                        const prevHeading = idx > 0 ? formatDateHeading(messages[idx - 1].createdAt) : '';
                        const heading = formatDateHeading(msg.createdAt);
                        return (
                          <React.Fragment key={msg.id}>
                            {heading !== prevHeading && (
                              <div className="text-center my-2">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-[#8B7E7D] bg-[#FAF3EC] px-2.5 py-0.5 rounded-full">
                                  {heading}
                                </span>
                              </div>
                            )}
                            <div className={`flex flex-col ${msg.isMine ? 'items-end' : 'items-start'}`}>
                              <span className="text-[10px] font-semibold text-[#8B7E7D] mb-0.5 px-1">
                                {msg.senderLabel}
                              </span>
                              <div
                                className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm shadow-2xs ${
                                  msg.isMine
                                    ? 'bg-[#8B5E3C] text-white rounded-br-sm'
                                    : 'bg-white border border-[#E8DDD4] text-[#3C2415] rounded-bl-sm'
                                }`}
                              >
                                <p className="whitespace-pre-wrap break-words leading-snug">{msg.message}</p>
                                <div
                                  className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                                    msg.isMine ? 'text-white/75' : 'text-[#8B7E7D]'
                                  }`}
                                >
                                  <span>{formatTimeLabel(msg.createdAt)}</span>
                                  {msg.isMine &&
                                    (msg.read ? <CheckCheck className="w-3 h-3" /> : <Check className="w-3 h-3" />)}
                                </div>
                              </div>
                            </div>
                          </React.Fragment>
                        );
                      })
                    )}
                    <div ref={bottomRef} />
                  </div>

                  {/* Composer */}
                  {activeThread.canReply ? (
                    <form onSubmit={handleSend} className="p-3 sm:p-4 border-t border-[#F0E8E0] bg-white space-y-2">
                      {sendError && <p className="text-xs font-semibold text-red-600">{sendError}</p>}
                      <div className="flex items-end gap-2">
                        <textarea
                          rows={2}
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          placeholder={`Message ${activeThread.counterpartName}…`}
                          data-testid="inbox-reply-input"
                          className="flex-1 bg-[#FDFAF7] border border-[#E8DDD4] rounded-2xl px-3.5 py-2.5 text-sm text-[#3C2415] focus:outline-none focus:border-[#8B5E3C] resize-none"
                        />
                        <button
                          type="submit"
                          disabled={sending || !draft.trim()}
                          data-testid="inbox-send-btn"
                          className="h-10 px-4 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs rounded-full flex items-center gap-1.5 cursor-pointer border-none disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{sending ? 'Sending' : 'Send'}</span>
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="p-3 text-center text-xs font-semibold text-[#6B5646] bg-[#FAF6F4] border-t border-[#F0E8E0]">
                      This conversation is closed ({activeThread.status}).
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SwipeToDeleteRow({ onDelete, children }: { onDelete: () => void; children: React.ReactNode }) {
  const OPEN = 88;
  const [x, setX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; base: number; moved: boolean; lock: 'h' | 'v' | null } | null>(null);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    start.current = { x: e.clientX, y: e.clientY, base: x, moved: false, lock: null };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = start.current;
    if (!st) return;
    const dx = e.clientX - st.x;
    const dy = e.clientY - st.y;
    if (!st.lock) {
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
        st.lock = 'h';
        setDragging(true);
        e.currentTarget.setPointerCapture(e.pointerId);
      } else if (Math.abs(dy) > 8) {
        st.lock = 'v';
      }
    }
    if (st.lock === 'h') {
      st.moved = true;
      setX(Math.max(-OPEN - 20, Math.min(0, st.base + dx)));
    }
  };
  const finish = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = start.current;
    start.current = null;
    setDragging(false);
    if (st?.lock === 'h') {
      setX(x < -OPEN / 2 ? -OPEN : 0);
      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    }
  };
  // A swipe must not also count as a tap on the row.
  const onClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (start.current?.moved || x !== 0) {
      e.preventDefault();
      e.stopPropagation();
      if (x !== 0) setX(0);
    }
  };

  return (
    <div className="relative overflow-hidden">
      <button
        type="button"
        onClick={() => { setX(0); onDelete(); }}
        aria-label="Delete conversation"
        data-testid="inbox-swipe-delete-btn"
        className="absolute inset-y-0 right-0 bg-red-600 text-white text-sm font-bold flex items-center justify-center border-none cursor-pointer"
        style={{ width: OPEN }}
      >
        Delete
      </button>
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        onClickCapture={onClickCapture}
        style={{ transform: `translateX(${x}px)`, transition: dragging ? 'none' : 'transform 180ms ease', touchAction: 'pan-y' }}
        className="relative bg-white"
      >
        {children}
      </div>
    </div>
  );
}

export default function MessagesPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FDFAF7] flex items-center justify-center text-xs font-bold text-[#8B5E3C]">
          Loading Messages…
        </div>
      }
    >
      <MessagesInboxContent />
    </Suspense>
  );
}
