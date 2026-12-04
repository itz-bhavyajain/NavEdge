import { describe, expect, it } from 'vitest';
import {
  computeAdaptiveSignalMode,
  flushQueuedPings,
  ingestHazardPing,
  queueOrPublishPing,
} from '../meshEngine';

describe('V2V/V2I Mesh Anti-Spoofing & Offline Queue Engine', () => {
  it('keeps a 1-car spoof ping UNVERIFIED and blocks fleet broadcast', () => {
    const res = ingestHazardPing([], {
      type: 'Waterlogging',
      distanceM: 320,
      token: 'VEH-SPOOF-99',
      gridCell: 'MUM-POWAI-G14',
      timestamp: 1000,
    });
    expect(res.promoted).toBe(false);
    expect(res.hazards[0]?.status).toBe('UNVERIFIED');
    expect(res.hazards[0]?.corroborations).toBe(1);
  });

  it('rejects duplicate token from the same car as non-corroborating', () => {
    const first = ingestHazardPing([], {
      type: 'Stalled Vehicle',
      distanceM: 250,
      token: 'VEH-A',
      gridCell: 'MUM-POWAI-G14',
      timestamp: 1000,
    });
    const second = ingestHazardPing(first.hazards, {
      type: 'Stalled Vehicle',
      distanceM: 260,
      token: 'VEH-A',
      gridCell: 'MUM-POWAI-G14',
      timestamp: 5000,
    });
    expect(second.duplicateToken).toBe(true);
    expect(second.promoted).toBe(false);
    expect(second.hazards[0]?.status).toBe('UNVERIFIED');
  });

  it('promotes hazard to VERIFIED on 2nd independent car within 150 m and 60 s', () => {
    const first = ingestHazardPing([], {
      type: 'Stalled Vehicle',
      distanceM: 250,
      token: 'VEH-A',
      gridCell: 'MUM-POWAI-G14',
      timestamp: 1000,
    });
    const second = ingestHazardPing(first.hazards, {
      type: 'Stalled Vehicle',
      distanceM: 290,
      token: 'VEH-B',
      gridCell: 'MUM-POWAI-G14',
      timestamp: 15000,
    });
    expect(second.promoted).toBe(true);
    expect(second.hazards[0]?.status).toBe('VERIFIED');
    expect(second.hazards[0]?.corroborations).toBe(2);
  });

  it('queues pings offline and flushes them on reconnect', () => {
    const offline = queueOrPublishPing(false, [], [], {
      type: 'Stalled Vehicle',
      distanceM: 180,
      token: 'EGO-SWIFT-01',
      gridCell: 'MUM-POWAI-G14',
      timestamp: 2000,
    });
    expect(offline.queuedMessages).toHaveLength(1);
    expect(offline.mqttEntry.status).toBe('QUEUED_OFFLINE');
    expect(offline.hazards).toHaveLength(0);

    const flushed = flushQueuedPings(offline.hazards, offline.queuedMessages, 3000);
    expect(flushed.flushedCount).toBe(1);
    expect(flushed.mqttEntries[0]?.status).toBe('FLUSHED');
    expect(flushed.hazards).toHaveLength(1);
  });

  it('switches B2G adaptive signal mode to ADAPTIVE_50S when >= 4 vehicles approach', () => {
    expect(computeAdaptiveSignalMode(3)).toBe('NORMAL_30S');
    expect(computeAdaptiveSignalMode(4)).toBe('ADAPTIVE_50S');
  });
});
