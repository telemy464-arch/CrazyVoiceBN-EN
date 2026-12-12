import React from 'react';
import { AlertCircle, AudioLines, Captions, Mic, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { PWAInstallButton } from './PWAInstallButton';

export const GoogleLoginGate: React.FC = () => {
  const { signInWithGoogle, isSigningIn, authError, clearAuthError } = useAuth();

  return (
    <div className="min-h-dvh bg-[#0B0D11] text-[#F3F5F8] flex flex-col">
      <header className="h-14 border-b border-[#222836] bg-[#0B0D11]/90">
        <div className="max-w-5xl h-full mx-auto px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/icon.svg"
              alt=""
              className="w-7 h-7 rounded-lg shrink-0"
            />
            <span className="text-base sm:text-lg font-bold tracking-tight text-[#F3F5F8] truncate">
              Voiceover Studio
            </span>
          </div>
          <PWAInstallButton />
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-md rounded-2xl bg-[#13161D] border border-[#262C3A] p-6 sm:p-7 shadow-2xl space-y-6">
          <div className="space-y-2.5 text-center">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center mx-auto">
              <Mic className="w-6 h-6 text-amber-400" />
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#F3F5F8]">
              Sign in to Voiceover Studio
            </h1>
            <p
              className="text-sm text-[#94A3B8] leading-relaxed"
              style={{ fontFamily: 'var(--font-bangla)' }}
            >
              ভয়েস জেনারেট করতে আপনার <span className="text-[#F3F5F8] font-medium">Gmail / Google</span> অ্যাকাউন্ট দিয়ে লগইন করুন।
            </p>
          </div>

          <div className="rounded-xl bg-[#0D1016] border border-[#222836] p-3.5 space-y-2.5 text-xs text-[#CBD5E1]">
            <div className="flex items-center gap-2.5">
              <AudioLines className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Bangla (Nabanita, Pradeep, Tanishaa) &amp; 30+ Gemini Voices</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Captions className="w-4 h-4 text-amber-400 shrink-0" />
              <span>All-in-One .SRT Subtitles, MP3 &amp; WAV Export + Voice Clone</span>
            </div>
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Private account session protected with Google Authentication</span>
            </div>
          </div>

          {authError && (
            <div
              role="alert"
              className="rounded-xl bg-red-950/40 border border-red-500/40 p-3.5 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <p className="text-xs text-red-200/90 leading-relaxed flex-1 min-w-0 break-words [overflow-wrap:anywhere]">
                {authError}
              </p>
              <button
                type="button"
                onClick={clearAuthError}
                aria-label="Dismiss login error"
                className="min-h-[28px] min-w-[28px] rounded-lg text-red-300 hover:bg-red-900/40 inline-flex items-center justify-center shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={isSigningIn}
            className="w-full min-h-[50px] px-5 rounded-xl bg-white hover:bg-[#F3F5F8] active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed text-[#0B0D11] font-bold text-sm sm:text-base inline-flex items-center justify-center gap-3 transition-[background-color,transform] duration-150 shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
          >
            {isSigningIn ? (
              <>
                <span
                  aria-hidden="true"
                  className="w-4 h-4 rounded-full border-2 border-[#0B0D11]/25 border-t-[#0B0D11] animate-spin"
                />
                <span>Signing in with Google…</span>
              </>
            ) : (
              <>
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>Continue with Google</span>
              </>
            )}
          </button>
        </div>
      </main>
    </div>
  );
};
