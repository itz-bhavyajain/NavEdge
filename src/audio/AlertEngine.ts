import type { AlertLevel } from '../types/edge';
import { webAudioSynth } from './synth';
import { speechEngine } from './speech';

class AlertEngineImpl {
  private ladderTimers: number[] = [];

  unlock(): void {
    webAudioSynth.unlock();
    speechEngine.init();
  }

  triggerAlert(level: AlertLevel, message: string, voiceOn: boolean, volume: number): void {
    if (level === 'CHIME') {
      webAudioSynth.stopUrgent();
      webAudioSynth.playChime(volume);
      return;
    }

    if (level === 'VOICE') {
      webAudioSynth.stopUrgent();
      webAudioSynth.playChime(volume);
      if (voiceOn) {
        speechEngine.speak(message, volume, () => {
          webAudioSynth.playVoiceFallbackChime(volume);
        });
      }
      return;
    }

    // URGENT: speak dramatic voice first, then start urgent siren after 350ms so speech is heard clearly
    if (voiceOn) {
      speechEngine.speak(message, volume, () => {
        webAudioSynth.playVoiceFallbackChime(volume);
      });
      window.setTimeout(() => {
        webAudioSynth.startUrgentLoop(volume);
      }, 350);
    } else {
      webAudioSynth.startUrgentLoop(volume);
    }
  }

  clearUrgent(): void {
    webAudioSynth.stopUrgent();
  }

  stopAll(): void {
    this.ladderTimers.forEach((id) => clearTimeout(id));
    this.ladderTimers = [];
    webAudioSynth.stopUrgent();
    speechEngine.cancel();
  }

  runTestLadder(
    voiceOn: boolean,
    volume: number,
    onStep: (level: AlertLevel, message: string) => void,
    onComplete: () => void,
  ): void {
    this.stopAll();
    this.unlock();

    // Tier 1 immediately
    onStep('CHIME', 'Test Tier 1: Soft cabin chime');
    this.triggerAlert('CHIME', 'Test Tier 1', voiceOn, volume);

    // Tier 2 after 2s
    const t2 = window.setTimeout(() => {
      const msg = 'Eyes on the road';
      onStep('VOICE', msg);
      this.triggerAlert('VOICE', msg, voiceOn, volume);
    }, 2000);

    // Tier 3 after 4s
    const t3 = window.setTimeout(() => {
      const msg = 'Wake up! Pull over safely immediately';
      onStep('URGENT', msg);
      this.triggerAlert('URGENT', msg, voiceOn, volume);
    }, 4000);

    // Clear after 6.5s
    const tDone = window.setTimeout(() => {
      webAudioSynth.stopUrgent();
      onComplete();
    }, 6500);

    this.ladderTimers.push(t2, t3, tDone);
  }
}

export const AlertEngine = new AlertEngineImpl();
