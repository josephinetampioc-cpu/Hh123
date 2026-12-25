import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-[#f4f1ec] rounded-md border border-white/15 transition-colors hover:bg-[#c93838] whitespace-nowrap shrink-0"
        style={{ backgroundColor: isInstallable ? '#c93838' : 'rgba(18, 22, 26, 0.86)' }}
      >
        <Download className="w-3.5 h-3.5" />
        <span>Install</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(10, 12, 15, 0.78)' }}
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-xs rounded-lg border border-white/15 bg-[#1b1f23] p-5 text-[#f4f1ec] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[22px] font-bold tracking-[0.03em]">
                {isIOS ? 'Install on iPhone / iPad' : 'Install on Mobile'}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowGuide(false)}
                className="p-1 text-[#b5bec7] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {isIOS ? (
              <p className="mt-3 text-[13px] leading-relaxed text-[#cfd6dc]">
                1. Open this game in <strong>Safari</strong>.<br />
                2. Tap the <Share className="inline w-3.5 h-3.5 mx-0.5 -mt-0.5" /> <strong>Share</strong> button.<br />
                3. Tap <strong>Add to Home Screen</strong>.
              </p>
            ) : (
              <p className="mt-3 text-[13px] leading-relaxed text-[#cfd6dc]">
                1. Open the published link in <strong>Chrome</strong> or <strong>Edge</strong>.<br />
                2. Tap the browser menu (⋮).<br />
                3. Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.
              </p>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full rounded-md bg-[#c93838] py-2 text-[13px] font-medium text-white hover:bg-[#b52e2e] transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
