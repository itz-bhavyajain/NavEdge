export type VoicePlaybackStatus = 'IDLE' | 'OK' | 'FAILED';
export type VoiceLanguage = 'en-IN' | 'hi-IN';

const HINDI_ALERT_MAP: Array<[RegExp, string]> = [
  [/wake up.*pull over/i, 'सावधान! कृपया सुरक्षित जगह गाड़ी रोकें'],
  [/eyes on the road/i, 'कृपया सड़क पर ध्यान दें'],
  [/focus on the road/i, 'सड़क पर ध्यान केंद्रित करें'],
  [/stop using your phone/i, 'गाड़ी चलाते समय फोन का उपयोग न करें'],
  [/fatigue detected/i, 'थकान के संकेत मिले हैं, थोड़ा आराम करें'],
  [/watch two-wheeler/i, 'सावधान! आगे दोपहिया वाहन आ रहा है'],
  [/pedestrian ahead/i, 'सावधान! आगे पैदल यात्री है, ब्रेक लगाएं'],
  [/brake! obstacle ahead/i, 'सावधान! आगे बाधा है, ब्रेक लगाएं'],
  [/impact risk/i, 'टक्कर का खतरा! तुरंत ब्रेक लगाएं'],
  [/lane drift/i, 'लेन से भटकाव! स्टीयरिंग संभालें'],
  [/speed above/i, 'गति सीमा से अधिक है, कृपया धीमे चलें'],
  [/waterlogging ahead/i, 'आगे जलभराव की चेतावनी है'],
  [/stalled vehicle ahead/i, 'आगे खराब वाहन खड़ा है, सावधान रहें'],
];

function translateToHindi(text: string): string {
  for (const [pattern, hi] of HINDI_ALERT_MAP) {
    if (pattern.test(text)) return hi;
  }
  return text;
}

type StatusListener = (status: VoicePlaybackStatus, detail: string) => void;

class SpeechEngine {
  private selectedVoice: SpeechSynthesisVoice | null = null;
  private hindiVoice: SpeechSynthesisVoice | null = null;
  private language: VoiceLanguage = 'en-IN';
  private initialized = false;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private speakDelayTimer: number | null = null;
  private watchdogTimer: number | null = null;
  private status: VoicePlaybackStatus = 'IDLE';
  private detail = 'Ready';
  private lastStartLatencyMs: number | null = null;
  private listeners = new Set<StatusListener>();

  init(): void {
    if (this.initialized || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    this.initialized = true;
    const pickVoice = () => {
      const voices = window.speechSynthesis.getVoices();
      if (voices.length === 0) return;
      const enIn = voices.find((v) => v.lang.toLowerCase() === 'en-in');
      const enAny = voices.find((v) => v.lang.toLowerCase().startsWith('en'));
      this.selectedVoice = enIn ?? enAny ?? voices[0] ?? null;
      this.hindiVoice =
        voices.find((v) => v.lang.toLowerCase() === 'hi-in') ??
        voices.find((v) => v.lang.toLowerCase().startsWith('hi')) ??
        null;
    };

    pickVoice();
    window.speechSynthesis.addEventListener('voiceschanged', pickVoice);
  }

  setLanguage(lang: VoiceLanguage): void {
    this.language = lang;
  }

  hasHindiVoice(): boolean {
    this.init();
    return this.hindiVoice !== null;
  }

  private setStatus(status: VoicePlaybackStatus, detail: string): void {
    this.status = status;
    this.detail = detail;
    this.listeners.forEach((fn) => fn(status, detail));
  }

  getStatus(): { status: VoicePlaybackStatus; detail: string; lastStartLatencyMs: number | null } {
    return { status: this.status, detail: this.detail, lastStartLatencyMs: this.lastStartLatencyMs };
  }

  subscribe(fn: StatusListener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private clearTimers(): void {
    if (this.speakDelayTimer !== null) {
      clearTimeout(this.speakDelayTimer);
      this.speakDelayTimer = null;
    }
    if (this.watchdogTimer !== null) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  /**
   * Reliable Chrome speechSynthesis wrapper:
   *  - cancels any queued speech, waits ~60 ms, resumes if paused
   *  - retains global utterance reference to prevent GC
   *  - triggers onFallback if onstart does not fire within 800 ms or onerror occurs
   */
  speak(text: string, volume = 1, onFallback?: () => void): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      this.setStatus('FAILED', 'speechSynthesis unavailable');
      onFallback?.();
      return;
    }

    try {
      this.init();
      this.clearTimers();
      window.speechSynthesis.cancel();

      const callStartMs = performance.now();
      this.speakDelayTimer = window.setTimeout(() => {
        try {
          if (window.speechSynthesis.paused) {
            window.speechSynthesis.resume();
          }

          const useHindi = this.language === 'hi-IN' && this.hindiVoice !== null;
          const spokenText = useHindi ? translateToHindi(text) : text;
          const utter = new SpeechSynthesisUtterance(spokenText);
          this.activeUtterance = utter; // keep global ref so GC doesn't drop it

          if (useHindi && this.hindiVoice) {
            utter.voice = this.hindiVoice;
            utter.lang = 'hi-IN';
          } else if (this.selectedVoice) {
            utter.voice = this.selectedVoice;
          }
          utter.rate = 0.95;
          utter.volume = Math.max(0, Math.min(1, volume));

          let started = false;
          let fellBack = false;

          const triggerFallback = (reason: string) => {
            if (fellBack) return;
            fellBack = true;
            this.clearTimers();
            this.lastStartLatencyMs = null;
            this.setStatus('FAILED', reason);
            onFallback?.();
          };

          utter.onstart = () => {
            started = true;
            if (this.watchdogTimer !== null) {
              clearTimeout(this.watchdogTimer);
              this.watchdogTimer = null;
            }
            const elapsed = Math.round(performance.now() - callStartMs);
            this.lastStartLatencyMs = elapsed;
            this.setStatus('OK', `Voice: started in ${elapsed} ms`);
          };

          utter.onend = () => {
            if (this.activeUtterance === utter) {
              this.activeUtterance = null;
            }
          };

          utter.onerror = () => {
            triggerFallback('speechSynthesis error — fallback chime');
          };

          this.watchdogTimer = window.setTimeout(() => {
            if (!started) {
              triggerFallback('onstart timeout (>800 ms) — fallback chime');
            }
          }, 800);

          window.speechSynthesis.speak(utter);
        } catch {
          this.setStatus('FAILED', 'speechSynthesis exception — fallback chime');
          onFallback?.();
        }
      }, 60);
    } catch {
      this.setStatus('FAILED', 'speechSynthesis blocked');
      onFallback?.();
    }
  }

  cancel(): void {
    this.clearTimers();
    this.activeUtterance = null;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }
}

export const speechEngine = new SpeechEngine();
