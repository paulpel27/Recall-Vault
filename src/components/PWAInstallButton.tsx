import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'toolbar' | 'panel';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'toolbar' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    if (variant === 'panel') {
      return (
        <div className="text-sm text-[var(--neu-ink-muted)]">
          Installed and running in standalone app mode.
        </div>
      );
    }
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`neu-focus inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-xl font-medium cursor-pointer ${
          variant === 'panel'
            ? 'neu-btn-accent px-5 py-2.5 text-sm'
            : 'neu-btn px-3.5 py-2 text-xs text-[var(--neu-accent)]'
        }`}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS || variant === 'panel') {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="neu-btn neu-focus inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-medium cursor-pointer"
        >
          <Smartphone className="w-4 h-4 shrink-0 text-[var(--neu-accent)]" />
          <span>{isIOS ? 'Install on iOS' : 'How to Install App'}</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-install-guide-title"
          >
            <div className="neu-raised w-full max-w-md rounded-3xl p-6">
              <div className="flex items-start justify-between gap-4">
                <h3
                  id="pwa-install-guide-title"
                  className="text-lg font-semibold text-[var(--neu-ink)]"
                >
                  Install Recall Vault
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="neu-btn neu-focus flex h-10 w-10 items-center justify-center rounded-xl cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {isIOS ? (
                <ol className="mt-4 space-y-3 text-sm leading-relaxed text-[var(--neu-ink-muted)]">
                  <li className="flex items-start gap-3">
                    <span className="font-mono text-xs font-semibold text-[var(--neu-accent)] mt-0.5">01</span>
                    <span>
                      Tap the <Share className="inline w-3.5 h-3.5 mx-0.5 -mt-0.5 text-[var(--neu-ink)]" />{' '}
                      <strong className="text-[var(--neu-ink)] font-medium">Share</strong> icon in your Safari toolbar.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="font-mono text-xs font-semibold text-[var(--neu-accent)] mt-0.5">02</span>
                    <span>
                      Scroll down and select{' '}
                      <strong className="text-[var(--neu-ink)] font-medium">Add to Home Screen</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="font-mono text-xs font-semibold text-[var(--neu-accent)] mt-0.5">03</span>
                    <span>
                      Launch Recall Vault directly from your home screen for full offline IndexedDB search.
                    </span>
                  </li>
                </ol>
              ) : (
                <p className="mt-4 text-sm leading-relaxed text-[var(--neu-ink-muted)]">
                  Open your browser menu or address bar install icon and select{' '}
                  <strong className="text-[var(--neu-ink)] font-medium">Install Recall Vault</strong> (or{' '}
                  <strong className="text-[var(--neu-ink)] font-medium">Add to Home Screen</strong> on mobile). Once installed,
                  Recall Vault runs as a standalone offline app and registers as a share target for links.
                </p>
              )}

              <div className="mt-6 flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="neu-btn-accent neu-focus rounded-xl px-5 py-2.5 text-sm font-medium cursor-pointer"
                >
                  Got it
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
