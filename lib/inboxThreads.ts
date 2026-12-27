import crypto from 'crypto';
import { formatSitterName } from '@/lib/email-template';

export type InboxThreadType = 'sitter' | 'adoption' | 'lost';

export interface InboxThreadSummary {
  threadKey: string;
  type: InboxThreadType;
  targetId: string;
  title: string;
  subtitle: string;
  counterpartName: string;
  photoUrl: string;
  lastMessage: string;
  lastMessageAt: string;
  unreadCount: number;
  status: string;
  canReply: boolean;
  contextHref: string;
  participantToken: string;
}

export interface InboxMessageItem {
  id: string;
  isMine: boolean;
  senderLabel: string;
  message: string;
  read: boolean;
  createdAt: string;
}

function getInboxCipherKey(): Buffer {
  const secret =
    process.env.ACCOUNT_SESSION_SECRET ||
    (process.env.NODE_ENV === 'production'
      ? ''
      : 'lumo_account_session_secret_dev_only_2026');
  if (!secret) {
    throw new Error('CRITICAL SECURITY ERROR: ACCOUNT_SESSION_SECRET is missing in production.');
  }
  return crypto.createHash('sha256').update(`inbox-thread:${secret}`).digest();
}

/**
 * Encrypts a counterpart email into a viewer-bound opaque token (zero readable email/phone).
 */
export function sealParticipantToken(viewerEmail: string, counterpartEmail: string): string {
  const cleanViewer = viewerEmail.toLowerCase().trim();
  const cleanCounterpart = counterpartEmail.toLowerCase().trim();
  if (!cleanViewer || !cleanCounterpart) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getInboxCipherKey(), iv);
  const payload = JSON.stringify({ v: cleanViewer, p: cleanCounterpart });
  const encrypted = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64url');
}

/**
 * Unseals a participant token ONLY if it was minted for this verified viewer.
 */
export function openParticipantToken(viewerEmail: string, token: string | null | undefined): string | null {
  if (!token || typeof token !== 'string') return null;
  try {
    const buf = Buffer.from(token, 'base64url');
    if (buf.length <= 28) return null;
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const encrypted = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', getInboxCipherKey(), iv);
    decipher.setAuthTag(tag);
    const jsonStr = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(jsonStr) as { v?: string; p?: string };
    const cleanViewer = viewerEmail.toLowerCase().trim();
    if (!parsed.v || parsed.v !== cleanViewer || !parsed.p) return null;
    return parsed.p.toLowerCase().trim();
  } catch {
    return null;
  }
}

/**
 * Strips phone numbers and emails from display labels so no PII appears in inbox JSON.
 */
export function safeInboxDisplayName(raw: string | null | undefined, fallback: string): string {
  const val = (raw || '').trim();
  if (!val || val.includes('@') || /\d{3}[-.\s)]*\d{3}[-.\s]*\d{4}/.test(val)) {
    return fallback;
  }
  return formatSitterName(val);
}

export function safeInboxSnippet(raw: string | null | undefined): string {
  return String(raw || '')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[hidden email]')
    .trim();
}
