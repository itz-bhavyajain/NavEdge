import React from 'react';
import { Cpu, ExternalLink } from 'lucide-react';

const MODEL_INVENTORY = [
  {
    name: 'MediaPipe FaceLandmarker (float16)',
    file: '/models/face_landmarker.task',
    size: '3.58 MB',
    license: 'Apache-2.0',
    source:
      'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
    modelCard: 'https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker',
    role: 'Cabin DMS (EAR, MAR, Gaze, Head Pose)',
  },
  {
    name: 'MediaPipe HandLandmarker (float16)',
    file: '/models/hand_landmarker.task',
    size: '7.46 MB',
    license: 'Apache-2.0',
    source:
      'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
    modelCard: 'https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker',
    role: 'Phone-on-Ear, Phone-in-Hand, Hand-Yawn',
  },
  {
    name: 'YAMNet Audio Classifier (float32)',
    file: '/models/yamnet.tflite',
    size: '3.94 MB',
    license: 'Apache-2.0',
    source:
      'https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite',
    modelCard: 'https://ai.google.dev/edge/mediapipe/solutions/audio/audio_classifier',
    role: 'Optional In-Cabin Cough Detection',
  },
  {
    name: 'EfficientDet-Lite0 (INT8)',
    file: '/models/efficientdet_lite0.tflite',
    size: '4.39 MB',
    license: 'Apache-2.0',
    source:
      'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite',
    modelCard: 'https://ai.google.dev/edge/mediapipe/solutions/vision/object_detector',
    role: 'Road Vision Browser PoC Detector',
  },
];

export const ModelLicenseCard: React.FC = () => {
  return (
    <div className="cockpit-card p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 text-sm font-semibold text-cockpit-text">
          <Cpu className="w-4 h-4 text-cockpit-cyan" />
          <span>Bundled Models &amp; Licences</span>
        </span>
        <span className="px-2 py-0.5 rounded bg-cockpit-emerald/15 text-cockpit-emerald font-mono text-[10px]">
          100% LOCAL
        </span>
      </div>

      <div className="space-y-2">
        {MODEL_INVENTORY.map((m) => (
          <div
            key={m.name}
            className="p-2.5 rounded-xl bg-cockpit-bg/70 border border-cockpit-border space-y-1"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-cockpit-text">{m.name}</span>
              <span className="px-1.5 py-0.5 rounded bg-cockpit-cyan/15 text-cockpit-cyan font-mono text-[10px]">
                {m.license}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-cockpit-muted">
              <span>{m.role}</span>
              <span className="font-mono">{m.size}</span>
            </div>
            <div className="flex items-center gap-3 text-[10px]">
              <a
                href={m.modelCard}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-cockpit-cyan hover:underline"
              >
                <span>Model card</span>
                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
              </a>
              <a
                href={m.source}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-cockpit-muted hover:text-cockpit-cyan hover:underline"
              >
                <span>Weights URL</span>
                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
              </a>
            </div>
          </div>
        ))}
      </div>

      <div className="p-2.5 rounded-xl bg-cockpit-amber/10 border border-cockpit-amber/30 text-[11px] text-cockpit-amber">
        Production detector target: INT8 YOLO-class model on an automotive Edge NPU [PROPOSED].
      </div>
    </div>
  );
};
