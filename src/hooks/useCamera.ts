import { useCallback, useEffect, useRef, useState } from 'react';

export type CameraStatus = 'idle' | 'requesting' | 'active' | 'error';

export interface CameraCapabilitiesReport {
  exposureModeApplied: string | null;
  exposureCompensationApplied: number | null;
  whiteBalanceApplied: string | null;
  frameRateApplied: number | null;
  darkFloorActive: boolean;
  supportedKeys: string[];
}

const EMPTY_CAPS_REPORT: CameraCapabilitiesReport = {
  exposureModeApplied: null,
  exposureCompensationApplied: null,
  whiteBalanceApplied: null,
  frameRateApplied: null,
  darkFloorActive: false,
  supportedKeys: [],
};

export function useCamera(onStreamEnded?: () => void) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onStreamEndedRef = useRef(onStreamEnded);
  onStreamEndedRef.current = onStreamEnded;
  const [status, setStatus] = useState<CameraStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [capabilitiesReport, setCapabilitiesReport] =
    useState<CameraCapabilitiesReport>(EMPTY_CAPS_REPORT);
  const darkFloorRef = useRef(false);

  const applyTrackControls = useCallback(async (track: MediaStreamTrack, isDark: boolean) => {
    const capsFn = (track as MediaStreamTrack & { getCapabilities?: () => Record<string, unknown> })
      .getCapabilities;
    if (typeof capsFn !== 'function') {
      setCapabilitiesReport({ ...EMPTY_CAPS_REPORT, darkFloorActive: isDark });
      return;
    }
    try {
      const caps = capsFn.call(track) as {
        exposureMode?: string[];
        exposureCompensation?: { min?: number; max?: number };
        whiteBalanceMode?: string[];
        frameRate?: { min?: number; max?: number };
      };
      const supportedKeys = Object.keys(caps);
      const advanced: Record<string, unknown> = {};
      const report: CameraCapabilitiesReport = {
        exposureModeApplied: null,
        exposureCompensationApplied: null,
        whiteBalanceApplied: null,
        frameRateApplied: null,
        darkFloorActive: isDark,
        supportedKeys,
      };

      if (Array.isArray(caps.exposureMode) && caps.exposureMode.includes('continuous')) {
        advanced.exposureMode = 'continuous';
        report.exposureModeApplied = 'continuous';
      }
      if (
        caps.exposureCompensation &&
        typeof caps.exposureCompensation.max === 'number' &&
        typeof caps.exposureCompensation.min === 'number'
      ) {
        const target = Math.min(
          caps.exposureCompensation.max,
          Math.max(caps.exposureCompensation.min, isDark ? caps.exposureCompensation.max * 0.45 : 0.35),
        );
        const rounded = Number(target.toFixed(2));
        advanced.exposureCompensation = rounded;
        report.exposureCompensationApplied = rounded;
      }
      if (Array.isArray(caps.whiteBalanceMode) && caps.whiteBalanceMode.includes('continuous')) {
        advanced.whiteBalanceMode = 'continuous';
        report.whiteBalanceApplied = 'continuous';
      }

      const targetFpsFloor = isDark ? 15 : 24;
      const maxSupportedFps =
        caps.frameRate && typeof caps.frameRate.max === 'number' ? caps.frameRate.max : 30;
      const appliedFps = Math.min(maxSupportedFps, Math.max(targetFpsFloor, 24));
      report.frameRateApplied = isDark ? Math.min(maxSupportedFps, 15) : appliedFps;

      await track.applyConstraints({
        frameRate: isDark ? { min: 15, ideal: 24 } : { min: Math.min(24, maxSupportedFps), ideal: 30 },
        ...(Object.keys(advanced).length > 0 ? { advanced: [advanced as MediaTrackConstraintSet] } : {}),
      });
      setCapabilitiesReport(report);
    } catch {
      // Unsupported constraint combinations fail silently without interrupting capture
      setCapabilitiesReport((prev) => ({ ...prev, darkFloorActive: isDark }));
    }
  }, []);

  const updateDarkFrameRate = useCallback(
    (isDark: boolean) => {
      if (darkFloorRef.current === isDark) return;
      darkFloorRef.current = isDark;
      const track = streamRef.current?.getVideoTracks()[0];
      if (track && track.readyState === 'live') {
        void applyTrackControls(track, isDark);
      }
    },
    [applyTrackControls],
  );

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStatus('idle');
  }, []);

  const startCamera = useCallback(async (): Promise<boolean> => {
    stopCamera();
    setStatus('requesting');
    setErrorMessage(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus('error');
      setErrorMessage('Camera API unavailable in this browser context. Switched to Demo Backup Mode.');
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30 },
          facingMode: 'user',
        },
        audio: false,
      });

      streamRef.current = stream;
      const primaryTrack = stream.getVideoTracks()[0];
      if (primaryTrack) {
        void applyTrackControls(primaryTrack, darkFloorRef.current);
      }
      stream.getVideoTracks().forEach((track) => {
        track.addEventListener('ended', () => {
          setStatus('error');
          setErrorMessage(
            'Live camera stream ended unexpectedly. Switched to Demo Backup Mode.',
          );
          onStreamEndedRef.current?.();
        });
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setStatus('active');
      return true;
    } catch (err) {
      const domErr = err as DOMException | undefined;
      const name = domErr?.name ?? 'UnknownError';
      let friendly = 'Unable to access webcam. Switched to Demo Backup Mode.';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        friendly = 'Camera permission denied. Switched to Demo Backup Mode (you can retry anytime).';
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        friendly = 'No cabin camera detected. Switched to Demo Backup Mode.';
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        friendly = 'Camera is in use by another application. Switched to Demo Backup Mode.';
      }
      setStatus('error');
      setErrorMessage(friendly);
      return false;
    }
  }, [stopCamera, applyTrackControls]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const reattachStream = useCallback(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (video && stream) {
      if (video.srcObject !== stream) {
        video.srcObject = stream;
      }
      if (video.paused) {
        void video.play().catch(() => {});
      }
    }
  }, []);

  return {
    videoRef,
    status,
    errorMessage,
    capabilitiesReport,
    startCamera,
    stopCamera,
    reattachStream,
    updateDarkFrameRate,
  };
}
