import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { formatSitterName } from '@/lib/email-template';
import { formatPublicCity } from '@/lib/formatCity';
import { sendPushNotification } from '@/lib/push';
import {
  type InboxMessageItem,
  type InboxThreadSummary,
  type InboxThreadType,
  openParticipantToken,
  safeInboxDisplayName,
  safeInboxSnippet,
  sealParticipantToken,
} from '@/lib/inboxThreads';

export const dynamic = 'force-dynamic';

const NO_CACHE = { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' };

interface RawChatMessageRow {
  id: string;
  booking_id: string;
  sender_email: string;
  receiver_email: string;
  message: string;
  read: boolean;
  created_at: string;
}

interface RawAdoptMessageRow {
  id: string;
  pet_id: string;
  shelter_id?: string | null;
  sender_email: string;
  receiver_email: string;
  message: string;
  read: boolean;
  created_at: string;
}

interface RawSittingRequestRow {
  id: string;
  booking_number?: string | null;
  owner_email?: string | null;
  owner_name?: string | null;
  sitter_id?: string | null;
  pet_name?: string | null;
  dates?: string | null;
  status?: string | null;
  sitters?:
    | { id?: string; name?: string | null; email?: string | null }
    | Array<{ id?: string; name?: string | null; email?: string | null }>
    | null;
}

interface RawLostPetRow {
  id: string;
  pet_name?: string | null;
  pet_type?: string | null;
  species?: string | null;
  city?: string | null;
  status?: string | null;
  photo_url?: string | null;
  contact_email?: string | null;
}

interface RawAdoptPetRow {
  id: string;
  name?: string | null;
  species?: string | null;
  photo_urls?: string[] | null;
  status?: string | null;
  shelter_id?: string | null;
  shelters?:
    | { id?: string; org_name?: string | null; email?: string | null }
    | Array<{ id?: string; org_name?: string | null; email?: string | null }>
    | null;
}

function firstRel<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

function getCounterpartEmail(sender: string, receiver: string, viewer: string): string {
  const s = (sender || '').toLowerCase().trim();
  const r = (receiver || '').toLowerCase().trim();
  const v = viewer.toLowerCase().trim();
  return s === v ? r : s;
}

function threadKeyFor(type: InboxThreadType, targetId: string, tokenOrHash: string): string {
  return `${type}:${targetId}:${tokenOrHash}`;
}

export async function GET(request: NextRequest) {
  try {
    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!verifiedEmail) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401, headers: NO_CACHE });
    }

    const viewer = verifiedEmail.toLowerCase().trim();
    const { searchParams } = new URL(request.url);
    const summaryOnly = searchParams.get('summary') === '1';
    const selectedTypeRaw = (searchParams.get('type') || '').toLowerCase().trim();
    const selectedId = (searchParams.get('id') || '').trim();
    const selectedPt = searchParams.get('pt') || '';
    const legacyParticipant = (searchParams.get('participant') || searchParams.get('adopter') || searchParams.get('user_email') || '')
      .toLowerCase()
      .trim();

    const [chatRes, adoptRes, notifCountRes] = await Promise.all([
      supabaseAdmin
        .from('messages')
        .select('id, booking_id, sender_email, receiver_email, message, read, created_at')
        .or(`sender_email.eq.${viewer},receiver_email.eq.${viewer}`)
        .order('created_at', { ascending: false })
        .limit(500),
      supabaseAdmin
        .from('adoption_messages')
        .select('id, pet_id, shelter_id, sender_email, receiver_email, message, read, created_at')
        .or(`sender_email.eq.${viewer},receiver_email.eq.${viewer}`)
        .order('created_at', { ascending: false })
        .limit(500),
      supabaseAdmin
        .from('notifications')
        .select('id, type', { count: 'exact' })
        .ilike('recipient_email', viewer)
        .eq('read', false),
    ]);

    const chatRows = (chatRes.data || []) as RawChatMessageRow[];
    const adoptRows = ((adoptRes.data || []) as RawAdoptMessageRow[]).filter(
      (m) => !m.message?.startsWith('<!-- LUMO_SHELTER_REVIEW:')
    );

    const bookingIds = Array.from(
      new Set([
        ...chatRows.map((m) => String(m.booking_id)).filter(Boolean),
        ...(selectedTypeRaw === 'sitter' || selectedTypeRaw === 'lost' ? (selectedId ? [selectedId] : []) : []),
      ])
    );

    const adoptPetIds = Array.from(
      new Set([
        ...adoptRows.map((m) => String(m.pet_id)).filter(Boolean),
        ...(selectedTypeRaw === 'adoption' && selectedId ? [selectedId] : []),
      ])
    );

    const [sittingReqRes, lostPetsRes, adoptPetsRes, vetRes, daycareRes] = await Promise.all([
      bookingIds.length > 0
        ? supabaseAdmin
            .from('sitting_requests')
            .select('id, booking_number, owner_email, owner_name, sitter_id, pet_name, dates, status, sitters(id, name, email)')
            .in('id', bookingIds)
        : Promise.resolve({ data: [] }),
      bookingIds.length > 0
        ? supabaseAdmin
            .from('lost_pets')
            .select('id, pet_name, pet_type, species, city, status, photo_url, contact_email')
            .in('id', bookingIds)
        : Promise.resolve({ data: [] }),
      adoptPetIds.length > 0
        ? supabaseAdmin
            .from('adoption_pets')
            .select('id, name, species, photo_urls, status, shelter_id, shelters(id, org_name, email)')
            .in('id', adoptPetIds)
        : Promise.resolve({ data: [] }),
      bookingIds.length > 0
        ? supabaseAdmin
            .from('vet_inquiries')
            .select('id, pet_name, status, owner_email, vet_clinics(clinic_name, email)')
            .in('id', bookingIds)
        : Promise.resolve({ data: [] }),
      bookingIds.length > 0
        ? supabaseAdmin
            .from('daycare_inquiries')
            .select('id, pet_name, status, owner_email, pet_daycares(business_name, email)')
            .in('id', bookingIds)
        : Promise.resolve({ data: [] }),
    ]);

    const sittingById = new Map<string, RawSittingRequestRow>();
    for (const r of (sittingReqRes.data || []) as RawSittingRequestRow[]) {
      sittingById.set(String(r.id), r);
    }
    const lostById = new Map<string, RawLostPetRow>();
    for (const lp of (lostPetsRes.data || []) as RawLostPetRow[]) {
      lostById.set(String(lp.id), lp);
    }
    const adoptById = new Map<string, RawAdoptPetRow>();
    for (const ap of (adoptPetsRes.data || []) as RawAdoptPetRow[]) {
      adoptById.set(String(ap.id), ap);
    }
    const vetById = new Map<string, { pet_name?: string; status?: string; clinic_name?: string }>();
    for (const vi of (vetRes.data || []) as Array<{
      id: string;
      pet_name?: string;
      status?: string;
      vet_clinics?: { clinic_name?: string } | Array<{ clinic_name?: string }> | null;
    }>) {
      const c = firstRel(vi.vet_clinics);
      vetById.set(String(vi.id), { pet_name: vi.pet_name, status: vi.status, clinic_name: c?.clinic_name });
    }
    const daycareById = new Map<string, { pet_name?: string; status?: string; business_name?: string }>();
    for (const di of (daycareRes.data || []) as Array<{
      id: string;
      pet_name?: string;
      status?: string;
      pet_daycares?: { business_name?: string } | Array<{ business_name?: string }> | null;
    }>) {
      const d = firstRel(di.pet_daycares);
      daycareById.set(String(di.id), { pet_name: di.pet_name, status: di.status, business_name: d?.business_name });
    }

    type InternalThread = {
      summary: InboxThreadSummary;
      counterpartEmail: string;
      messages: RawChatMessageRow[] | RawAdoptMessageRow[];
    };

    const threadMap = new Map<string, InternalThread>();

    // 1. Group Sitter (and Vet/Daycare) + Lost Pet messages
    for (const m of chatRows) {
      const targetId = String(m.booking_id);
      const counterpart = getCounterpartEmail(m.sender_email, m.receiver_email, viewer);
      const lostPet = lostById.get(targetId);
      const sittingReq = sittingById.get(targetId);
      const vetInq = vetById.get(targetId);
      const daycareInq = daycareById.get(targetId);

      const type: InboxThreadType = lostPet && !sittingReq && !vetInq && !daycareInq ? 'lost' : 'sitter';
      const bucketId =
        type === 'sitter'
          ? `${type}:${targetId}`
          : `${type}:${targetId}:${counterpart || 'thread'}`;

      let existing = threadMap.get(bucketId);
      if (!existing) {
        const pt = sealParticipantToken(viewer, counterpart);
        let title = 'Pet Sitter Conversation';
        let subtitle = '';
        let counterpartName = 'Neighbor';
        const photoUrl = lostPet?.photo_url || '';
        let status = 'active';
        let canReply = true;
        let contextHref = `/petsitting?booking=${encodeURIComponent(targetId)}`;

        if (type === 'sitter') {
          if (sittingReq) {
            const sitterObj = firstRel(sittingReq.sitters);
            const isViewerOwner = (sittingReq.owner_email || '').toLowerCase().trim() === viewer;
            counterpartName = isViewerOwner
              ? formatSitterName(sitterObj?.name)
              : safeInboxDisplayName(sittingReq.owner_name, 'Pet Owner');
            title = `${counterpartName} • ${sittingReq.pet_name || 'Booking'}`;
            subtitle = `${sittingReq.booking_number ? `${sittingReq.booking_number} • ` : ''}${sittingReq.dates || 'Pet Sitting'}`;
            status = sittingReq.status || 'pending';
            canReply = status !== 'cancelled' && status !== 'completed';
            contextHref = isViewerOwner
              ? `/petsitting?tab=owner&booking=${encodeURIComponent(targetId)}`
              : `/petsitting?section=requests&booking=${encodeURIComponent(targetId)}`;
          } else if (vetInq) {
            counterpartName = vetInq.clinic_name || 'Vet Clinic';
            title = `${counterpartName} • ${vetInq.pet_name || 'Care Inquiry'}`;
            subtitle = 'Veterinary Boarding Inquiry';
            status = vetInq.status || 'pending';
          } else if (daycareInq) {
            counterpartName = daycareInq.business_name || 'Pet Daycare';
            title = `${counterpartName} • ${daycareInq.pet_name || 'Daycare Inquiry'}`;
            subtitle = 'Pet Daycare Inquiry';
            status = daycareInq.status || 'pending';
          }
        } else if (lostPet) {
          const isViewerOwner = (lostPet.contact_email || '').toLowerCase().trim() === viewer;
          counterpartName = isViewerOwner
            ? 'Neighbor'
            : lostPet.pet_type === 'found'
            ? 'Finder'
            : 'Pet Owner';
          const petLabel = lostPet.pet_name || `${lostPet.pet_type === 'found' ? 'Found' : 'Lost'} ${lostPet.species || 'Pet'}`;
          title = `${petLabel} • ${counterpartName}`;
          const publicCity = formatPublicCity(lostPet.city) || lostPet.city || 'Nearby Area';
          subtitle = `${lostPet.pet_type === 'found' ? 'Found' : 'Lost'} ${lostPet.species || 'pet'} • ${publicCity}`;
          status = lostPet.status || 'active';
          canReply = status !== 'resolved';
          contextHref = `/lost-pets/${encodeURIComponent(targetId)}`;
        }

        existing = {
          counterpartEmail: counterpart,
          messages: [],
          summary: {
            threadKey: threadKeyFor(type, targetId, pt || 'default'),
            type,
            targetId,
            title,
            subtitle,
            counterpartName,
            photoUrl,
            lastMessage: safeInboxSnippet(m.message),
            lastMessageAt: m.created_at,
            unreadCount: 0,
            status,
            canReply,
            contextHref,
            participantToken: pt,
          },
        };
        threadMap.set(bucketId, existing);
      }

      if (!m.read && m.receiver_email?.toLowerCase().trim() === viewer) {
        existing.summary.unreadCount += 1;
      }
      (existing.messages as RawChatMessageRow[]).push(m);
    }

    // 2. Group Adoption / Shelter messages
    for (const m of adoptRows) {
      const targetId = String(m.pet_id);
      const counterpart = getCounterpartEmail(m.sender_email, m.receiver_email, viewer);
      const bucketId = `adoption:${targetId}:${counterpart || 'thread'}`;

      let existing = threadMap.get(bucketId);
      if (!existing) {
        const pt = sealParticipantToken(viewer, counterpart);
        const adoptPet = adoptById.get(targetId);
        const shelterObj = firstRel(adoptPet?.shelters);
        const shelterEmail = (shelterObj?.email || '').toLowerCase().trim();
        const isViewerShelter = Boolean(shelterEmail && shelterEmail === viewer);
        const counterpartName = isViewerShelter
          ? 'Adopter'
          : shelterObj?.org_name || 'Rescue Partner';
        const petName = adoptPet?.name || 'Adoptable Pet';
        const status = adoptPet?.status || 'available';
        const photoUrl = Array.isArray(adoptPet?.photo_urls) && adoptPet.photo_urls[0] ? adoptPet.photo_urls[0] : '';

        existing = {
          counterpartEmail: counterpart,
          messages: [],
          summary: {
            threadKey: threadKeyFor('adoption', targetId, pt || 'default'),
            type: 'adoption',
            targetId,
            title: `${petName} • ${counterpartName}`,
            subtitle: `Adoption Inquiry • ${adoptPet?.species || 'Pet'}`,
            counterpartName,
            photoUrl,
            lastMessage: safeInboxSnippet(m.message),
            lastMessageAt: m.created_at,
            unreadCount: 0,
            status,
            canReply: status !== 'adopted',
            contextHref: isViewerShelter
              ? `/adoption/shelter/dashboard`
              : `/adoption?pet=${encodeURIComponent(targetId)}`,
            participantToken: pt,
          },
        };
        threadMap.set(bucketId, existing);
      }

      if (!m.read && m.receiver_email?.toLowerCase().trim() === viewer) {
        existing.summary.unreadCount += 1;
      }
      (existing.messages as RawAdoptMessageRow[]).push(m);
    }

    // Threads the viewer hid ("delete" = hide from MY inbox only; the other person keeps their copy).
    // A thread comes back automatically if a newer message arrives after it was hidden.
    // If the table has not been created yet, this quietly does nothing.
    try {
      const { data: hiddenRows, error: hiddenErr } = await supabaseAdmin
        .from('inbox_hidden_threads')
        .select('thread_type, target_id, counterpart_email, hidden_at')
        .eq('viewer_email', viewer);
      if (!hiddenErr && hiddenRows && hiddenRows.length > 0) {
        const hiddenAtByKey = new Map<string, number>();
        for (const h of hiddenRows as Array<{ thread_type: string; target_id: string; counterpart_email: string; hidden_at: string }>) {
          hiddenAtByKey.set(
            `${h.thread_type}|${h.target_id}|${(h.counterpart_email || '').toLowerCase()}`,
            new Date(h.hidden_at).getTime()
          );
        }
        for (const [key, t] of Array.from(threadMap.entries())) {
          const hiddenAt = hiddenAtByKey.get(
            `${t.summary.type}|${t.summary.targetId}|${(t.counterpartEmail || '').toLowerCase()}`
          );
          if (hiddenAt && new Date(t.summary.lastMessageAt).getTime() <= hiddenAt) {
            threadMap.delete(key);
          }
        }
      }
    } catch {
      // ignore: hiding is optional
    }

    const threadsList = Array.from(threadMap.values()).sort(
      (a, b) => new Date(b.summary.lastMessageAt).getTime() - new Date(a.summary.lastMessageAt).getTime()
    );

    const sitterUnread = threadsList
      .filter((t) => t.summary.type === 'sitter')
      .reduce((acc, t) => acc + t.summary.unreadCount, 0);
    const adoptionUnread = threadsList
      .filter((t) => t.summary.type === 'adoption')
      .reduce((acc, t) => acc + t.summary.unreadCount, 0);
    const lostUnread = threadsList
      .filter((t) => t.summary.type === 'lost')
      .reduce((acc, t) => acc + t.summary.unreadCount, 0);
    const chatUnread = sitterUnread + adoptionUnread + lostUnread;

    const nonChatNotifications = ((notifCountRes.data || []) as Array<{ id: string; type?: string }>).filter(
      (n) => n.type !== 'new_message'
    );
    const alertUnread = nonChatNotifications.length;
    const totalUnread = chatUnread + alertUnread;

    const counts = {
      totalUnread,
      chatUnread,
      sitterUnread,
      adoptionUnread,
      lostUnread,
      alertUnread,
      totalThreads: threadsList.length,
    };

    if (summaryOnly) {
      return NextResponse.json({ counts }, { headers: NO_CACHE });
    }

    // 3. Resolve selected thread (existing messages or deep-link starter for verified participant)
    let activeThread: InboxThreadSummary | null = null;
    let activeMessages: InboxMessageItem[] = [];

    if (selectedTypeRaw && selectedId) {
      const resolvedCounterpart = openParticipantToken(viewer, selectedPt) || legacyParticipant;
      const found = threadsList.find((t) => {
        if (t.summary.type !== selectedTypeRaw || t.summary.targetId !== selectedId) return false;
        if (resolvedCounterpart && t.counterpartEmail) {
          return t.counterpartEmail === resolvedCounterpart;
        }
        return true;
      });

      if (found) {
        activeThread = found.summary;
        const chronological = [...found.messages].sort(
          (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );
        activeMessages = chronological.map((msg) => {
          const isMine = (msg.sender_email || '').toLowerCase().trim() === viewer;
          return {
            id: String(msg.id),
            isMine,
            senderLabel: isMine ? 'You' : found.summary.counterpartName,
            message: msg.message,
            read: Boolean(msg.read),
            createdAt: msg.created_at,
          };
        });

        // Mark unread incoming messages in this thread as read
        if (found.summary.unreadCount > 0) {
          if (found.summary.type === 'adoption') {
            await supabaseAdmin
              .from('adoption_messages')
              .update({ read: true })
              .eq('pet_id', found.summary.targetId)
              .eq('receiver_email', viewer)
              .eq('read', false);
          } else {
            await supabaseAdmin
              .from('messages')
              .update({ read: true })
              .eq('booking_id', found.summary.targetId)
              .eq('receiver_email', viewer)
              .eq('read', false);
          }
          found.summary.unreadCount = 0;
        }
      } else if (selectedTypeRaw === 'sitter' || selectedTypeRaw === 'adoption' || selectedTypeRaw === 'lost') {
        // Bootstrap empty thread only when caller is verified participant on that booking/pet
        let authorizedTargetEmail: string | null = null;
        let starterTitle = '';
        let starterSubtitle = '';
        let starterCounterpart = 'User';
        let starterPhoto = '';
        let starterStatus = 'active';
        let canReply = true;
        let contextHref = '/';

        if (selectedTypeRaw === 'sitter') {
          const sr = sittingById.get(selectedId);
          if (sr) {
            const ownerEmail = (sr.owner_email || '').toLowerCase().trim();
            const sitterObj = firstRel(sr.sitters);
            const sitterEmail = (sitterObj?.email || '').toLowerCase().trim();
            if (viewer === ownerEmail) {
              authorizedTargetEmail = sitterEmail;
              starterCounterpart = formatSitterName(sitterObj?.name);
              starterTitle = `${starterCounterpart} • ${sr.pet_name || 'Booking'}`;
              starterSubtitle = sr.dates || 'Pet Sitting';
              starterStatus = sr.status || 'pending';
              canReply = starterStatus !== 'cancelled' && starterStatus !== 'completed';
              contextHref = `/petsitting?tab=owner&booking=${encodeURIComponent(selectedId)}`;
            } else if (sitterEmail && viewer === sitterEmail) {
              authorizedTargetEmail = ownerEmail;
              starterCounterpart = safeInboxDisplayName(sr.owner_name, 'Pet Owner');
              starterTitle = `${starterCounterpart} • ${sr.pet_name || 'Booking'}`;
              starterSubtitle = sr.dates || 'Pet Sitting';
              starterStatus = sr.status || 'pending';
              canReply = starterStatus !== 'cancelled' && starterStatus !== 'completed';
              contextHref = `/petsitting?section=requests&booking=${encodeURIComponent(selectedId)}`;
            }
          }
        } else if (selectedTypeRaw === 'adoption') {
          const ap = adoptById.get(selectedId);
          const sObj = firstRel(ap?.shelters);
          const shelterEmail = (sObj?.email || '').toLowerCase().trim();
          if (ap && shelterEmail) {
            if (viewer !== shelterEmail) {
              authorizedTargetEmail = shelterEmail;
              starterCounterpart = sObj?.org_name || 'Rescue Partner';
              starterTitle = `${ap.name || 'Adoptable Pet'} • ${starterCounterpart}`;
              starterSubtitle = `Adoption Inquiry • ${ap.species || 'Pet'}`;
              starterStatus = ap.status || 'available';
              canReply = starterStatus !== 'adopted';
              starterPhoto = Array.isArray(ap.photo_urls) && ap.photo_urls[0] ? ap.photo_urls[0] : '';
              contextHref = `/adoption?pet=${encodeURIComponent(selectedId)}`;
            } else if (resolvedCounterpart && resolvedCounterpart !== viewer) {
              authorizedTargetEmail = resolvedCounterpart;
              starterCounterpart = 'Adopter';
              starterTitle = `${ap.name || 'Adoptable Pet'} • Adopter`;
              starterSubtitle = `Adoption Inquiry • ${ap.species || 'Pet'}`;
              starterStatus = ap.status || 'available';
              canReply = starterStatus !== 'adopted';
              starterPhoto = Array.isArray(ap.photo_urls) && ap.photo_urls[0] ? ap.photo_urls[0] : '';
              contextHref = `/adoption/shelter/dashboard`;
            }
          }
        } else if (selectedTypeRaw === 'lost') {
          const lp = lostById.get(selectedId);
          const ownerEmail = (lp?.contact_email || '').toLowerCase().trim();
          if (lp && ownerEmail && (viewer !== ownerEmail || (resolvedCounterpart && resolvedCounterpart !== viewer))) {
            authorizedTargetEmail = viewer === ownerEmail ? resolvedCounterpart : ownerEmail;
            starterCounterpart = viewer === ownerEmail ? 'Neighbor' : lp.pet_type === 'found' ? 'Finder' : 'Pet Owner';
            starterTitle = `${lp.pet_name || 'Lost Pet'} • ${starterCounterpart}`;
            starterSubtitle = `${lp.pet_type === 'found' ? 'Found' : 'Lost'} ${lp.species || 'pet'} • ${formatPublicCity(lp.city) || lp.city || 'Nearby Area'}`;
            starterStatus = lp.status || 'active';
            canReply = starterStatus !== 'resolved';
            starterPhoto = lp.photo_url || '';
            contextHref = `/lost-pets/${encodeURIComponent(selectedId)}`;
          }
        }

        if (!authorizedTargetEmail) {
          return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_CACHE });
        }

        const pt = sealParticipantToken(viewer, authorizedTargetEmail);
        activeThread = {
          threadKey: threadKeyFor(selectedTypeRaw as InboxThreadType, selectedId, pt || 'default'),
          type: selectedTypeRaw as InboxThreadType,
          targetId: selectedId,
          title: starterTitle,
          subtitle: starterSubtitle,
          counterpartName: starterCounterpart,
          photoUrl: starterPhoto,
          lastMessage: 'No messages yet',
          lastMessageAt: new Date().toISOString(),
          unreadCount: 0,
          status: starterStatus,
          canReply,
          contextHref,
          participantToken: pt,
        };
      }
    }

    return NextResponse.json(
      {
        threads: threadsList.map((t) => t.summary),
        activeThread,
        messages: activeMessages,
        counts: {
          ...counts,
          sitterUnread: threadsList.filter((t) => t.summary.type === 'sitter').reduce((a, t) => a + t.summary.unreadCount, 0),
          adoptionUnread: threadsList.filter((t) => t.summary.type === 'adoption').reduce((a, t) => a + t.summary.unreadCount, 0),
          lostUnread: threadsList.filter((t) => t.summary.type === 'lost').reduce((a, t) => a + t.summary.unreadCount, 0),
        },
      },
      { headers: NO_CACHE }
    );
  } catch (err: unknown) {
    console.error('[Messages Inbox GET] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      { status: 500, headers: NO_CACHE }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!verifiedEmail) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401, headers: NO_CACHE });
    }

    const viewer = verifiedEmail.toLowerCase().trim();
    const body = await request.json();
    const type = String(body?.type || '').toLowerCase().trim() as InboxThreadType;
    const targetId = String(body?.targetId || '').trim();
    const cleanMessage = String(body?.message || '').trim();
    const participantToken = typeof body?.participantToken === 'string' ? body.participantToken : '';

    if (!type || !['sitter', 'adoption', 'lost'].includes(type) || !targetId || !cleanMessage) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400, headers: NO_CACHE });
    }

    let receiverEmail = openParticipantToken(viewer, participantToken) || '';
    let senderDisplay = 'Neighbor';
    let titleContext = 'your pet';
    let shelterId: string | null = null;

    if (type === 'sitter') {
      const { data: booking } = await supabaseAdmin
        .from('sitting_requests')
        .select('owner_email, owner_name, sitter_id, pet_name, status, sitters(name, email)')
        .eq('id', targetId)
        .maybeSingle();

      if (booking) {
        const ownerEmail = (booking.owner_email || '').toLowerCase().trim();
        const sitterObj = firstRel(booking.sitters as { name?: string; email?: string } | Array<{ name?: string; email?: string }>);
        const sitterEmail = (sitterObj?.email || '').toLowerCase().trim();
        if (viewer !== ownerEmail && viewer !== sitterEmail) {
          return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_CACHE });
        }
        if (booking.status === 'cancelled' || booking.status === 'completed') {
          return NextResponse.json({ error: `Cannot send messages for a ${booking.status} booking` }, { status: 400, headers: NO_CACHE });
        }
        receiverEmail = viewer === ownerEmail ? sitterEmail : ownerEmail;
        senderDisplay = viewer === ownerEmail ? safeInboxDisplayName(booking.owner_name, 'Pet Owner') : formatSitterName(sitterObj?.name);
        titleContext = `${booking.pet_name || 'pet'}'s booking`;
      } else {
        // Fallback check prior participants in vet/daycare inquiry
        const { data: prior } = await supabaseAdmin
          .from('messages')
          .select('sender_email, receiver_email')
          .eq('booking_id', targetId)
          .or(`sender_email.eq.${viewer},receiver_email.eq.${viewer}`)
          .limit(1)
          .maybeSingle();
        if (!prior) {
          return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_CACHE });
        }
        receiverEmail = receiverEmail || getCounterpartEmail(prior.sender_email, prior.receiver_email, viewer);
        senderDisplay = 'Pet Owner';
        titleContext = 'your inquiry';
      }

      if (!receiverEmail || receiverEmail === viewer) {
        return NextResponse.json({ error: 'Unable to determine recipient' }, { status: 400, headers: NO_CACHE });
      }

      const { data: inserted, error: insErr } = await supabaseAdmin
        .from('messages')
        .insert({
          booking_id: targetId,
          sender_email: viewer,
          receiver_email: receiverEmail,
          message: cleanMessage,
          read: false,
        })
        .select('*')
        .single();

      if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500, headers: NO_CACHE });

      const notifLink = `/messages?type=sitter&id=${encodeURIComponent(targetId)}`;
      await supabaseAdmin.from('notifications').insert({
        recipient_email: receiverEmail,
        type: 'new_message',
        title: `New message from ${senderDisplay}`,
        message: `New message about ${titleContext}`,
        link: notifLink,
        read: false,
      });
      await sendPushNotification(receiverEmail, `New message from ${senderDisplay}`, `New message about ${titleContext}`, notifLink).catch(() => {});

      return NextResponse.json({
        message: {
          id: inserted.id,
          isMine: true,
          senderLabel: 'You',
          message: inserted.message,
          read: false,
          createdAt: inserted.created_at,
        },
      }, { headers: NO_CACHE });
    }

    if (type === 'adoption') {
      const { data: pet } = await supabaseAdmin
        .from('adoption_pets')
        .select('id, name, status, shelter_id, shelters(email, org_name)')
        .eq('id', targetId)
        .maybeSingle();

      if (!pet) return NextResponse.json({ error: 'Listing not found' }, { status: 404, headers: NO_CACHE });
      if (pet.status === 'adopted') {
        return NextResponse.json({ error: 'This pet has been adopted. Messaging is closed.' }, { status: 400, headers: NO_CACHE });
      }
      const sObj = firstRel(pet.shelters as { email?: string; org_name?: string } | Array<{ email?: string; org_name?: string }>);
      const shelterEmail = (sObj?.email || '').toLowerCase().trim();
      shelterId = pet.shelter_id || null;

      if (viewer !== shelterEmail) {
        receiverEmail = shelterEmail;
        senderDisplay = 'Adopter';
      } else {
        // Shelter replying to verified adopter participant
        if (!receiverEmail || receiverEmail === viewer) {
          return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_CACHE });
        }
        senderDisplay = sObj?.org_name || 'Rescue Partner';
      }

      // Ensure shelter only replies to an adopter who has an inquiry thread
      if (viewer === shelterEmail) {
        const { count } = await supabaseAdmin
          .from('adoption_messages')
          .select('id', { count: 'exact', head: true })
          .eq('pet_id', targetId)
          .or(`sender_email.eq.${receiverEmail},receiver_email.eq.${receiverEmail}`);
        if (!count || count === 0) {
          return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_CACHE });
        }
      }

      const { data: inserted, error: insErr } = await supabaseAdmin
        .from('adoption_messages')
        .insert({
          pet_id: targetId,
          shelter_id: shelterId,
          sender_email: viewer,
          receiver_email: receiverEmail,
          message: cleanMessage,
          read: false,
        })
        .select('*')
        .single();

      if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500, headers: NO_CACHE });

      const pt = sealParticipantToken(receiverEmail, viewer);
      const notifLink = `/messages?type=adoption&id=${encodeURIComponent(targetId)}&pt=${encodeURIComponent(pt)}`;
      const notifTitle = `New message regarding ${pet.name || 'Pet'}`;
      await supabaseAdmin.from('notifications').insert({
        recipient_email: receiverEmail,
        type: 'new_message',
        title: notifTitle,
        message: `${senderDisplay}: "${cleanMessage.slice(0, 80)}"`,
        link: notifLink,
        read: false,
      });
      await sendPushNotification(receiverEmail, notifTitle, `${senderDisplay}: "${cleanMessage.slice(0, 80)}"`, notifLink).catch(() => {});

      return NextResponse.json({
        message: {
          id: inserted.id,
          isMine: true,
          senderLabel: 'You',
          message: inserted.message,
          read: false,
          createdAt: inserted.created_at,
        },
      }, { headers: NO_CACHE });
    }

    // type === 'lost'
    const { data: lp } = await supabaseAdmin
      .from('lost_pets')
      .select('id, pet_name, species, type, contact_email, status')
      .eq('id', targetId)
      .maybeSingle();

    if (!lp) return NextResponse.json({ error: 'Report not found' }, { status: 404, headers: NO_CACHE });
    if (lp.status === 'resolved') {
      return NextResponse.json({ error: 'This lost pet post has been marked as resolved. Messaging is closed.' }, { status: 400, headers: NO_CACHE });
    }

    const ownerEmail = (lp.contact_email || '').toLowerCase().trim();
    if (viewer !== ownerEmail) {
      receiverEmail = ownerEmail;
      senderDisplay = 'Neighbor';
    } else {
      if (!receiverEmail || receiverEmail === viewer) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_CACHE });
      }
      const { count } = await supabaseAdmin
        .from('messages')
        .select('id', { count: 'exact', head: true })
        .eq('booking_id', targetId)
        .or(`sender_email.eq.${receiverEmail},receiver_email.eq.${receiverEmail}`);
      if (!count || count === 0) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_CACHE });
      }
      senderDisplay = lp.type === 'found' ? 'Finder' : 'Pet Owner';
    }

    if (!receiverEmail || receiverEmail === viewer) {
      return NextResponse.json({ error: 'Unable to determine recipient' }, { status: 400, headers: NO_CACHE });
    }

    const { data: inserted, error: insErr } = await supabaseAdmin
      .from('messages')
      .insert({
        booking_id: targetId,
        sender_email: viewer,
        receiver_email: receiverEmail,
        message: cleanMessage,
        read: false,
      })
      .select('*')
      .single();

    if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500, headers: NO_CACHE });

    const pt = sealParticipantToken(receiverEmail, viewer);
    const notifLink = `/messages?type=lost&id=${encodeURIComponent(targetId)}&pt=${encodeURIComponent(pt)}`;
    const petLabel = lp.pet_name ? `${lp.pet_name} (${lp.species || 'pet'})` : lp.species || 'Lost Pet';
    await supabaseAdmin.from('notifications').insert({
      recipient_email: receiverEmail,
      type: 'new_message',
      title: `New message about ${petLabel} 🐾`,
      message: cleanMessage.slice(0, 90),
      link: notifLink,
      booking_id: targetId,
      read: false,
    });
    await sendPushNotification(receiverEmail, `New message about ${petLabel} 🐾`, cleanMessage.slice(0, 90), notifLink).catch(() => {});

    return NextResponse.json({
      message: {
        id: inserted.id,
        isMine: true,
        senderLabel: 'You',
        message: inserted.message,
        read: false,
        createdAt: inserted.created_at,
      },
    }, { headers: NO_CACHE });
  } catch (err: unknown) {
    console.error('[Messages Inbox POST] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      { status: 500, headers: NO_CACHE }
    );
  }
}

