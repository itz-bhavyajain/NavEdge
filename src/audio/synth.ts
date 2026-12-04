class WebAudioSynth {
  private ctx: AudioContext | null = null;
  private urgentTimer: number | null = null;
  private urgentStopTimeout: number | null = null;

  unlock(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return false;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return true;
    } catch {
      return false;
    }
  }

  private playTone(
    freq: number,
    startOffsetSec: number,
    durationSec: number,
    type: OscillatorType,
    peakGain: number,
  ): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime + startOffsetSec;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.01, peakGain), now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  playChime(volume = 0.8): void {
    this.unlock();
    const g = Math.max(0.05, Math.min(1, volume)) * 0.28;
    // Soft double-tone: 880 Hz -> 1175 Hz (~120 ms each)
    this.playTone(880, 0, 0.13, 'sine', g);
    this.playTone(1175, 0.14, 0.16, 'sine', g);
  }

  playVoiceFallbackChime(volume = 0.9): void {
    this.unlock();
    const g = Math.max(0.05, Math.min(1, volume)) * 0.32;
    // Distinct 3-note voice-fallback alert cadence: 987 Hz -> 1318 Hz -> 987 Hz
    this.playTone(987, 0, 0.12, 'triangle', g);
    this.playTone(1318, 0.14, 0.14, 'triangle', g);
    this.playTone(987, 0.30, 0.18, 'triangle', g);
  }

  playUrgentPulseBurst(volume = 0.9): void {
    this.unlock();
    const g = Math.max(0.05, Math.min(1, volume)) * 0.24;
    // 4 crisp pulses at ~1000 Hz
    for (let i = 0; i < 4; i++) {
      this.playTone(1000, i * 0.16, 0.1, 'sawtooth', g);
    }
  }

  startUrgentLoop(volume = 0.9): void {
    this.stopUrgent();
    this.playUrgentPulseBurst(volume);
    this.urgentTimer = window.setInterval(() => {
      this.playUrgentPulseBurst(volume);
    }, 1100);
    // Safety cap: max 8 seconds
    this.urgentStopTimeout = window.setTimeout(() => {
      this.stopUrgent();
    }, 8000);
  }

  stopUrgent(): void {
    if (this.urgentTimer !== null) {
      clearInterval(this.urgentTimer);
      this.urgentTimer = null;
    }
    if (this.urgentStopTimeout !== null) {
      clearTimeout(this.urgentStopTimeout);
      this.urgentStopTimeout = null;
    }
  }
}

export const webAudioSynth = new WebAudioSynth();
