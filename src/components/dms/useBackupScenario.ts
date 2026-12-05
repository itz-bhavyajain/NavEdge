import { useRef, useState } from 'react';

export type BackupScenario =
  | 'NORMAL'
  | 'MICROSLEEP'
  | 'EYES_COVERED'
  | 'YAWN'
  | 'YAWN_HAND_OVER_MOUTH'
  | 'COUGH'
  | 'PHONE_ON_EAR'
  | 'PHONE_LOOK_DOWN'
  | 'LOOK_AWAY_FACE_LOST'
  | 'SHOULDER_CHECK'
  | 'NORMAL_BLINK';

export function useBackupScenario() {
  const [scenario, setScenario] = useState<BackupScenario>('NORMAL');
  const timerRef = useRef<number | null>(null);

  const triggerScenario = (s: BackupScenario, autoResetMs?: number) => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setScenario(s);
    if (autoResetMs) {
      timerRef.current = window.setTimeout(() => {
        setScenario('NORMAL');
      }, autoResetMs);
    }
  };

  return { scenario, triggerScenario };
}
