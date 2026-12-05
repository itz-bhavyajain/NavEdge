import { useCallback, useEffect, useRef, useState } from 'react';

export type CameraStatus = 'idle' | 'requesting' | 'active' | 'error';

export function useCamera(onStreamEnded?: () => void) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onStreamEndedRef = useRef(onStreamEnded);
  onStreamEndedRef.current = onStreamEnded;
  const [status, setStatus] = useState<CameraStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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
  }, [stopCamera]);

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
    startCamera,
    stopCamera,
    reattachStream,
  };
}
