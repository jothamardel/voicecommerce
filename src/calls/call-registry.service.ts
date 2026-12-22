import { Injectable } from '@nestjs/common';
import { CallMode } from '../common/constants';

export interface ActiveCall {
  callSid: string;
  mode: CallMode;
  source: 'twilio' | 'simulator';
  status: 'dialing' | 'ringing' | 'in-progress';
  label: string;
  orderId?: string;
  listingId?: string;
  driverId?: string;
  startedAt: string;
}

const DIAL_TIMEOUT_MS = 90_000;

/** In-memory registry of dialing + connected calls (powers "Active Calls" and the amber pulse states). */
@Injectable()
export class CallRegistry {
  private readonly calls = new Map<string, ActiveCall>();

  upsert(callSid: string, patch: Partial<ActiveCall> & Pick<ActiveCall, 'mode'>): ActiveCall {
    const existing = this.calls.get(callSid);
    const next: ActiveCall = {
      source: 'twilio',
      status: 'dialing',
      label: 'Call',
      startedAt: new Date().toISOString(),
      ...existing,
      ...stripUndefined(patch),
      mode: patch.mode,
      callSid,
    };
    this.calls.set(callSid, next);
    return next;
  }

  get(callSid: string): ActiveCall | undefined {
    return this.calls.get(callSid);
  }

  remove(callSid: string): void {
    this.calls.delete(callSid);
  }

  list(): ActiveCall[] {
    const now = Date.now();
    for (const [sid, call] of this.calls) {
      if (call.status !== 'in-progress' && now - Date.parse(call.startedAt) > DIAL_TIMEOUT_MS) {
        this.calls.delete(sid);
      }
    }
    return [...this.calls.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }
}

function stripUndefined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}

