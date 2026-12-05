import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioClassifier, FilesetResolver } from '@mediapipe/tasks-audio';
import { COUGH_THRESHOLDS, YAWN_THRESHOLDS } from '../engine/thresholds';
import { AlertEngine } from '../audio/AlertEngine';
import { useEdge } from '../state/EdgeContext';

const SPEECH_LABEL_RE = /^(speech|conversation|narration,\s*monologue|laughter|chatter)$/i;

export interface CoughStatus {
  active: boolean;
  lastScore: number;
  lastLabel: string;
  coughActiveNow: boolean;
  isSpeechActive: boolean;
  speechScore: number;
  coughsInWindow: number;
  audioLatencyMs: number;
  error: string | null;
}

export function useAudioCough() {
  const { state, dispatch } = useEdge();
  const settingsRef = useRef(state.settings);
  settingsRef.current = state.settings;

  const classifierRef = useRef<AudioClassifier | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const coughTimestampsRef = useRef<number[]>([]);
  const lastAdvisoryMsRef = useRef<number>(-Infinity);
  const lastCoughMsRef = useRef<number>(-Infinity);
  const speechHoldTimerRef = useRef<number | null>(null);

  const [status, setStatus] = useState<CoughStatus>({
    active: false,
    lastScore: 0,
    lastLabel: '',
    coughActiveNow: false,
    isSpeechActive: false,
    speechScore: 0,
    coughsInWindow: 0,
    audioLatencyMs: 0,
    error: null,
  });

  const handleCoughDetection = useCallback(
    (score: number, label: string, isSimulated = false) => {
      const now = Date.now();
      // Debounce single cough events by 1.5s
      if (now - lastCoughMsRef.current < 1500) return;
      lastCoughMsRef.current = now;

      coughTimestampsRef.current.push(now);
      const cutoff = now - COUGH_THRESHOLDS.windowMs;
      while (coughTimestampsRef.current.length > 0 && coughTimestampsRef.current[0]! < cutoff) {
        coughTimestampsRef.current.shift();
      }

      const count = coughTimestampsRef.current.length;
      setStatus((prev) => ({
        ...prev,
        lastScore: score,
        lastLabel: label,
        coughActiveNow: true,
        coughsInWindow: count,
      }));

      window.setTimeout(() => {
        setStatus((prev) => ({ ...prev, coughActiveNow: false }));
      }, 2000);

      const isSneeze = /sneeze/i.test(label);
      dispatch({
        type: 'PUSH_EVENT',
        payload: {
          module: 'DMS',
          severity: 'INFO',
          title: isSimulated
            ? `${isSneeze ? 'Sneeze' : 'Cough'} detected [SIMULATED]`
            : `${isSneeze ? 'Sneeze' : 'Cough'} detected`,
          detail: `YAMNet "${label}" (score ${score.toFixed(2)}) • ${count} in last 2 min`,
          latencyMs: null,
          suppressedByFilter: false,
        },
      });

      if (
        count >= COUGH_THRESHOLDS.advisoryMinCount &&
        now - lastAdvisoryMsRef.current >= COUGH_THRESHOLDS.advisoryCooldownMs
      ) {
        lastAdvisoryMsRef.current = now;
        const msg = isSneeze
          ? 'Repeated sneezing detected — pull over safely if unwell.'
          : 'Repeated coughing — consider a short break and some water.';
        AlertEngine.triggerAlert(
          'VOICE',
          msg,
          settingsRef.current.voiceAlertsOn,
          settingsRef.current.masterVolume,
        );
        dispatch({
          type: 'SET_ALERT',
          payload: {
            level: 'VOICE',
            message: msg,
            source: `Audio awareness (${count} ${isSneeze ? 'sneezes' : 'coughs'} / 2 min)`,
            timestamp: now,
          },
        });
        dispatch({
          type: 'PUSH_EVENT',
          payload: {
            module: 'DMS',
            severity: 'CHIME',
            title: msg,
            detail: 'Advisory only — audio never triggers URGENT alerts',
            latencyMs: null,
            suppressedByFilter: false,
          },
        });
      }
    },
    [dispatch],
  );

  const stopAudio = useCallback(() => {
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (speechHoldTimerRef.current !== null) {
      window.clearTimeout(speechHoldTimerRef.current);
      speechHoldTimerRef.current = null;
    }
    setStatus((prev) => ({
      ...prev,
      active: false,
      coughActiveNow: false,
      isSpeechActive: false,
      speechScore: 0,
    }));
  }, []);

  const startAudio = useCallback(async () => {
    stopAudio();
    setStatus((prev) => ({ ...prev, error: null }));

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus((prev) => ({ ...prev, error: 'Microphone API unavailable.' }));
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      streamRef.current = stream;

      if (!classifierRef.current) {
        const audioTasks = await FilesetResolver.forAudioTasks('/wasm');
        classifierRef.current = await AudioClassifier.createFromOptions(audioTasks, {
          baseOptions: { modelAssetPath: '/models/yamnet.tflite' },
          maxResults: 5,
        });
      }

      const audioCtx = new AudioContext({ sampleRate: 16000 });
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const processor = audioCtx.createScriptProcessor(16384, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (ev) => {
        const classifier = classifierRef.current;
        if (!classifier) return;
        const inputData = ev.inputBuffer.getChannelData(0);
        const t0 = performance.now();
        const results = classifier.classify(inputData, audioCtx.sampleRate);
        const audioLatencyMs = Number((performance.now() - t0).toFixed(1));
        const categories = results[0]?.classifications?.[0]?.categories ?? [];
        const top = categories[0];
        const coughCat = categories.find((c) => /cough|sneeze/i.test(c.categoryName));
        const speechScore = categories.reduce(
          (max, c) => (SPEECH_LABEL_RE.test(c.categoryName) ? Math.max(max, c.score) : max),
          0,
        );
        const speechDetected = speechScore >= YAWN_THRESHOLDS.speechScoreThreshold;

        if (speechDetected) {
          if (speechHoldTimerRef.current !== null) {
            window.clearTimeout(speechHoldTimerRef.current);
          }
          speechHoldTimerRef.current = window.setTimeout(() => {
            speechHoldTimerRef.current = null;
            setStatus((prev) => ({ ...prev, isSpeechActive: false, speechScore: 0 }));
          }, YAWN_THRESHOLDS.speechHoldMs);
        }

        if (coughCat && coughCat.score >= settingsRef.current.coughSensitivity) {
          setStatus((prev) => ({
            ...prev,
            audioLatencyMs,
            ...(speechDetected ? { isSpeechActive: true, speechScore } : {}),
          }));
          handleCoughDetection(coughCat.score, coughCat.categoryName, false);
        } else if (top) {
          setStatus((prev) => ({
            ...prev,
            lastLabel: top.categoryName,
            lastScore: top.score,
            audioLatencyMs,
            ...(speechDetected ? { isSpeechActive: true, speechScore } : {}),
          }));
        } else if (speechDetected) {
          setStatus((prev) => ({
            ...prev,
            audioLatencyMs,
            isSpeechActive: true,
            speechScore,
          }));
        }
      };

      source.connect(processor);
      processor.connect(audioCtx.destination);
      setStatus((prev) => ({ ...prev, active: true, error: null }));
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Microphone permission denied or failed.';
      stopAudio();
      setStatus((prev) => ({ ...prev, active: false, error: msg }));
      return false;
    }
  }, [handleCoughDetection, stopAudio]);

  // React to settings.audioCoughEnabled
  useEffect(() => {
    if (state.settings.audioCoughEnabled) {
      void startAudio();
    } else {
      stopAudio();
    }
  }, [state.settings.audioCoughEnabled, startAudio, stopAudio]);

  useEffect(() => {
    return () => {
      stopAudio();
      if (classifierRef.current) {
        classifierRef.current.close();
        classifierRef.current = null;
      }
    };
  }, [stopAudio]);

  return {
    coughStatus: status,
    isSpeechActive: status.isSpeechActive,
    coughActiveRef: useRef(false),
    simulateCough: () => handleCoughDetection(0.88, 'Cough', true),
  };
}
