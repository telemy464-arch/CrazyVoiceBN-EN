import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Download, ExternalLink, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

const FALLBACK_SHARED_APP_URL =
  'https://ais-pre-oznmgjndnpklrgmhze3hvw-677793396984.asia-east1.run.app';

function getAppUrlForApk(): string {
  if (typeof window === 'undefined') return FALLBACK_SHARED_APP_URL;
  const host = window.location.hostname;
  if (!host.startsWith('ais-dev-') && window.location.protocol === 'https:') {
    return window.location.origin;
  }
  return FALLBACK_SHARED_APP_URL;
}

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (isInstalled) {
    return null;
  }

  const appUrl = getAppUrlForApk();
  const pwabuilderDirectUrl = `https://www.pwabuilder.com/reportcard?site=${encodeURIComponent(appUrl)}`;

  const handlePrimaryClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setIsModalOpen(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2400);
    } catch {
      // Fallback: ignore if clipboard blocked
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handlePrimaryClick}
        className="min-h-[38px] px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs sm:text-sm font-medium text-amber-300 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
      >
        <Smartphone className="w-3.5 h-3.5 shrink-0" />
        <span>{isInstallable ? 'Install App' : 'APK / Install'}</span>
      </button>

      {isModalOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="apk-modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          >
            <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-[#13161D] border border-[#262C3A] p-5 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                    <Smartphone className="w-4 h-4 text-amber-400" />
                  </div>
                  <div>
                    <h2
                      id="apk-modal-title"
                      className="text-base font-bold text-[#F3F5F8] leading-tight"
                    >
                      Download Android APK / Install
                    </h2>
                    <p className="text-xs text-[#94A3B8] mt-0.5">
                      PWA &amp; Android TWA Manifest Ready
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  aria-label="Close modal"
                  className="min-h-[34px] min-w-[34px] rounded-lg text-[#94A3B8] hover:text-[#F3F5F8] hover:bg-[#1E2432] inline-flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {isInstallable && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await install();
                    if (ok) setIsModalOpen(false);
                  }}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#0B0D11] text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Install Directly on This Device</span>
                </button>
              )}

              <div className="rounded-xl bg-[#0D1016] border border-[#222836] p-3.5 text-xs text-[#CBD5E1] space-y-2.5 leading-relaxed">
                <p className="font-semibold text-[#F3F5F8]">
                  Build &amp; Download Signed .APK (1-Click Scan)
                </p>
                <p>
                  Click the button below to open PWABuilder with your live Shared App URL
                  pre-loaded, then click{' '}
                  <span className="text-amber-300 font-medium">
                    Package for Stores → Android → Download
                  </span>{' '}
                  to get your <span className="font-mono text-amber-300">.apk</span> file:
                </p>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={appUrl}
                    aria-label="Shared App URL for APK generation"
                    className="flex-1 min-w-0 min-h-[38px] px-2.5 rounded-lg bg-[#13161D] border border-[#262C3A] font-mono text-[11px] text-[#E2E8F0] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="min-h-[38px] px-3 rounded-lg bg-[#1A1E28] hover:bg-[#232938] border border-[#2B3345] text-xs font-medium text-[#F3F5F8] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-amber-400" />
                        <span>Copy URL</span>
                      </>
                    )}
                  </button>
                </div>

                <a
                  href={pwabuilderDirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#0B0D11] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <span>Generate &amp; Download .APK on PWABuilder</span>
                  <ExternalLink className="w-4 h-4 shrink-0" />
                </a>

                <p className="text-[11px] text-[#94A3B8]">
                  Tip: Publish / Share the latest version in AI Studio first so the shared URL
                  serves the updated manifest and icons.
                </p>
              </div>

              {isIOS ? (
                <div className="rounded-xl bg-[#0D1016] border border-[#222836] p-3.5 text-xs text-[#CBD5E1] space-y-1.5 leading-relaxed">
                  <p className="font-semibold text-[#F3F5F8]">
                    iPhone / iPad Install (Auto-Updates Over Wi-Fi/Data)
                  </p>
                  <p>1. Open the Shared App URL in Safari.</p>
                  <p>2. Tap Share and choose &ldquo;Add to Home Screen&rdquo;.</p>
                  <p className="text-[11px] text-[#94A3B8]">
                    All new features update automatically as soon as your device is online.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl bg-[#0D1016] border border-[#222836] p-3.5 text-xs text-[#CBD5E1] space-y-2 leading-relaxed">
                  <p className="font-semibold text-[#F3F5F8]">
                    Instant Install on Android, Mac &amp; Desktop (Auto-Updates)
                  </p>
                  <p>
                    <span className="text-[#F3F5F8] font-medium">Android Chrome:</span> Tap{' '}
                    <span className="text-amber-300 font-medium">⋮ → Install app</span>.
                  </p>
                  <p>
                    <span className="text-[#F3F5F8] font-medium">Mac (Safari / Chrome):</span> In
                    Safari choose{' '}
                    <span className="text-amber-300 font-medium">File → Add to Dock</span>, or
                    click the install icon in Chrome/Edge address bar.
                  </p>
                  <p className="text-[11px] text-[#94A3B8]">
                    Once installed (even via APK), every new update downloads and applies
                    automatically whenever your device connects to the internet.
                  </p>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