// DELETE = hide one conversation from the signed-in user's own inbox. Nothing is deleted for the other person.
export async function DELETE(request: NextRequest) {
  try {
    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!verifiedEmail) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401, headers: NO_CACHE });
    }
    const viewer = verifiedEmail.toLowerCase().trim();
    const body = await request.json().catch(() => ({}));
    const type = String(body?.type || '').toLowerCase().trim();
    const targetId = String(body?.targetId || '').trim();
    const participantToken = typeof body?.participantToken === 'string' ? body.participantToken : '';
    if (!['sitter', 'adoption', 'lost'].includes(type) || !targetId) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400, headers: NO_CACHE });
    }
    const counterpart = (openParticipantToken(viewer, participantToken) || '').toLowerCase().trim();
    if (!counterpart) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_CACHE });
    }
    const { error } = await supabaseAdmin
      .from('inbox_hidden_threads')
      .upsert(
        {
          viewer_email: viewer,
          thread_type: type,
          target_id: targetId,
          counterpart_email: counterpart,
          hidden_at: new Date().toISOString(),
        },
        { onConflict: 'viewer_email,thread_type,target_id,counterpart_email' }
      );
    if (error) {
      console.error('[Inbox hide] upsert failed:', error.code, error.message);
      return NextResponse.json(
        { error: `Could not remove this conversation (${error.code || 'db'}: ${(error.message || '').slice(0, 120)})` },
        { status: 500, headers: NO_CACHE }
      );
    }
    return NextResponse.json({ success: true }, { headers: NO_CACHE });
  } catch {
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500, headers: NO_CACHE });
  }
}
