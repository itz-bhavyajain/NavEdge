import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { speechEngine } from '../speech';

describe('SpeechEngine reliability watchdog', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('triggers fallback callback if speechSynthesis onstart does not fire within 800ms', () => {
    const mockSynth = {
      paused: false,
      cancel: vi.fn(),
      resume: vi.fn(),
      speak: vi.fn(), // never invokes utter.onstart
      getVoices: () => [],
      addEventListener: vi.fn(),
    };

    vi.stubGlobal('window', {
      speechSynthesis: mockSynth,
      setTimeout,
      clearTimeout,
    });
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        text: string;
        voice: unknown = null;
        rate = 1;
        volume = 1;
        onstart: (() => void) | null = null;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(t: string) {
          this.text = t;
        }
      },
    );

    const onFallback = vi.fn();
    speechEngine.speak('Eyes on the road', 1, onFallback);

    // Advance past 60ms delay + 800ms watchdog
    vi.advanceTimersByTime(900);

    expect(mockSynth.cancel).toHaveBeenCalled();
    expect(mockSynth.speak).toHaveBeenCalled();
    expect(onFallback).toHaveBeenCalledTimes(1);
    expect(speechEngine.getStatus().status).toBe('FAILED');
  });
});
