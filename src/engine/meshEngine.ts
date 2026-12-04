import type { MeshHazard, MeshSlice, MqttLogEntry } from '../types/edge';

export interface IncomingHazardPing {
  type: MeshHazard['type'];
  distanceM: number;
  token: string;
  gridCell: string;
  timestamp: number;
}

const CORROBORATION_DISTANCE_WINDOW_M = 150;
const CORROBORATION_TIME_WINDOW_MS = 60_000;

/**
 * Pure multi-car corroboration (anti-spoofing) engine:
 * - 1st car ping creates an UNVERIFIED (1/2) entry (not broadcast fleet-wide).
 * - 2nd independent vehicle token within 150 m & 60 s promotes to VERIFIED (500 m Broadcast).
 */
export function ingestHazardPing(
  hazards: readonly MeshHazard[],
  ping: IncomingHazardPing,
): { hazards: MeshHazard[]; promoted: boolean; duplicateToken: boolean } {
  const existingIdx = hazards.findIndex(
    (h) =>
      h.type === ping.type &&
      Math.abs(h.distanceM - ping.distanceM) <= CORROBORATION_DISTANCE_WINDOW_M &&
      ping.timestamp - h.createdAt <= CORROBORATION_TIME_WINDOW_MS,
  );

  if (existingIdx === -1) {
    const newHazard: MeshHazard = {
      id: `haz-${ping.timestamp}-${Math.random().toString(36).slice(2, 6)}`,
      type: ping.type,
      distanceM: Math.round(ping.distanceM),
      corroborations: 1,
      tokens: [ping.token],
      status: 'UNVERIFIED',
      gridCell: ping.gridCell,
      ttlSec: 120,
      createdAt: ping.timestamp,
    };
    return {
      hazards: [newHazard, ...hazards],
      promoted: false,
      duplicateToken: false,
    };
  }

  const target = hazards[existingIdx]!;
  if (target.tokens.includes(ping.token)) {
    return { hazards: [...hazards], promoted: false, duplicateToken: true };
  }

  const nextTokens = [...target.tokens, ping.token];
  const nextCount = nextTokens.length;
  const wasVerified = target.status === 'VERIFIED';
  const updated: MeshHazard = {
    ...target,
    tokens: nextTokens,
    corroborations: nextCount,
    status: nextCount >= 2 ? 'VERIFIED' : 'UNVERIFIED',
  };

  const nextList = [...hazards];
  nextList[existingIdx] = updated;
  return {
    hazards: nextList,
    promoted: !wasVerified && updated.status === 'VERIFIED',
    duplicateToken: false,
  };
}

export function queueOrPublishPing(
  isOnline: boolean,
  hazards: readonly MeshHazard[],
  queued: MeshSlice['queuedMessages'],
  ping: IncomingHazardPing,
): {
  hazards: MeshHazard[];
  queuedMessages: MeshSlice['queuedMessages'];
  mqttEntry: MqttLogEntry;
  promoted: boolean;
} {
  const topic = `suzuki/v2v/${ping.gridCell}/hazard`;
  if (!isOnline) {
    const qItem = {
      id: `q-${ping.timestamp}-${Math.random().toString(36).slice(2, 6)}`,
      topic,
      hazardType: ping.type,
      distanceM: ping.distanceM,
      token: ping.token,
      gridCell: ping.gridCell,
      createdAt: ping.timestamp,
    };
    const mqttEntry: MqttLogEntry = {
      id: `mqtt-${ping.timestamp}`,
      timestamp: ping.timestamp,
      topic,
      status: 'QUEUED_OFFLINE',
      payload: {
        gridCell: ping.gridCell,
        hazardType: ping.type,
        corroborations: 1,
        ttlSec: 120,
        videoSaved: false,
      },
    };
    return {
      hazards: [...hazards],
      queuedMessages: [qItem, ...queued],
      mqttEntry,
      promoted: false,
    };
  }

  const res = ingestHazardPing(hazards, ping);
  const matching = res.hazards[0];
  const mqttEntry: MqttLogEntry = {
    id: `mqtt-${ping.timestamp}`,
    timestamp: ping.timestamp,
    topic,
    status: res.promoted || (matching?.status === 'VERIFIED') ? 'PUBLISHED' : 'BLOCKED_SPOOF',
    payload: {
      gridCell: ping.gridCell,
      hazardType: ping.type,
      corroborations: matching?.corroborations ?? 1,
      ttlSec: 120,
      videoSaved: false,
    },
  };
  return {
    hazards: res.hazards,
    queuedMessages: [...queued],
    mqttEntry,
    promoted: res.promoted,
  };
}

export function flushQueuedPings(
  hazards: readonly MeshHazard[],
  queued: MeshSlice['queuedMessages'],
  nowMs = Date.now(),
): { hazards: MeshHazard[]; flushedCount: number; mqttEntries: MqttLogEntry[] } {
  let nextHazards = [...hazards];
  const mqttEntries: MqttLogEntry[] = [];

  for (const item of queued) {
    const res = ingestHazardPing(nextHazards, {
      type: item.hazardType,
      distanceM: item.distanceM,
      token: item.token,
      gridCell: item.gridCell,
      timestamp: nowMs,
    });
    nextHazards = res.hazards;
    mqttEntries.push({
      id: `mqtt-flush-${item.id}`,
      timestamp: nowMs,
      topic: item.topic,
      status: 'FLUSHED',
      payload: {
        gridCell: item.gridCell,
        hazardType: item.hazardType,
        corroborations: res.hazards[0]?.corroborations ?? 1,
        ttlSec: 120,
        videoSaved: false,
      },
    });
  }

  return {
    hazards: nextHazards,
    flushedCount: queued.length,
    mqttEntries,
  };
}

export function computeAdaptiveSignalMode(
  approachingCount: number,
): 'NORMAL_30S' | 'ADAPTIVE_50S' {
  return approachingCount >= 4 ? 'ADAPTIVE_50S' : 'NORMAL_30S';
}
