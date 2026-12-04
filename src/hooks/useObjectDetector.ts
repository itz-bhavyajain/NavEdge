import { useCallback, useEffect, useRef, useState } from 'react';
import { FilesetResolver, ObjectDetector } from '@mediapipe/tasks-vision';
import type { DelegateType } from '../types/edge';

export function useObjectDetector() {
  const detectorRef = useRef<ObjectDetector | null>(null);
  const [ready, setReady] = useState(false);
  const [delegate, setDelegate] = useState<DelegateType>('INITIALIZING');
  const [error, setError] = useState<string | null>(null);

  const initObjectDetector = useCallback(async (): Promise<DelegateType | null> => {
    if (detectorRef.current) return delegate;

    try {
      const vision = await FilesetResolver.forVisionTasks('/wasm');
      let activeDelegate: DelegateType = 'GPU';
      let instance: ObjectDetector;

      try {
        instance = await ObjectDetector.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/models/efficientdet_lite0.tflite',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          scoreThreshold: 0.35,
          maxResults: 8,
        });
      } catch {
        activeDelegate = 'CPU';
        instance = await ObjectDetector.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/models/efficientdet_lite0.tflite',
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          scoreThreshold: 0.35,
          maxResults: 8,
        });
      }

      detectorRef.current = instance;
      setDelegate(activeDelegate);
      setReady(true);
      setError(null);
      return activeDelegate;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ObjectDetector failed to load';
      setError(msg);
      setReady(false);
      return null;
    }
  }, [delegate]);

  useEffect(() => {
    return () => {
      if (detectorRef.current) {
        detectorRef.current.close();
        detectorRef.current = null;
      }
    };
  }, []);

  return {
    detectorRef,
    ready,
    delegate,
    error,
    initObjectDetector,
  };
}
