import { useCallback, useEffect, useRef, useState } from 'react';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { DelegateType } from '../types/edge';

export type ModelLoadStage = 'idle' | 'wasm' | 'model' | 'warmup' | 'ready' | 'error';

export interface FaceLandmarkerState {
  stage: ModelLoadStage;
  progressPercent: number;
  delegate: DelegateType;
  errorMessage: string | null;
}

async function fetchModelWithProgress(
  url: string,
  onProgress: (pct: number) => void,
): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Model fetch failed (${res.status}) at ${url}`);
  }
  const contentLength = Number(res.headers.get('content-length') ?? 0);
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    onProgress(100);
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.length;
      if (contentLength > 0) {
        onProgress(Math.min(100, Math.round((received / contentLength) * 100)));
      }
    }
  }

  const combined = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }
  onProgress(100);
  return combined;
}

export function useFaceLandmarker() {
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const [state, setState] = useState<FaceLandmarkerState>({
    stage: 'idle',
    progressPercent: 0,
    delegate: 'INITIALIZING',
    errorMessage: null,
  });

  const initLandmarker = useCallback(async (): Promise<DelegateType | null> => {
    if (landmarkerRef.current) {
      return state.delegate;
    }

    try {
      setState({
        stage: 'wasm',
        progressPercent: 10,
        delegate: 'INITIALIZING',
        errorMessage: null,
      });

      const vision = await FilesetResolver.forVisionTasks('/wasm');

      setState({
        stage: 'model',
        progressPercent: 15,
        delegate: 'INITIALIZING',
        errorMessage: null,
      });

      const modelBytes = await fetchModelWithProgress('/models/face_landmarker.task', (pct) => {
        setState((prev) => ({
          ...prev,
          stage: 'model',
          progressPercent: Math.max(15, Math.round(15 + pct * 0.7)),
        }));
      });

      let activeDelegate: DelegateType = 'GPU';
      let landmarker: FaceLandmarker;

      try {
        landmarker = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetBuffer: modelBytes,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: true,
          minFaceDetectionConfidence: 0.5,
          minFacePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      } catch {
        activeDelegate = 'CPU';
        landmarker = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetBuffer: modelBytes,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: true,
          minFaceDetectionConfidence: 0.5,
          minFacePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      }

      setState({
        stage: 'warmup',
        progressPercent: 90,
        delegate: activeDelegate,
        errorMessage: null,
      });

      // 3 dummy inferences to warm up WebGL/WASM shaders so live latency numbers are honest
      const warmupCanvas = document.createElement('canvas');
      warmupCanvas.width = 64;
      warmupCanvas.height = 64;
      const wCtx = warmupCanvas.getContext('2d');
      if (wCtx) {
        wCtx.fillStyle = '#0B111A';
        wCtx.fillRect(0, 0, 64, 64);
      }
      const baseTs = performance.now();
      for (let i = 0; i < 3; i++) {
        landmarker.detectForVideo(warmupCanvas, baseTs + i * 33);
      }

      landmarkerRef.current = landmarker;
      setState({
        stage: 'ready',
        progressPercent: 100,
        delegate: activeDelegate,
        errorMessage: null,
      });
      return activeDelegate;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to initialize FaceLandmarker';
      setState({
        stage: 'error',
        progressPercent: 0,
        delegate: 'INITIALIZING',
        errorMessage: msg,
      });
      return null;
    }
  }, [state.delegate]);

  useEffect(() => {
    return () => {
      if (landmarkerRef.current) {
        landmarkerRef.current.close();
        landmarkerRef.current = null;
      }
    };
  }, []);

  return {
    landmarkerRef,
    ...state,
    initLandmarker,
  };
}
