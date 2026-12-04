import type { ActiveCabinAlert, DriverState, EdgeEvent } from '../types/edge';

export interface EdgeEventBusMap {
  'dms:alert': ActiveCabinAlert;
  'dms:state-change': { from: DriverState; to: DriverState; timestamp: number };
  'dms:yawn': { durationSec: number; timestamp: number };
  'system:network-change': { isOnline: boolean; timestamp: number };
  'system:event-logged': EdgeEvent;
  // Module 2 & Module 3 events
  'road:ttc-warning': { ttcSeconds: number; label: string };
  'road:stalled-vehicle': { distanceM: number; gridCell: string; timestamp: number };
  'mesh:hazard-received': { id: string; type: string; distanceM: number };
}

type Handler<T> = (payload: T) => void;

class TypedEventBus {
  private listeners = new Map<keyof EdgeEventBusMap, Set<Handler<never>>>();

  on<K extends keyof EdgeEventBusMap>(
    event: K,
    handler: Handler<EdgeEventBusMap[K]>,
  ): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler as Handler<never>);
    return () => {
      set?.delete(handler as Handler<never>);
    };
  }

  emit<K extends keyof EdgeEventBusMap>(event: K, payload: EdgeEventBusMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    set.forEach((handler) => {
      (handler as Handler<EdgeEventBusMap[K]>)(payload);
    });
  }
}

export const eventBus = new TypedEventBus();
