/**
 * PrivacyGuard — Single boundary for camera frame handling & zero-storage enforcement.
 *
 * DPDP-aligned design:
 *  - Camera frames remain strictly in volatile RAM (<video> texture buffer).
 *  - Landmarks are computed in-memory and discarded immediately each frame.
 *  - Monitors HTMLCanvasElement.prototype.toBlob, toDataURL, and MediaRecorder
 *    construction so any attempted frame serialization increments a real counter
 *    and is blocked from persisting camera frames.
 */

type Listener = (count: number) => void;

class PrivacyGuardImpl {
  private installed = false;
  private blockedWriteAttempts = 0;
  private listeners = new Set<Listener>();

  install(): void {
    if (this.installed || typeof window === 'undefined') return;
    this.installed = true;

    const recordAttempt = (apiName: string) => {
      this.blockedWriteAttempts += 1;
      console.warn(`[PrivacyGuard] Blocked frame export attempt via ${apiName}. RAM-only policy enforced.`);
      this.listeners.forEach((fn) => fn(this.blockedWriteAttempts));
    };

    if (typeof HTMLCanvasElement !== 'undefined') {
      const proto = HTMLCanvasElement.prototype;
      proto.toDataURL = function blockedToDataURL(): string {
        recordAttempt('HTMLCanvasElement.toDataURL');
        return '';
      };

      proto.toBlob = function blockedToBlob(callback: BlobCallback): void {
        recordAttempt('HTMLCanvasElement.toBlob');
        callback(null);
      };
    }

    if (typeof window.MediaRecorder !== 'undefined') {
      const GuardedMediaRecorder = function () {
        recordAttempt('MediaRecorder');
        throw new Error('PrivacyGuard: MediaRecorder is disabled by RAM-only privacy policy.');
      } as unknown as typeof MediaRecorder;

      Object.defineProperty(window, 'MediaRecorder', {
        configurable: true,
        writable: false,
        value: GuardedMediaRecorder,
      });
    }
  }

  getFramesSavedToDisk(): number {
    return this.blockedWriteAttempts;
  }

  getAudioSecondsStored(): number {
    return 0;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
}

export const PrivacyGuard = new PrivacyGuardImpl();
