import React from 'react';
import { RefreshCw } from 'lucide-react';
import { useAutoUpdate } from '../contexts/AutoUpdateContext';

export const AppUpdateToast: React.FC = () => {
  const { updateAvailable, isApplyingUpdate, isStudioBusy, applyUpdateNow } = useAutoUpdate();

  if (!updateAvailable) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 left-4 sm:left-auto sm:max-w-sm z-50 rounded-xl bg-[#13161D] border border-amber-500/60 p-3.5 shadow-2xl flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <RefreshCw
          className={`w-4 h-4 text-amber-400 shrink-0 ${
            isApplyingUpdate || !isStudioBusy ? 'animate-spin' : ''
          }`}
        />
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#F3F5F8]">
            {isApplyingUpdate
              ? 'Updating Voiceover Studio…'
              : isStudioBusy
                ? 'New Update Ready'
                : 'New Update Detected'}
          </p>
          <p className="text-[11px] text-[#94A3B8] leading-snug">
            {isStudioBusy
              ? 'Will update automatically once your active task finishes.'
              : 'Refreshing automatically to load the latest features.'}
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={() => void applyUpdateNow()}
        disabled={isApplyingUpdate}
        className="min-h-[36px] px-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-[#0B0D11] text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
      >
        {isApplyingUpdate ? 'Updating…' : 'Update Now'}
      </button>
    </div>
  );
};
