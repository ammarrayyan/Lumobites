'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import { X, Send, CheckCheck, Check, Phone, Video, Info, PawPrint, Dog, Cat, Star, Ban } from 'lucide-react';
import PetPhotoCarousel from './PetPhotoCarousel';
import BookingProgressStepper from './BookingProgressStepper';
import { useScrollLock } from '@/lib/useScrollLock';
import { hapticSuccess } from '@/lib/haptics';
import { extractAdoptionMeta } from '@/lib/adoptionMetaHelper';
import { getSessionAuthHeaders } from '@/lib/authHelper';

const PartnerReviewModal = dynamic(() => import('./PartnerReviewModal'), { ssr: false });

// Privacy: show first name + last initial only (e.g. "Ammar Alrayyan" → "Ammar A.")
function formatName(fullName: string): string {
  if (!fullName) return 'User';
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

interface Message {
  id: string;
  booking_id: string;
  sender_email: string;
  receiver_email: string;
  message: string;
  read: boolean;
  created_at: string;
}

interface ChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  bookingId: string;
  currentUserEmail: string;
  currentUserName?: string;
  otherUserName: string;
  bookingDetails: string;
  otherUserEmail: string;
  otherUserType: 'sitter' | 'user' | 'shelter' | 'poster';
  onReport: (email: string, type: 'sitter' | 'user' | 'shelter' | 'poster') => void;
  onBlock?: (email: string) => void;
  petDetails?: any;
  chatType?: 'petsitting' | 'adoption' | 'lost_pets';
  shelterId?: string;
  bookingStatus?: string;
  bookingDates?: string;
  bookingCreatedAt?: string;
}

function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const initials = name ? name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase() : '?';
  const colors = [
    'from-[#8B5E3C] to-[#B86B3A]',
    'from-[#A67C52] to-[#C2652A]',
    'from-[#7A5234] to-[#A67C52]',
    'from-[#C2652A] to-[#8B5E3C]',
    'from-[#6B4A32] to-[#B86B3A]',
  ];
  const colorIdx = name.charCodeAt(0) % colors.length;
  const sz = size === 'sm' ? 'w-7 h-7 text-[10px]' : size === 'lg' ? 'w-12 h-12 text-base' : 'w-9 h-9 text-xs';
  return (
    <div className={`${sz} rounded-full bg-gradient-to-br ${colors[colorIdx]} flex items-center justify-center text-white font-bold shrink-0 shadow-sm`}>
      {initials}
    </div>
  );
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDateHeader(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
}

function shouldShowDateHeader(currentMsg: Message, prevMsg?: Message): boolean {
  if (!prevMsg) return true;
  return formatDateHeader(currentMsg.created_at) !== formatDateHeader(prevMsg.created_at);
}

function getMessageGroup(msg: Message, index: number, allMsgs: Message[]): 'single' | 'first' | 'middle' | 'last' {
  const prev = allMsgs[index - 1];
  const next = allMsgs[index + 1];

  const isSameGroup = (a?: Message, b?: Message) => {
    if (!a || !b) return false;
    const sameEmail = (a.sender_email || '').toLowerCase().trim() === (b.sender_email || '').toLowerCase().trim();
    const sameDay = formatDateHeader(a.created_at) === formatDateHeader(b.created_at);
    return sameEmail && sameDay;
  };

  const sameAsPrev = isSameGroup(prev, msg);
  const sameAsNext = isSameGroup(msg, next);

  if (!sameAsPrev && !sameAsNext) return 'single';
  if (!sameAsPrev && sameAsNext) return 'first';
  if (sameAsPrev && sameAsNext) return 'middle';
  return 'last';
}

