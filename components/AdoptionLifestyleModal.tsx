'use client';

import React, { useState } from 'react';
import { Sparkles, Loader2 } from 'lucide-react';
import { getSignedInUserEmail, getSessionAuthHeaders } from '@/lib/authHelper';
import { useScrollLock } from '@/lib/useScrollLock';
import AiLimitModal from '@/components/AiLimitModal';

export interface AdoptionLifestylePet {
  id: string;
  name?: string;
  species?: string;
  source?: string;
  url?: string;
  shelter_id?: string;
  shelter_email?: string;
}

export interface AdoptionLifestyleMatch {
  pet: AdoptionLifestylePet;
  score: number;
  reason: string;
}

interface AdoptionLifestyleModalProps {
  isOpen: boolean;
  onClose: () => void;
  adoptPets?: AdoptionLifestylePet[];
  onSelectPet?: (pet: AdoptionLifestylePet) => void;
}

export default function AdoptionLifestyleModal({
  isOpen,
  onClose,
  adoptPets = [],
  onSelectPet,
}: AdoptionLifestyleModalProps) {
  useScrollLock(isOpen);
  const [prompt, setPrompt] = useState('');
  const [matches, setMatches] = useState<AdoptionLifestyleMatch[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [limitModalOpen, setLimitModalOpen] = useState(false);
  const [limitMessage, setLimitMessage] = useState('');

  if (!isOpen) return null;

  const handleRunMatch = async () => {
    if (!prompt.trim()) return;
    const email = getSignedInUserEmail();
    if (!email) {
      window.dispatchEvent(new Event('lumo-open-signin'));
      return;
    }

    setErrorMsg('');
    setLoading(true);
    setMatches([]);
    try {
      const res = await fetch('/api/adoption/ai-match', {
        method: 'POST',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          prompt,
          pets: adoptPets.slice(0, 20),
          userEmail: email,
        }),
      });
      const data = await res.json();
      if (res.status === 429) {
        setLimitMessage(
          data.error ||
            "You've reached your AI Lifestyle Matcher limit. Upgrade to Membership for more checks.",
        );
        setLimitModalOpen(true);
        return;
      }
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to generate lifestyle matches.');
        return;
      }
      setMatches(Array.isArray(data.matches) ? data.matches : []);
    } catch {
      setErrorMsg('Network error running AI Lifestyle Matcher.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div
        data-testid="adoption-lifestyle-modal"
        className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      >
        <div className="bg-white rounded-3xl max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl border border-[#E8DDD4]">
          <div className="flex items-center justify-between">
            <h3 className="font-display-serif text-lg font-extrabold text-[#24160E] flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#C4622A]" /> AI Lifestyle Matcher
            </h3>
            <button
              type="button"
              data-testid="adoption-lifestyle-close"
              onClick={onClose}
              className="text-xs font-bold text-gray-500 hover:text-gray-800 cursor-pointer border-none bg-transparent px-2 py-1"
            >
              Close
            </button>
          </div>

          <p className="text-xs text-[#6B5646]">
            Describe your home, routine, and ideal companion.
          </p>

          <div className="space-y-3">
            <textarea
              rows={3}
              data-testid="adoption-lifestyle-prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. 2-bedroom apartment, toddler at home. Looking for a calm, low-energy dog."
              className="w-full bg-[#FAF6F0] border border-[#E8DDD4] rounded-xl p-3 text-xs text-gray-800 focus:outline-none focus:border-[#8B5E3C]"
            />

            {errorMsg && (
              <p className="text-xs font-semibold text-rose-600">{errorMsg}</p>
            )}

            <button
              type="button"
              data-testid="adoption-lifestyle-submit"
              onClick={handleRunMatch}
              disabled={!prompt.trim() || loading}
              className="w-full bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold py-3 rounded-xl text-xs cursor-pointer border-none flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {loading ? 'Analyzing Listings…' : 'Find Matching Pets'}
            </button>
          </div>

          {matches.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-gray-100">
              <h4 className="font-bold text-xs text-gray-800">
                Top AI Ranked Matches:
              </h4>
              <div className="space-y-3 max-h-60 overflow-y-auto">
                {matches.map((match, idx) => (
                  <div
                    key={match.pet?.id || idx}
                    className="bg-amber-50/60 border border-amber-100 p-3 rounded-2xl flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h5 className="font-bold text-gray-900">
                          {match.pet?.name || 'Pet'}{' '}
                          {match.pet?.species ? `(${match.pet.species})` : ''}
                        </h5>
                        <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full">
                          {match.score}% Match
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-600 mt-0.5">
                        {match.reason}
                      </p>
                    </div>
                    {match.pet?.source === 'lumo_bites' ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          if (onSelectPet) {
                            onSelectPet(match.pet);
                          } else if (match.pet?.id) {
                            window.location.href = `/adoption?pet=${encodeURIComponent(match.pet.id)}`;
                          }
                        }}
                        className="bg-[#8B5E3C] text-white font-bold text-[11px] py-1.5 px-3 rounded-xl shrink-0 border-none cursor-pointer"
                      >
                        Inquire
                      </button>
                    ) : (
                      <a
                        href={
                          match.pet?.url ||
                          (match.pet?.id
                            ? `/adoption?pet=${encodeURIComponent(match.pet.id)}`
                            : 'https://www.rescuegroups.org')
                        }
                        target={match.pet?.url ? '_blank' : undefined}
                        rel={match.pet?.url ? 'noreferrer' : undefined}
                        className="bg-gray-200 text-gray-800 font-bold text-[11px] py-1.5 px-3 rounded-xl shrink-0 no-underline"
                      >
                        View
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <AiLimitModal
        isOpen={limitModalOpen}
        onClose={() => setLimitModalOpen(false)}
        featureName="AI Lifestyle Matcher"
        limitMessage={limitMessage}
      />
    </>
  );
}
