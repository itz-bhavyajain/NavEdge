import React, { useEffect, useRef, useState } from 'react';
import { Eye, Smile, PhoneCall, RotateCcw, Glasses, CheckCircle2, Circle, Play } from 'lucide-react';
import { webAudioSynth } from '../../audio/synth';
import {
  computeFeatureCentroid,
  createEmptyPoseProfile,
  deriveEyesThresholds,
  deriveMouthThresholds,
  derivePostureThresholds,
  type AnyPoseId,
  type EyesPoseId,
  type GlassesProfileKey,
  type MouthPoseId,
  type PersonalPoseProfile,
  type PoseCentroid,
  type PoseFeatureVector,
  type PosturePoseId,
} from '../../vision/poseProfile';

interface PoseTrainingStudioProps {
  profile: PersonalPoseProfile;
  latestFeatureRef: React.RefObject<{ faceDetected: boolean; vector: PoseFeatureVector }>;
  onUpdateProfile: (next: PersonalPoseProfile) => void;
}

type StudioCategory = 'eyes' | 'mouth' | 'posture';

interface PoseCardMeta {
  id: AnyPoseId;
  title: string;
  instruction: string;
  requiresHand?: boolean;
  summary: (c: PoseCentroid) => string;
}

const EYES_POSES: PoseCardMeta[] = [
  {
    id: 'eyesOpen',
    title: 'Eyes Open (Normal)',
    instruction: 'Look naturally at the camera with eyes comfortably open, then click Capture.',
    summary: (c) => `EAR avg ${c.medians.earAvg.toFixed(3)} (IQR ${c.iqrs.earAvg.toFixed(3)})`,
  },
  {
    id: 'eyesSquint',
    title: 'Eyes Slightly Open / Squint',
    instruction: 'Slightly narrow or squint your eyes as if drowsy, then click Capture.',
    summary: (c) => `EAR avg ${c.medians.earAvg.toFixed(3)}`,
  },
  {
    id: 'eyesClosed',
    title: 'Eyes Closed',
    instruction: 'Gently close both eyes during the capture window.',
    summary: (c) => `EAR avg ${c.medians.earAvg.toFixed(3)} • Blink ${c.medians.blinkL.toFixed(2)}`,
  },
];

const MOUTH_POSES: PoseCardMeta[] = [
  {
    id: 'mouthNeutral',
    title: 'Mouth Neutral / Closed',
    instruction: 'Keep your mouth relaxed and closed, then click Capture.',
    summary: (c) => `MAR ${c.medians.mar.toFixed(2)} • jaw ${c.medians.jawOpen.toFixed(2)}`,
  },
  {
    id: 'mouthEarlyYawn',
    title: 'Slight / Early Yawn',
    instruction: 'Open your mouth moderately as a yawn begins, then click Capture.',
    summary: (c) => `MAR ${c.medians.mar.toFixed(2)} • jaw ${c.medians.jawOpen.toFixed(2)}`,
  },
  {
    id: 'mouthFullYawn',
    title: 'Full Normal Yawn',
    instruction: 'Open your mouth wide like a full yawn, then click Capture.',
    summary: (c) => `MAR ${c.medians.mar.toFixed(2)} • jaw ${c.medians.jawOpen.toFixed(2)}`,
  },
  {
    id: 'mouthHandYawn',
    title: 'Yawn With Hand Over Mouth',
    instruction: 'Hold your hand over your mouth as if yawning, then click Capture.',
    requiresHand: true,
    summary: (c) =>
      `Hand-Mouth ${Math.round(c.medians.handMouthOverlap * 100)}% • EAR ${c.medians.earAvg.toFixed(2)}`,
  },
];

const POSTURE_POSES: PoseCardMeta[] = [
  {
    id: 'neutralPose',
    title: 'Neutral Driving Pose',
    instruction: 'Sit in your normal forward-looking driving posture, then click Capture.',
    summary: (c) => `Yaw ${c.medians.yaw.toFixed(1)}° • Pitch ${c.medians.pitch.toFixed(1)}°`,
  },
  {
    id: 'phoneOnEar',
    title: 'Phone on Ear',
    instruction: 'Hold your hand/phone up to your ear as if on a call, then click Capture.',
    requiresHand: true,
    summary: (c) => `Ear overlap ${Math.round(c.medians.handEarOverlap * 100)}%`,
  },
  {
    id: 'lookingDownPhone',
    title: 'Looking Down (Phone in Hand)',
    instruction: 'Look down toward the lower cabin as if checking a phone, then click Capture.',
    summary: (c) => `Pitch ${c.medians.pitch.toFixed(1)}°`,
  },
];