export default function ChatModal({
  isOpen,
  onClose,
  bookingId,
  currentUserEmail,
  currentUserName,
  otherUserName,
  bookingDetails,
  otherUserEmail,
  otherUserType,
  onReport,
  onBlock,
  petDetails,
  chatType = 'petsitting',
  shelterId,
  bookingStatus,
  bookingDates,
  bookingCreatedAt,
}: ChatModalProps) {
  const [mounted, setMounted] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [showPetProfile, setShowPetProfile] = useState(false);
  const [newMessage, setNewMessage] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [adopterConfirmState, setAdopterConfirmState] = useState<'asking' | 'confirmed' | 'declined' | null>(null);
  const [isMarkingAdopted, setIsMarkingAdopted] = useState(false);
  const [currentPetStatus, setCurrentPetStatus] = useState<string>(petDetails?.status || 'available');
  const [adoptionPetData, setAdoptionPetData] = useState<any>(petDetails || null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (petDetails) {
      setAdoptionPetData(petDetails);
      if (petDetails.status) {
        setCurrentPetStatus(petDetails.status);
      }
    }
  }, [petDetails]);

  useEffect(() => {
    if (chatType === 'adoption' && (currentPetStatus === 'adopted' || adoptionPetData?.status === 'adopted' || petDetails?.status === 'adopted')) {
      const userEmail = (currentUserEmail || '').toLowerCase().trim();
      const sId = shelterId || petDetails?.shelter_id || adoptionPetData?.shelter_id;
      const pId = bookingId || petDetails?.id || adoptionPetData?.id;

      if (userEmail) {
        if (
          (pId && typeof window !== 'undefined' && localStorage.getItem(`lumo_adoption_declined_${pId}_${userEmail}`) === 'true') ||
          (sId && typeof window !== 'undefined' && localStorage.getItem(`lumo_adoption_declined_${sId}_${userEmail}`) === 'true')
        ) {
          setAdopterConfirmState('declined');
          return;
        }

        if (sId && typeof window !== 'undefined' && localStorage.getItem(`lumo_adoption_reviewed_${sId}_${userEmail}`) === 'true') {
          setAdopterConfirmState('confirmed');
          return;
        }

        if (sId) {
          fetch(`/api/adoption/shelter-reviews?shelter_id=${encodeURIComponent(sId)}`)
            .then(res => res.json())
            .then(data => {
              if (data && Array.isArray(data.reviews)) {
                const myReview = data.reviews.find((r: any) => (r.ownerEmail || '').toLowerCase().trim() === userEmail);
                if (myReview) {
                  setAdopterConfirmState('confirmed');
                }
              }
            })
            .catch(() => {});
        }
      }
    }
  }, [chatType, currentPetStatus, adoptionPetData, petDetails, shelterId, bookingId, currentUserEmail]);

  const handleMarkAdopted = async () => {
    const petName = adoptionPetData?.name || petDetails?.name || 'this pet';
    if (!confirm(`Mark ${petName} as adopted? This will update the listing and invite all adopters who inquired about ${petName} to leave a review.`)) {
      return;
    }
    setIsMarkingAdopted(true);
    try {
      const res = await fetch('/api/adoption/pets', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: bookingId,
          status: 'adopted',
          shelter_id: shelterId || petDetails?.shelter_id,
        }),
      });
      if (res.ok) {
        setCurrentPetStatus('adopted');
        setAdoptionPetData((prev: any) => ({
          ...(prev || {}),
          status: 'adopted',
          adopted_at: new Date().toISOString(),
        }));
        hapticSuccess();
        alert(`🎉 ${petName} has been marked as adopted! Review invitation notifications have been sent to inquirers.`);
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.error || 'Failed to update adoption status.');
      }
    } catch (err) {
      console.error('Failed to mark adopted:', err);
      alert('Network error while marking adoption.');
    } finally {
      setIsMarkingAdopted(false);
    }
  };

  const [viewportHeight, setViewportHeight] = useState<number | null>(null);
  const [viewportTop, setViewportTop] = useState<number>(0);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  useScrollLock(isOpen);

  // Track visualViewport height & top offset on mobile to keep modal pinned above software keyboard
  useEffect(() => {
    if (!isOpen) return;
    const updateViewport = () => {
      if (typeof window !== 'undefined' && window.visualViewport) {
        const vv = window.visualViewport;
        setViewportHeight(vv.height);
        setViewportTop(vv.offsetTop);
        setIsKeyboardOpen(vv.height < window.innerHeight * 0.82);
      }
    };
    updateViewport();
    window.visualViewport?.addEventListener('resize', updateViewport);
    window.visualViewport?.addEventListener('scroll', updateViewport);
    return () => {
      window.visualViewport?.removeEventListener('resize', updateViewport);
      window.visualViewport?.removeEventListener('scroll', updateViewport);
    };
  }, [isOpen]);

  const fetchMessages = useCallback(async (silent = false) => {
    if (!bookingId || !currentUserEmail) {
      if (!silent) setIsLoading(false);
      return;
    }
    try {
      const isAdoption = chatType === 'adoption';
      const isLostPets = chatType === 'lost_pets';
      let endpoint = `/api/petsitting/messages?booking_id=${bookingId}&email=${encodeURIComponent(currentUserEmail)}&t=${Date.now()}`;
      if (isAdoption) {
        const userEmailParam = otherUserType === 'user' ? otherUserEmail : currentUserEmail;
        const shelterEmailParam = otherUserType === 'user' ? currentUserEmail : otherUserEmail;
        endpoint = `/api/adoption/messages?pet_id=${bookingId}&user_email=${encodeURIComponent(userEmailParam || '')}&shelter_email=${encodeURIComponent(shelterEmailParam || '')}${shelterId ? `&shelter_id=${encodeURIComponent(shelterId)}` : ''}&t=${Date.now()}`;
      } else if (isLostPets) {
        const participantParam = otherUserEmail && otherUserEmail.toLowerCase().trim() !== currentUserEmail.toLowerCase().trim() ? otherUserEmail.toLowerCase().trim() : '';
        endpoint = `/api/lost-pets/messages?lost_pet_id=${bookingId}&email=${encodeURIComponent(currentUserEmail)}${participantParam ? `&participant=${encodeURIComponent(participantParam)}` : ''}&t=${Date.now()}`;
      }

      const res = await fetch(endpoint, {
        cache: 'no-store',
        headers: getSessionAuthHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setMessages(data.messages || []);
        if (data.pet) {
          setAdoptionPetData((prev: any) => ({ ...(prev || {}), ...data.pet }));
          if (data.pet.status) {
            setCurrentPetStatus(data.pet.status);
          }
        }
      }
    } catch {}
    finally { if (!silent) setIsLoading(false); }
  }, [bookingId, currentUserEmail, otherUserEmail, otherUserType, chatType, shelterId]);

  useEffect(() => {
    if (!isOpen) {
      setMessages([]);
      setIsLoading(true);
      return;
    }
    if (!bookingId) return;
    setIsLoading(true);
    setMessages([]);
    fetchMessages();

    // Poll every 3 seconds for active chat
    pollIntervalRef.current = setInterval(() => fetchMessages(true), 3000);

    // Immediately refresh when app or window regains focus on mobile
    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        fetchMessages(true);
      }
    };

    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
    };
  }, [isOpen, bookingId, fetchMessages]);

  useEffect(() => {
    const chatContainer = document.getElementById('chat-messages');
    if (chatContainer) {
      chatContainer.scrollTop = chatContainer.scrollHeight;
    }
  }, [messages]);

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setNewMessage(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = Math.min(e.target.scrollHeight, 128) + 'px';
  };

  const handleSend = async () => {
    const msgText = newMessage.trim();
    if (!msgText || isSending) return;

    const isAdoption = chatType === 'adoption';
    const isLostPets = chatType === 'lost_pets';

    if (isAdoption && (currentPetStatus === 'adopted' || adoptionPetData?.status === 'adopted' || petDetails?.status === 'adopted')) {
      return;
    }

    setIsSending(true);
    setNewMessage('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';

    const tempId = 'temp-' + Date.now();
    setMessages(prev => [...prev, {
      id: tempId, booking_id: bookingId, sender_email: currentUserEmail,
      receiver_email: '', message: msgText, read: false, created_at: new Date().toISOString(),
    }]);

    try {
      let endpoint = '/api/petsitting/messages';
      let body: any = { booking_id: bookingId, sender_email: currentUserEmail, receiver_email: otherUserEmail, message: msgText };

      if (isAdoption) {
        endpoint = '/api/adoption/messages';
        body = { pet_id: bookingId, shelter_id: shelterId || (petDetails as any)?.shelter_id || '', sender_email: currentUserEmail, receiver_email: otherUserEmail, message: msgText };
      } else if (isLostPets) {
        endpoint = '/api/lost-pets/messages';
        const receiverParam = otherUserEmail && otherUserEmail.toLowerCase().trim() !== currentUserEmail.toLowerCase().trim() ? otherUserEmail.toLowerCase().trim() : '';
        body = { lost_pet_id: bookingId, sender_email: currentUserEmail, receiver_email: receiverParam, message: msgText };
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(body),
      });
      if (res.ok) {
        hapticSuccess();
        await fetchMessages(true);
      } else {
        const err = await res.json().catch(() => ({}));
        alert(`Failed to send: ${err.error || 'Please try again'}`);
        setMessages(prev => prev.filter(m => m.id !== tempId));
        setNewMessage(msgText);
      }
    } catch {
      setMessages(prev => prev.filter(m => m.id !== tempId));
      setNewMessage(msgText);
    } finally {
      setIsSending(false);
    }
  };

  if (!isOpen || !mounted || typeof window === 'undefined') return null;

  const displayName = formatName(otherUserName);

  return createPortal(
    <div 
      className="fixed left-0 right-0 z-[100000] flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden"
      style={{
        top: typeof window !== 'undefined' && window.visualViewport ? `${viewportTop}px` : 0,
        height: viewportHeight ? `${viewportHeight}px` : '100dvh',
        overscrollBehavior: 'none',
        touchAction: 'none'
      }}
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
        style={{ animation: 'fadeIn 0.15s ease' }}
        onClick={onClose}
      />

      {/* Modal — fixed viewport height overlay */}
      <div
        className={`relative flex flex-col bg-white ${isKeyboardOpen ? 'rounded-none' : 'rounded-t-3xl sm:rounded-2xl'} overflow-hidden shadow-2xl w-full max-w-lg`}
        style={{ 
          height: isKeyboardOpen && viewportHeight ? `${viewportHeight}px` : (viewportHeight ? `${Math.min(viewportHeight * 0.95, 600)}px` : 'min(600px, 92dvh)'),
          maxHeight: '100%',
          touchAction: 'auto'
        }}
        onClick={e => e.stopPropagation()}
      >

        {/* ── HEADER ── */}
        <div className="shrink-0 bg-white border-b border-gray-100 px-4 pt-4 pb-3 flex items-center gap-3">
          {/* Drag pill (mobile) */}
          <div className="absolute top-2 left-1/2 -translate-x-1/2 w-8 h-1 rounded-full bg-gray-200 sm:hidden" />

          <div className="relative">
            <Avatar name={displayName} size="sm" />
            {/* Online dot */}
            <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-green-400 rounded-full ring-2 ring-white" />
          </div>

          <div className="flex-1 min-w-0">
            <p className="font-bold text-gray-900 text-[14px] leading-tight truncate">{displayName}</p>
            <p className="text-[10px] text-gray-500 truncate">{bookingDetails}</p>
          </div>

          {/* Action icons */}
          <div className="flex items-center gap-1">
            {petDetails && (
              <button 
                onClick={() => setShowPetProfile(prev => !prev)} 
                title="View Pet Care Profile"
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors mr-1 cursor-pointer ${
                  showPetProfile ? 'bg-amber-100 text-amber-700 hover:bg-amber-150' : 'hover:bg-amber-50 text-amber-600'
                }`}
              >
                <PawPrint size={16} />
              </button>
            )}
            {otherUserEmail && onBlock && (
              <button 
                onClick={() => onBlock(otherUserEmail)} 
                title={`Block ${displayName}`}
                className="w-8 h-8 rounded-full hover:bg-rose-50 flex items-center justify-center text-rose-600 transition-colors mr-1 cursor-pointer"
              >
                <Ban size={15} />
              </button>
            )}
            {otherUserEmail && (
              <button 
                onClick={() => onReport(otherUserEmail, otherUserType)} 
                title={`Report ${displayName}`}
                className="w-8 h-8 rounded-full hover:bg-red-50 flex items-center justify-center text-red-500 transition-colors mr-1 cursor-pointer"
              >
                <span className="text-xs">⚠️</span>
              </button>
            )}
            <button onClick={onClose} aria-label="Close chat" className="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-500 transition-colors cursor-pointer">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Shelter "Mark as Adopted" Action Banner — ONLY visible to the verified shelter, never to adopters */}
        {chatType === 'adoption' && otherUserType === 'user' && (() => {
          const shelterEmail = (
            petDetails?.shelters?.email ||
            petDetails?.shelter_email ||
            adoptionPetData?.shelters?.email ||
            adoptionPetData?.shelter_email ||
            ''
          ).toLowerCase().trim();
          const cleanUser = (currentUserEmail || '').toLowerCase().trim();
          
          // Must be the shelter user viewing the chat
          const isActuallyShelter = shelterEmail
            ? cleanUser === shelterEmail
            : (typeof window !== 'undefined' && !!localStorage.getItem('lumo_shelter_email'));
          if (!isActuallyShelter) return false;

          // Must NOT be already adopted
          const isAdopted = currentPetStatus === 'adopted' || adoptionPetData?.status === 'adopted' || petDetails?.status === 'adopted';
          if (isAdopted) return false;

          return true;
        })() && (
          <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-2.5 flex items-center justify-between gap-3 shrink-0">
            <div className="text-[11px] text-emerald-950 font-medium truncate">
              Adoption Inquiry for <span className="font-bold">{adoptionPetData?.name || petDetails?.name || 'Pet'}</span>
            </div>
            <button
              type="button"
              disabled={isMarkingAdopted}
              onClick={handleMarkAdopted}
              className="shrink-0 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-bold text-[11px] py-1.5 px-3 rounded-xl shadow-2xs transition-all flex items-center gap-1 cursor-pointer border-none"
            >
              {isMarkingAdopted ? 'Saving…' : '🏆 Mark as Adopted'}
            </button>
          </div>
        )}

        {/* Visual Booking Progress Tracker Stepper */}
        {bookingStatus && (
          <div className="border-b border-gray-100 bg-white">
            <BookingProgressStepper
              status={bookingStatus}
              dates={bookingDates}
              createdAt={bookingCreatedAt}
            />
          </div>
        )}

        {/* ── MESSAGES ── */}
        <div
          id="chat-messages"
          className="flex-1 overflow-y-auto py-3 px-3 space-y-[2px] flex flex-col scroll-smooth min-h-0"
          style={{ 
            background: 'linear-gradient(180deg, #FBF8F4 0%, #F5ECD7 100%)',
            overscrollBehavior: 'contain',
            WebkitOverflowScrolling: 'touch'
          }}
        >
          {isLoading ? (
            <div className="flex flex-col items-center justify-center h-full gap-3">
              <div className="flex gap-1.5">
                {[0, 1, 2].map(i => (
                  <div key={i} className="w-2 h-2 rounded-full bg-[#8B5E3C] animate-bounce" style={{ animationDelay: `${i * 0.15}s` }} />
                ))}
              </div>
              <p className="text-gray-400 text-xs">Loading messages</p>
            </div>
          ) : messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full gap-4 pb-8">
              <div className="w-20 h-20 rounded-full bg-white border border-[#E8DDD4] shadow-sm flex items-center justify-center">
                <PawPrint size={34} className="text-[#8B5E3C]" />
              </div>
              <div className="text-center">
                <p className="font-bold text-gray-800 text-[15px]">Say hello to {displayName}</p>
                <p className="text-gray-400 text-sm mt-1">This is the beginning of your conversation</p>
              </div>
            </div>
          ) : (
            <>
              {messages.map((msg, index) => {
                const isMine = msg.sender_email.toLowerCase() === currentUserEmail.toLowerCase();
                const isOptimistic = msg.id.startsWith('temp-');
                const showDate = shouldShowDateHeader(msg, messages[index - 1]);
                const group = getMessageGroup(msg, index, messages);
                const isFirst = group === 'first' || group === 'single';
                const isLast = group === 'last' || group === 'single';

                return (
                  <React.Fragment key={msg.id}>
                    {showDate && (
                      <div className="flex items-center justify-center my-3">
                        <span className="bg-white/80 backdrop-blur-xs text-gray-400 text-[11px] font-medium px-3 py-1 rounded-full shadow-2xs border border-gray-100">
                          {formatDateHeader(msg.created_at)}
                        </span>
                      </div>
                    )}

                    <div className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} ${isLast ? 'mb-2' : 'mb-0.5'}`}>
                      <div className="max-w-[78%] sm:max-w-[70%]">
                        {(() => {
                          const myRadius = [
                            isFirst ? 'rounded-tl-2xl rounded-tr-2xl' : 'rounded-tl-2xl rounded-tr-sm',
                            isLast ? 'rounded-bl-2xl rounded-br-sm' : 'rounded-bl-sm rounded-br-sm',
                          ].join(' ');
                          const theirRadius = [
                            isFirst ? 'rounded-tl-2xl rounded-tr-2xl' : 'rounded-tl-sm rounded-tr-2xl',
                            isLast ? 'rounded-br-2xl rounded-bl-sm' : 'rounded-br-sm rounded-bl-sm',
                          ].join(' ');

                          return (
                            <div>
                              <div
                                className={`px-3 py-2 rounded-2xl text-[13px] leading-relaxed break-words whitespace-pre-wrap max-w-full transition-opacity ${
                                  isMine
                                    ? `bg-[#8B5E3C] text-white ${myRadius} ${isOptimistic ? 'opacity-60' : 'opacity-100'}`
                                    : `bg-white text-gray-800 shadow-sm border border-gray-100 ${theirRadius}`
                                }`}
                                style={{ wordBreak: 'break-word' }}
                              >
                                {msg.message}
                              </div>

                              {/* Timestamp + status — only last in group */}
                              {isLast && (
                                <div className={`flex items-center gap-1 mt-1 ${isMine ? 'justify-end pr-1' : 'justify-start pl-1'}`}>
                                  <span className="text-[10.5px] text-gray-400">
                                    {isOptimistic ? 'Sending…' : formatTime(msg.created_at)}
                                  </span>
                                  {isMine && !isOptimistic && (
                                    msg.read
                                      ? <CheckCheck size={13} className="text-blue-400" />
                                      : <Check size={13} className="text-gray-300" />
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
            </>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* ── INPUT BAR OR RESOLVED / ADOPTED BANNER ── */}
        {(chatType === 'lost_pets' && (petDetails?.status === 'resolved' || bookingStatus === 'resolved')) ? (
          <div className="shrink-0 bg-emerald-50/90 border-t border-emerald-200 px-4 py-3.5 text-center">
            <p className="text-xs sm:text-sm font-bold text-emerald-900 flex items-center justify-center gap-1.5">
              <span>🎉</span> This case has been marked as resolved. Messaging is now closed.
            </p>
          </div>
        ) : (chatType === 'adoption' && (currentPetStatus === 'adopted' || adoptionPetData?.status === 'adopted' || petDetails?.status === 'adopted')) ? (() => {
          const petName = adoptionPetData?.name || petDetails?.name || 'This pet';
          const shelterDisplayName = otherUserName || 'Rescue Partner';

          if (otherUserType === 'shelter') {
            // Viewing as an adopter/inquirer
            if (adopterConfirmState === 'declined') {
              return (
                <div className="shrink-0 bg-emerald-50 border-t border-emerald-200 p-4 text-center space-y-1">
                  <p className="text-xs sm:text-sm font-bold text-emerald-900 flex items-center justify-center gap-1.5">
                    <span>🐾</span> Reviews are reserved for confirmed adopters. Messaging is now closed.
                  </p>
                </div>
              );
            }

            if (adopterConfirmState === 'confirmed') {
              return (
                <div className="shrink-0 bg-emerald-50 border-t border-emerald-200 p-4 text-center space-y-1">
                  <p className="text-xs sm:text-sm font-bold text-emerald-900 flex items-center justify-center gap-1.5">
                    <span>🎉</span> Thank you for your review! {petName} has found a home — messaging is now closed.
                  </p>
                </div>
              );
            }

            return (
              <div className="shrink-0 bg-[#FAF6F2] border-t border-[#E8DDD4] p-4 text-center space-y-2.5">
                <div className="w-10 h-10 bg-emerald-100 rounded-full flex items-center justify-center mx-auto text-emerald-700 text-lg">
                  🎉
                </div>
                <div>
                  <p className="text-sm font-black text-[#2E2419]">{petName} has found a home!</p>
                  <p className="text-xs text-[#8B7E7D] max-w-sm mx-auto mt-0.5">
                    Did you adopt {petName}? Share your experience with {shelterDisplayName} to help other adopters.
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAdopterConfirmState('confirmed');
                      setShowReviewModal(true);
                    }}
                    className="bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold py-2.5 px-4 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer border-none"
                  >
                    <Star className="w-4 h-4 fill-amber-300 text-amber-300" /> Yes, Review {shelterDisplayName}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const userEmail = (currentUserEmail || '').toLowerCase().trim();
                      const sId = shelterId || petDetails?.shelter_id || adoptionPetData?.shelter_id;
                      const pId = bookingId || petDetails?.id || adoptionPetData?.id;
                      if (userEmail && typeof window !== 'undefined') {
                        if (pId) localStorage.setItem(`lumo_adoption_declined_${pId}_${userEmail}`, 'true');
                        if (sId) localStorage.setItem(`lumo_adoption_declined_${sId}_${userEmail}`, 'true');
                      }
                      setAdopterConfirmState('declined');
                    }}
                    className="bg-white hover:bg-gray-100 text-gray-600 font-bold py-2.5 px-3.5 rounded-xl text-xs border border-gray-200 cursor-pointer"
                  >
                    I didn't adopt
                  </button>
                </div>
              </div>
            );
          }

          return (
            <div className="shrink-0 bg-emerald-50 border-t border-emerald-200 px-4 py-3.5 text-center">
              <p className="text-xs sm:text-sm font-bold text-emerald-900 flex items-center justify-center gap-1.5">
                <span>🎉</span> {petName} has been adopted — messaging is now closed.
              </p>
            </div>
          );
        })() : (
          <div className={`shrink-0 bg-white border-t border-gray-100 px-3 py-2 ${
            isKeyboardOpen
              ? 'pb-2'
              : 'pb-[max(12px,calc(env(safe-area-inset-bottom,0px)+8px))] sm:pb-3'
          }`}>
            <div className={`flex items-end gap-2 rounded-3xl border transition-all duration-200 px-3.5 py-2 ${
              newMessage ? 'border-[#8B5E3C] bg-white shadow-sm' : 'border-[#E8DDD4] bg-[#FAF6F4]'
            }`}>
              <textarea
                ref={textareaRef}
                value={newMessage}
                onChange={handleTextareaChange}
                onFocus={() => {
                  setTimeout(() => {
                    window.scrollTo(0, 0);
                    const chatContainer = document.getElementById('chat-messages');
                    if (chatContainer) chatContainer.scrollTop = chatContainer.scrollHeight;
                  }, 100);
                }}
                placeholder={`Message ${displayName}…`}
                rows={1}
                className="flex-1 bg-transparent border-none focus:outline-none resize-none text-[14px] text-gray-800 placeholder-gray-400 leading-relaxed py-0.5"
                style={{ maxHeight: '128px', border: 'none', background: 'transparent', boxShadow: 'none', borderRadius: 0, padding: '2px 0' }}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
                }}
              />
              <button
                onClick={handleSend}
                disabled={!newMessage.trim() || isSending}
                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-all duration-150 mb-0.5 cursor-pointer ${
                  newMessage.trim() && !isSending
                    ? 'bg-[#8B5E3C] hover:bg-[#7A5234] active:scale-90 text-white shadow-md'
                    : 'bg-[#EFE5DA] text-[#B8A898] cursor-not-allowed'
                }`}
              >
                {isSending
                  ? <div className="w-3.5 h-3.5 border-[2px] border-white/30 border-t-white rounded-full animate-spin" />
                  : <Send size={15} className={newMessage.trim() ? 'translate-x-[1px]' : ''} />
                }
              </button>
            </div>
            <p className="text-center text-[10px] text-gray-400 mt-1 select-none hidden sm:block">
              Enter to send &middot; Shift+Enter for new line
            </p>
          </div>
        )}

        {/* ── PET CARE PROFILE DRAWER ── */}
        {showPetProfile && petDetails && (
          <div 
            className="absolute inset-x-0 bottom-0 top-[60px] bg-white z-20 flex flex-col p-4 pb-4 overflow-y-auto border-t border-gray-100"
            style={{ animation: 'slideUp 0.2s ease-out', overscrollBehavior: 'contain' }}
          >
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
              <h4 className="font-black text-gray-800 text-[15px] flex items-center gap-1.5">
                <PawPrint className="w-5 h-5 text-[#8B5E3C]" /> Pet Care Profile
              </h4>
              <button 
                onClick={() => setShowPetProfile(false)}
                className="text-[11px] font-bold text-[#8B5E3C] hover:underline cursor-pointer border-none bg-transparent"
              >
                Back to Chat
              </button>
            </div>

            <div className="flex gap-4 mb-4 items-center">
              <PetPhotoCarousel
                photoUrls={petDetails.photo_urls || (petDetails.photo_url ? [petDetails.photo_url] : [])}
                petType={petDetails.pet_type}
                className="w-16 h-16 rounded-xl"
              />
              <div>
                <h5 className="font-bold text-gray-900 text-[15px]">{petDetails.pet_name}</h5>
                <p className="text-xs text-gray-500">
                  {petDetails.breed && `${petDetails.breed}`}
                  {petDetails.gender && ` • ${petDetails.gender}`}
                  {petDetails.age && ` • ${petDetails.age}`}
                  {petDetails.weight && ` • ${petDetails.weight}`}
                </p>
              </div>
            </div>

            <div className="space-y-3.5 text-xs text-gray-700">
              {petDetails.spayed_neutered !== undefined && (
                <div className="flex justify-between items-center bg-gray-50 px-3 py-2 rounded-xl border border-gray-100">
                  <span className="font-bold text-gray-600">Spayed/Neutered</span>
                  <span className="font-semibold">{petDetails.spayed_neutered ? 'Yes' : 'No'}</span>
                </div>
              )}

              {petDetails.feeding_schedule && (
                <div className="space-y-1">
                  <span className="font-bold text-gray-600 block">🥣 Feeding Schedule</span>
                  <div className="bg-amber-50/50 border border-amber-100 p-2.5 rounded-xl leading-relaxed text-gray-700">
                    {petDetails.feeding_schedule}
                  </div>
                </div>
              )}

              {petDetails.medication && (
                <div className="space-y-1">
                  <span className="font-bold text-gray-600 block">💊 Medications</span>
                  <div className="bg-red-50/40 border border-red-100 p-2.5 rounded-xl leading-relaxed text-gray-700">
                    {petDetails.medication}
                  </div>
                </div>
              )}

              {petDetails.behavior_notes && (
                <div className="space-y-1">
                  <span className="font-bold text-gray-600 block">🧠 Behavior Notes</span>
                  <div className="bg-blue-50/40 border border-blue-100 p-2.5 rounded-xl leading-relaxed text-gray-700">
                    {petDetails.behavior_notes}
                  </div>
                </div>
              )}

              {(petDetails.vet_name || petDetails.vet_phone) && (
                <div className="space-y-1">
                  <span className="font-bold text-gray-600 block">🏥 Veterinary Contact</span>
                  <div className="bg-gray-50 border border-gray-200 p-2.5 rounded-xl space-y-0.5 text-gray-700">
                    {petDetails.vet_name && <div><strong>Clinic/Vet:</strong> {petDetails.vet_name}</div>}
                    {petDetails.vet_phone && <div><strong>Phone:</strong> {petDetails.vet_phone}</div>}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {showReviewModal && (
        <PartnerReviewModal
          isOpen={showReviewModal}
          onClose={() => setShowReviewModal(false)}
          partnerId={shelterId || petDetails?.shelter_id || ''}
          partnerName={otherUserName || 'Rescue Partner'}
          partnerType="shelter"
          currentUserEmail={currentUserEmail}
          currentUserName={currentUserName}
          onSuccess={() => {
            const userEmail = (currentUserEmail || '').toLowerCase().trim();
            const sId = shelterId || petDetails?.shelter_id || adoptionPetData?.shelter_id;
            if (userEmail && sId && typeof window !== 'undefined') {
              localStorage.setItem(`lumo_adoption_reviewed_${sId}_${userEmail}`, 'true');
            }
            setAdopterConfirmState('confirmed');
          }}
        />
      )}

      <style>{`
        @keyframes fadeIn { from { opacity: 0 } to { opacity: 1 } }
        @keyframes slideUp { from { opacity: 0; transform: translateY(24px) scale(0.97) } to { opacity: 1; transform: translateY(0) scale(1) } }
      `}</style>
    </div>,
    document.body
  );
}
