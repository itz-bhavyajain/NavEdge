import type { EdgeSettings, MeshHazard, VehicleSlice } from '../types/edge';
import {
  createEmptyPoseProfile,
  type PersonalPoseProfile,
} from '../vision/poseProfile';

export const SHARED_CONFIG_STORAGE_KEY = 'navedge_shared_config_v1';
export const POSE_PROFILE_STORAGE_KEY = 'navedge_pose_profile_v1';
export const SYNC_CHANNEL_NAME = 'navedge_live_sync';

export interface RoadSyncConfig {
  imuFilterEnabled: boolean;
  ttcWarningThresholdSec: number;
  overspeedLimitKmh: number;
  duskSim: boolean;
}

export interface MeshSyncConfig {
  hazards: MeshHazard[];
  spoofsBlocked: number;
}

export interface SharedSyncPayload {
  type: 'CONFIG_SYNC';
  updatedAt: number;
  source: 'admin' | 'driver';
  settings?: Partial<EdgeSettings>;
  vehicle?: Partial<VehicleSlice>;
  isOnline?: boolean;
  poseProfile?: PersonalPoseProfile;
  roadConfig?: Partial<RoadSyncConfig>;
  meshState?: Partial<MeshSyncConfig>;
}

export function loadSharedConfig(): Partial<SharedSyncPayload> | null {
  try {
    const raw = localStorage.getItem(SHARED_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<SharedSyncPayload>;
  } catch {
    return null;
  }
}

export function loadPoseProfile(): PersonalPoseProfile {
  try {
    const raw = localStorage.getItem(POSE_PROFILE_STORAGE_KEY);
    if (!raw) return createEmptyPoseProfile();
    const parsed = JSON.parse(raw) as PersonalPoseProfile;
    if (parsed && parsed.version === 1) return parsed;
    return createEmptyPoseProfile();
  } catch {
    return createEmptyPoseProfile();
  }
}

export function savePoseProfile(profile: PersonalPoseProfile): void {
  try {
    localStorage.setItem(POSE_PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Pure merge helper for incoming sync payloads from /admin <-> /.
 */
export function mergeSharedConfig(
  currentSettings: EdgeSettings,
  currentVehicle: VehicleSlice,
  incoming: Partial<SharedSyncPayload>,
): { settings: EdgeSettings; vehicle: VehicleSlice; isOnline?: boolean } {
  const nextSettings: EdgeSettings = incoming.settings
    ? { ...currentSettings, ...incoming.settings }
    : currentSettings;
  const nextVehicle: VehicleSlice = incoming.vehicle
    ? { ...currentVehicle, ...incoming.vehicle }
    : currentVehicle;
  return {
    settings: nextSettings,
    vehicle: nextVehicle,
    isOnline: incoming.isOnline,
  };
}

let sharedChannel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!sharedChannel) {
    sharedChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
  }
  return sharedChannel;
}

/**
 * Persists config to localStorage and broadcasts immediately via BroadcastChannel.
 */
export function publishSharedConfig(payload: Omit<SharedSyncPayload, 'type' | 'updatedAt'>): number {
  const full: SharedSyncPayload = {
    type: 'CONFIG_SYNC',
    updatedAt: Date.now(),
    ...payload,
  };

  try {
    const existing = loadSharedConfig() ?? {};
    const merged: SharedSyncPayload = {
      type: 'CONFIG_SYNC',
      updatedAt: full.updatedAt,
      source: full.source,
      settings: { ...(existing.settings ?? {}), ...(full.settings ?? {}) },
      vehicle: { ...(existing.vehicle ?? {}), ...(full.vehicle ?? {}) },
      isOnline: full.isOnline ?? existing.isOnline,
      poseProfile: full.poseProfile ?? existing.poseProfile,
      roadConfig: full.roadConfig
        ? { ...(existing.roadConfig ?? {}), ...full.roadConfig }
        : existing.roadConfig,
      meshState: full.meshState ?? existing.meshState,
    };
    localStorage.setItem(SHARED_CONFIG_STORAGE_KEY, JSON.stringify(merged));
    if (full.poseProfile) {
      savePoseProfile(full.poseProfile);
    }
  } catch {
    // ignore
  }

  try {
    getChannel()?.postMessage(full);
  } catch {
    // ignore
  }

  return full.updatedAt;
}

/**
 * Subscribes to both BroadcastChannel and cross-tab localStorage 'storage' events.
 */
export function subscribeSharedConfig(
  onUpdate: (payload: SharedSyncPayload) => void,
): () => void {
  const ch = getChannel();
  const onChannelMsg = (ev: MessageEvent<SharedSyncPayload>) => {
    if (ev.data && ev.data.type === 'CONFIG_SYNC') {
      onUpdate(ev.data);
    }
  };
  ch?.addEventListener('message', onChannelMsg);

  const onStorage = (ev: StorageEvent) => {
    if (ev.key === SHARED_CONFIG_STORAGE_KEY && ev.newValue) {
      try {
        const parsed = JSON.parse(ev.newValue) as SharedSyncPayload;
        if (parsed && parsed.type === 'CONFIG_SYNC') {
          onUpdate(parsed);
        }
      } catch {
        // ignore
      }
    }
    if (ev.key === POSE_PROFILE_STORAGE_KEY && ev.newValue) {
      try {
        const parsed = JSON.parse(ev.newValue) as PersonalPoseProfile;
        onUpdate({
          type: 'CONFIG_SYNC',
          updatedAt: Date.now(),
          source: 'admin',
          poseProfile: parsed,
        });
      } catch {
        // ignore
      }
    }
  };
  window.addEventListener('storage', onStorage);

  return () => {
    ch?.removeEventListener('message', onChannelMsg);
    window.removeEventListener('storage', onStorage);
  };
}