export const PoseTrainingStudio: React.FC<PoseTrainingStudioProps> = ({
  profile,
  latestFeatureRef,
  onUpdateProfile,
}) => {
  const [category, setCategory] = useState<StudioCategory>('eyes');
  const [editGlassesKey, setEditGlassesKey] = useState<GlassesProfileKey>(profile.activeGlassesMode);
  const [capturingPose, setCapturingPose] = useState<AnyPoseId | null>(null);
  const [countdown, setCountdown] = useState<number>(0);
  const [capturedCount, setCapturedCount] = useState<number>(0);
  const captureTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (captureTimerRef.current !== null) clearInterval(captureTimerRef.current);
    };
  }, []);

  const saveCentroid = (poseId: AnyPoseId, centroid: PoseCentroid | undefined) => {
    const next: PersonalPoseProfile = structuredClone(profile);

    if (poseId === 'eyesOpen' || poseId === 'eyesSquint' || poseId === 'eyesClosed') {
      const branch = next.eyes[editGlassesKey];
      if (centroid) branch[poseId as EyesPoseId] = centroid;
      else delete branch[poseId as EyesPoseId];
      branch.derived = deriveEyesThresholds(branch);
    } else if (
      poseId === 'mouthNeutral' ||
      poseId === 'mouthEarlyYawn' ||
      poseId === 'mouthFullYawn' ||
      poseId === 'mouthHandYawn'
    ) {
      if (centroid) next.mouth[poseId as MouthPoseId] = centroid;
      else delete next.mouth[poseId as MouthPoseId];
      next.mouth.derived = deriveMouthThresholds(next.mouth);
    } else {
      if (centroid) next.posture[poseId as PosturePoseId] = centroid;
      else delete next.posture[poseId as PosturePoseId];
      next.posture.derived = derivePostureThresholds(next.posture);
    }

    onUpdateProfile(next);
  };

  const startCapture = (pose: PoseCardMeta) => {
    if (captureTimerRef.current !== null) {
      clearInterval(captureTimerRef.current);
      captureTimerRef.current = null;
    }

    setCapturingPose(pose.id);
    setCapturedCount(0);
    setCountdown(3);
    webAudioSynth.playChime(0.45);

    let cd = 3;
    const samples: PoseFeatureVector[] = [];

    captureTimerRef.current = window.setInterval(() => {
      if (cd > 0) {
        cd -= 1;
        setCountdown(cd);
        if (cd > 0) webAudioSynth.playChime(0.35);
        else webAudioSynth.playChime(0.75);
        return;
      }

      const snap = latestFeatureRef.current;
      if (!snap || !snap.faceDetected) return;
      if (pose.requiresHand && snap.vector.handDetected < 0.5) return;

      samples.push({ ...snap.vector });
      setCapturedCount(samples.length);

      if (samples.length >= 10) {
        if (captureTimerRef.current !== null) {
          clearInterval(captureTimerRef.current);
          captureTimerRef.current = null;
        }
        const centroid = computeFeatureCentroid(samples);
        saveCentroid(pose.id, centroid);
        setCapturingPose(null);
        webAudioSynth.playChime(0.8);
      }
    }, 100);
  };

  // Fix countdown timing: 3s countdown should tick every ~800ms, then sample every ~80ms.
  // Let's keep startCapture crisp with setTimeout for 3..2..1 and setInterval for 10 frames!
  const startCaptureClean = (pose: PoseCardMeta) => {
    if (captureTimerRef.current !== null) {
      clearInterval(captureTimerRef.current);
      captureTimerRef.current = null;
    }
    setCapturingPose(pose.id);
    setCapturedCount(0);
    setCountdown(3);
    webAudioSynth.playChime(0.4);

    let ticks = 0;
    const samples: PoseFeatureVector[] = [];

    captureTimerRef.current = window.setInterval(() => {
      ticks += 1;
      // 100ms per tick -> 30 ticks = 3s countdown
      if (ticks <= 30) {
        const rem = Math.ceil((30 - ticks) / 10);
        if (ticks === 10 || ticks === 20) webAudioSynth.playChime(0.4);
        if (ticks === 30) webAudioSynth.playChime(0.75);
        setCountdown(rem);
        return;
      }

      const snap = latestFeatureRef.current;
      if (!snap || !snap.faceDetected) return;
      if (pose.requiresHand && snap.vector.handDetected < 0.5) return;

      samples.push({ ...snap.vector });
      setCapturedCount(samples.length);

      if (samples.length >= 10) {
        if (captureTimerRef.current !== null) {
          clearInterval(captureTimerRef.current);
          captureTimerRef.current = null;
        }
        saveCentroid(pose.id, computeFeatureCentroid(samples));
        setCapturingPose(null);
        webAudioSynth.playChime(0.85);
      }
    }, 100);
  };

  // Prevent unused warning on helper
  void startCapture;

  const getCentroid = (poseId: AnyPoseId): PoseCentroid | undefined => {
    if (poseId === 'eyesOpen' || poseId === 'eyesSquint' || poseId === 'eyesClosed') {
      return profile.eyes[editGlassesKey][poseId];
    }
    if (
      poseId === 'mouthNeutral' ||
      poseId === 'mouthEarlyYawn' ||
      poseId === 'mouthFullYawn' ||
      poseId === 'mouthHandYawn'
    ) {
      return profile.mouth[poseId];
    }
    return profile.posture[poseId];
  };

  const activeEyesBranch = profile.eyes[editGlassesKey];
  const poses =
    category === 'eyes' ? EYES_POSES : category === 'mouth' ? MOUTH_POSES : POSTURE_POSES;

  return (
    <div className="cockpit-card p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-cockpit-text">
            Modular Pose Training Studio (10-Frame Centroids)
          </h3>
          <p className="text-[11px] text-cockpit-muted">
            Zero-latency numerical centroids only — zero images stored (0 B saved).
          </p>
        </div>

        <button
          type="button"
          onClick={() => onUpdateProfile(createEmptyPoseProfile())}
          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cockpit-bg border border-cockpit-border hover:border-cockpit-coral/60 text-xs text-cockpit-muted hover:text-cockpit-coral transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset All Profiles</span>
        </button>
      </div>

      {/* Category Tabs */}
      <div className="grid grid-cols-3 gap-1.5 text-xs">
        <button
          type="button"
          onClick={() => setCategory('eyes')}
          className={`flex items-center justify-center gap-1.5 py-2 rounded-xl border font-medium ${
            category === 'eyes'
              ? 'bg-cockpit-cyan/20 border-cockpit-cyan text-cockpit-cyan'
              : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted hover:text-cockpit-text'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span>Eyes</span>
        </button>
        <button
          type="button"
          onClick={() => setCategory('mouth')}
          className={`flex items-center justify-center gap-1.5 py-2 rounded-xl border font-medium ${
            category === 'mouth'
              ? 'bg-cockpit-amber/20 border-cockpit-amber text-cockpit-amber'
              : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted hover:text-cockpit-text'
          }`}
        >
          <Smile className="w-3.5 h-3.5" />
          <span>Mouth &amp; Yawn</span>
        </button>
        <button
          type="button"
          onClick={() => setCategory('posture')}
          className={`flex items-center justify-center gap-1.5 py-2 rounded-xl border font-medium ${
            category === 'posture'
              ? 'bg-cockpit-emerald/20 border-cockpit-emerald text-cockpit-emerald'
              : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted hover:text-cockpit-text'
          }`}
        >
          <PhoneCall className="w-3.5 h-3.5" />
          <span>Phone &amp; Posture</span>
        </button>
      </div>

      {/* Glasses Profile Selector (in Eyes tab) */}
      {category === 'eyes' && (
        <div className="p-3 rounded-xl bg-cockpit-bg/75 border border-cockpit-border space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-medium text-cockpit-text">
              <Glasses className="w-4 h-4 text-cockpit-cyan" />
              <span>Editing Profile:</span>
            </span>
            <div className="flex gap-1.5">
              {(['withGlasses', 'withoutGlasses'] as GlassesProfileKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setEditGlassesKey(key)}
                  className={`px-2.5 py-1 rounded-lg border font-medium ${
                    editGlassesKey === key
                      ? 'bg-cockpit-cyan/20 border-cockpit-cyan text-cockpit-cyan'
                      : 'bg-cockpit-card border-cockpit-border text-cockpit-muted'
                  }`}
                >
                  {key === 'withGlasses' ? 'With Glasses' : 'Without Glasses'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-cockpit-border/60">
            <span className="text-[11px] text-cockpit-muted">
              Active Glasses Mode (synced to /):{' '}
              <span className="font-mono text-cockpit-cyan">
                {profile.activeGlassesMode === 'withGlasses' ? 'With Glasses' : 'Without Glasses'}
              </span>
            </span>
            <button
              type="button"
              onClick={() =>
                onUpdateProfile({
                  ...profile,
                  activeGlassesMode:
                    profile.activeGlassesMode === 'withGlasses' ? 'withoutGlasses' : 'withGlasses',
                })
              }
              className="px-2 py-0.5 rounded bg-cockpit-emerald/15 border border-cockpit-emerald/40 text-cockpit-emerald text-[11px] font-medium"
            >
              Switch Active Mode
            </button>
          </div>

          {activeEyesBranch.derived.eyeClosedThreshold !== undefined && (
            <div className="text-[11px] font-mono text-cockpit-muted">
              Derived closed ratio:{' '}
              <span className="text-cockpit-cyan">
                {activeEyesBranch.derived.eyeClosedThreshold.toFixed(2)}
              </span>{' '}
              • Squint:{' '}
              <span className="text-cockpit-amber">
                {activeEyesBranch.derived.eyeSquintThreshold?.toFixed(2)}
              </span>{' '}
              • Contrast:{' '}
              <span
                className={
                  activeEyesBranch.derived.contrastQuality === 'good'
                    ? 'text-cockpit-emerald'
                    : 'text-cockpit-amber'
                }
              >
                {activeEyesBranch.derived.contrastQuality === 'good'
                  ? 'Good separation'
                  : 'Low contrast'}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Pose Cards */}
      <div className="space-y-2.5">
        {poses.map((pose) => {
          const centroid = getCentroid(pose.id);
          const isCapturing = capturingPose === pose.id;
          return (
            <div
              key={pose.id}
              className="p-3 rounded-xl bg-cockpit-bg/70 border border-cockpit-border space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-cockpit-text">
                    {centroid ? (
                      <CheckCircle2 className="w-4 h-4 text-cockpit-emerald shrink-0" />
                    ) : (
                      <Circle className="w-4 h-4 text-cockpit-muted shrink-0" />
                    )}
                    <span>{pose.title}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                        centroid
                          ? 'bg-cockpit-emerald/15 text-cockpit-emerald'
                          : 'bg-white/5 text-cockpit-muted'
                      }`}
                    >
                      {centroid ? `Trained (${centroid.sampleCount} frames)` : 'Not Trained'}
                    </span>
                  </div>
                  <p className="text-[11px] text-cockpit-muted mt-0.5">{pose.instruction}</p>
                  {centroid && (
                    <p className="text-[11px] font-mono text-cockpit-cyan mt-0.5">
                      {pose.summary(centroid)}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={capturingPose !== null}
                    onClick={() => startCaptureClean(pose)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cockpit-cyan/15 border border-cockpit-cyan/50 text-cockpit-cyan hover:bg-cockpit-cyan/25 text-xs font-semibold disabled:opacity-50"
                  >
                    <Play className="w-3 h-3" />
                    <span>
                      {isCapturing
                        ? countdown > 0
                          ? `Ready ${countdown}...`
                          : `${capturedCount}/10`
                        : 'Capture 10 Frames'}
                    </span>
                  </button>
                  {centroid && (
                    <button
                      type="button"
                      onClick={() => saveCentroid(pose.id, undefined)}
                      className="p-1.5 rounded-lg bg-cockpit-card border border-cockpit-border text-cockpit-muted hover:text-cockpit-coral"
                      title="Reset pose"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
