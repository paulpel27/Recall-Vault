import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-6 left-4 z-40 neu-raised-sm flex items-center gap-2.5 rounded-2xl px-4 py-2.5 text-xs font-medium text-[var(--neu-ink)]"
    >
      <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
      <span>Offline Mode — Searching local IndexedDB vault</span>
    </div>
  );
};
