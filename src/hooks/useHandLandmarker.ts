import { useCallback, useEffect, useRef, useState } from 'react';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { DelegateType } from '../types/edge';

export function useHandLandmarker() {
  const handLandmarkerRef = useRef<HandLandmarker | null>(null);
  const [handDelegate, setHandDelegate] = useState<DelegateType>('INITIALIZING');
  const [handReady, setHandReady] = useState(false);

  const initHandLandmarker = useCallback(async (): Promise<boolean> => {
    if (handLandmarkerRef.current) return true;

    try {
      const vision = await FilesetResolver.forVisionTasks('/wasm');
      let delegate: DelegateType = 'GPU';
      let instance: HandLandmarker;

      try {
        instance = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/models/hand_landmarker.task',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.58,
          minHandPresenceConfidence: 0.58,
          minTrackingConfidence: 0.55,
        });
      } catch {
        delegate = 'CPU';
        instance = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/models/hand_landmarker.task',
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.58,
          minHandPresenceConfidence: 0.58,
          minTrackingConfidence: 0.55,
        });
      }

      handLandmarkerRef.current = instance;
      setHandDelegate(delegate);
      setHandReady(true);
      return true;
    } catch (err) {
      console.warn('[HandLandmarker] Failed to initialize:', err);
      setHandReady(false);
      return false;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (handLandmarkerRef.current) {
        handLandmarkerRef.current.close();
        handLandmarkerRef.current = null;
      }
    };
  }, []);

  return {
    handLandmarkerRef,
    handDelegate,
    handReady,
    initHandLandmarker,
  };
}
