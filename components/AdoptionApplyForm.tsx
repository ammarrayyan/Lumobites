'use client';

import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X, CheckCircle2, Loader2 } from 'lucide-react';
import { getSessionAuthHeaders } from '@/lib/authHelper';

interface Props {
  petId: string;
  petName: string;
  shelterName?: string;
  onClose: () => void;
}

const fieldCls =
  'w-full rounded-xl border border-[#E8DDD4] bg-white px-3 py-2.5 text-sm text-[#24160E] outline-none focus:border-[#8B5E3C]';
const labelCls = 'block text-[11px] font-bold uppercase tracking-wide text-[#8B7355] mb-1';

// Short adoption application sent to the shelter (shows up in the shelter's Applications tab).
export default function AdoptionApplyForm({ petId, petName, shelterName, onClose }: Props) {
  const [form, setForm] = useState({ name: '', phone: '', home: '', yard: '', other_pets: '', experience: '', why: '' });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async () => {
    setError('');
    if (!form.name.trim()) return setError('Please add your name.');
    if (!form.why.trim()) return setError('Please tell the shelter a little about why you want to adopt.');
    setSending(true);
    try {
      const res = await fetch('/api/adoption/applications', {
        method: 'POST',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({ pet_id: petId, ...form }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not send your application. Please try again.');
      } else {
        setDone(true);
      }
    } catch {
      setError('Could not send your application. Please check your connection and try again.');
    } finally {
      setSending(false);
    }
  };

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      data-testid="adoption-apply-form"
      className="fixed inset-0 z-[2147483001] flex items-end sm:items-center justify-center bg-black/50"
      onClick={onClose}
    >
      <div
        className="relative w-full sm:max-w-md max-h-[92vh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="absolute top-3 right-3 w-11 h-11 rounded-full bg-white border border-[#E8DDD4] shadow-md flex items-center justify-center cursor-pointer"
        >
          <X className="w-5 h-5 text-[#24160E]" />
        </button>

        {done ? (
          <div className="p-8 text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
            <h3 className="text-xl font-extrabold text-[#24160E]">Application sent</h3>
            <p className="text-sm text-[#6B5646]">
              {shelterName || 'The shelter'} will review your application for {petName} and contact you in Messages.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 bg-[#8B5E3C] text-white font-bold text-sm py-3 px-8 rounded-xl border-none cursor-pointer"
            >
              Done
            </button>
          </div>
        ) : (
          <>
            <div className="p-5 pb-2 pr-16">
              <h3 className="text-xl font-extrabold text-[#24160E]">Apply to adopt {petName}</h3>
              <p className="text-xs text-[#6B5646] mt-1">
                This goes to {shelterName || 'the shelter'}. They decide who to approve.
              </p>
            </div>
            <div className="p-5 pt-3 space-y-3">
              <div>
                <label className={labelCls}>Your name *</label>
                <input className={fieldCls} value={form.name} onChange={set('name')} autoComplete="name" />
              </div>
              <div>
                <label className={labelCls}>Phone (optional)</label>
                <input className={fieldCls} value={form.phone} onChange={set('phone')} inputMode="tel" autoComplete="tel" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Home</label>
                  <select className={fieldCls} value={form.home} onChange={set('home')}>
                    <option value="">Select</option>
                    <option>House (own)</option>
                    <option>House (rent)</option>
                    <option>Apartment (own)</option>
                    <option>Apartment (rent)</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Yard</label>
                  <select className={fieldCls} value={form.yard} onChange={set('yard')}>
                    <option value="">Select</option>
                    <option>Fenced yard</option>
                    <option>Yard, not fenced</option>
                    <option>No yard</option>
                  </select>
                </div>
              </div>
              <div>
                <label className={labelCls}>Other pets at home</label>
                <input className={fieldCls} value={form.other_pets} onChange={set('other_pets')} placeholder="e.g. one cat, no dogs" />
              </div>
              <div>
                <label className={labelCls}>Experience with pets</label>
                <textarea className={fieldCls} rows={2} value={form.experience} onChange={set('experience')} />
              </div>
              <div>
                <label className={labelCls}>Why do you want to adopt {petName}? *</label>
                <textarea className={fieldCls} rows={3} value={form.why} onChange={set('why')} />
              </div>
              {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
            </div>
            <div
              className="sticky bottom-0 bg-white border-t border-[#E8DDD4] px-5 pt-3"
              style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)' }}
            >
              <button
                type="button"
                data-testid="adoption-apply-submit"
                disabled={sending}
                onClick={submit}
                className="w-full inline-flex items-center justify-center gap-2 bg-[#8B5E3C] hover:bg-[#734A2E] disabled:opacity-60 text-white font-bold text-sm py-3.5 px-4 rounded-xl border-none cursor-pointer"
              >
                {sending && <Loader2 className="w-4 h-4 animate-spin" />}
                {sending ? 'Sending…' : 'Send application'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
