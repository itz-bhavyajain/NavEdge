import { useEffect } from 'react';
import type { AppTab } from '../types/edge';

interface HotkeyHandlers {
  enabled: boolean;
  activeTab?: AppTab;
  onTestLadder: () => void;
  onToggleVoice: () => void;
  onToggleLandmarks: () => void;
  onToggleOffline: () => void;
  onToggleBackupMode: () => void;
  onToggleDiagnostics: () => void;
  onToggleReverse: () => void;
  onTogglePark: () => void;
  onSpeedDelta: (deltaKmh: number) => void;
  onSwitchTab: (tab: AppTab) => void;
  onToggleFullscreen: () => void;
}

export function useHotkeys(handlers: HotkeyHandlers): void {
  useEffect(() => {
    if (!handlers.enabled) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      switch (e.key.toLowerCase()) {
        case 't':
          e.preventDefault();
          handlers.onTestLadder();
          break;
        case 'v':
          e.preventDefault();
          handlers.onToggleVoice();
          break;
        case 'm':
          e.preventDefault();
          handlers.onToggleLandmarks();
          break;
        case 'o':
          e.preventDefault();
          handlers.onToggleOffline();
          break;
        case 'b':
          if (handlers.activeTab && handlers.activeTab !== 'dms') {
            return;
          }
          e.preventDefault();
          handlers.onToggleBackupMode();
          break;
        case 'd':
          e.preventDefault();
          handlers.onToggleDiagnostics();
          break;
        case 'r':
          e.preventDefault();
          handlers.onToggleReverse();
          break;
        case 'p':
          e.preventDefault();
          handlers.onTogglePark();
          break;
        case 'arrowright':
          e.preventDefault();
          handlers.onSpeedDelta(5);
          break;
        case 'arrowleft':
          e.preventDefault();
          handlers.onSpeedDelta(-5);
          break;
        case '1':
          e.preventDefault();
          handlers.onSwitchTab('dms');
          break;
        case '2':
          e.preventDefault();
          handlers.onSwitchTab('road');
          break;
        case '3':
          e.preventDefault();
          handlers.onSwitchTab('mesh');
          break;
        case '4':
          e.preventDefault();
          handlers.onSwitchTab('companion');
          break;
        case 'f':
          e.preventDefault();
          handlers.onToggleFullscreen();
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlers]);
}
