'use client';

import React from 'react';

type Props = {
  icon: React.ReactNode;
  title: string;
  text: string;
  /** Saved to localStorage so the user returns here after signing in. */
  redirectAfterLogin?: string;
  /** Inside another page/card: no full-page centering or extra padding. */
  embedded?: boolean;
  testId?: string;
  buttonTestId?: string;
  /** Optional extra content under the button (e.g. a back link). */
  children?: React.ReactNode;
};

/**
 * The one signed-out "Sign In" card used on every tab (Messages, Sitter, Pet Food, ...):
 * same size, same look, same place (centered on the page), same button. It opens the main sign-in.
 */
export default function SignInCard({ icon, title, text, redirectAfterLogin, embedded, testId, buttonTestId, children }: Props) {
  return (
    <div className={embedded ? 'flex justify-center' : 'min-h-[calc(100dvh-160px)] bg-[#FDFAF7] flex items-center justify-center px-4 pt-20 pb-28'}>
      <div
        data-testid={testId}
        className="w-full max-w-md bg-white border border-[#E8DDD4] rounded-3xl p-8 text-center shadow-sm space-y-4"
      >
        <div className="w-14 h-14 rounded-full bg-[#FAF6F4] border border-[#E8DDD4] flex items-center justify-center text-[#8B5E3C] mx-auto">
          {icon}
        </div>
        <h1 className="text-xl font-black text-[#3C2415]">{title}</h1>
        <p className="text-sm text-[#6B5646] leading-relaxed">{text}</p>
        <button
          type="button"
          data-testid={buttonTestId}
          onClick={() => {
            try {
              if (redirectAfterLogin) localStorage.setItem('lumo_redirect_after_login', redirectAfterLogin);
            } catch {}
            window.dispatchEvent(new Event('lumo-open-signin'));
          }}
          className="w-full py-3.5 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-sm rounded-full transition-colors cursor-pointer border-none"
        >
          Sign In
        </button>
        {children}
      </div>
    </div>
  );
}
