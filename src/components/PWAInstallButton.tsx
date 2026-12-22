import { useState } from 'react';
import { Download, WifiOff } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        onClick={() => void install()}
        className={`inline-flex items-center gap-2 border border-[#DED4C5] bg-[#FFFFFF] text-[#211D19] hover:bg-[#F3EDE3] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-1.5 text-xs font-medium' : 'px-4 py-2 text-sm font-medium'
        }`}
      >
        <Download className="w-3.5 h-3.5" />
        Install app
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center gap-2 border border-[#DED4C5] bg-[#FFFFFF] text-[#211D19] hover:bg-[#F3EDE3] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            compact ? 'px-3 py-1.5 text-xs font-medium' : 'px-4 py-2 text-sm font-medium'
          }`}
        >
          Install on iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 no-print">
            <div className="w-full max-w-sm bg-[#FAF7F2] border border-[#DED4C5] p-6">
              <h3 className="font-display text-2xl font-semibold text-[#211D19]">Install BridalVault</h3>
              <p className="mt-3 text-sm text-[#3E362E] leading-relaxed">
                1. Tap the <strong>Share</strong> icon in Safari.<br />
                2. Scroll down and select <strong>Add to Home Screen</strong>.
              </p>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full py-2.5 text-sm font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineBanner() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 no-print flex items-center gap-2 bg-[#211D19] text-[#FAF7F2] border border-[#C6A46C] px-4 py-2 text-xs font-medium shadow-md"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#C6A46C]" />
      <span>Offline mode — changes queue in IndexedDB for sync on reconnect.</span>
    </div>
  );
}
