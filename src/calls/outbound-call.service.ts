import { Injectable, Logger } from '@nestjs/common';
import twilio from 'twilio';
import { CallMode, EVENT_TYPE } from '../common/constants';
import { maskPhone } from '../common/format';
import { appConfig } from '../config';
import { EventsService } from '../prisma/events.service';
import { CallRegistry } from './call-registry.service';

export interface CallTarget {
  orderId?: string;
  listingId?: string;
  driverId?: string;
}

export interface PlaceCallInput {
  to: string;
  mode: CallMode;
  label: string;
  target: CallTarget;
}

export interface PlaceCallResult {
  ok: boolean;
  simulated: boolean;
  mode: CallMode;
  target: CallTarget;
  callSid?: string;
  error?: string;
  reason?: string;
}

type TwilioClient = ReturnType<typeof twilio>;

/**
 * Places outbound Twilio calls that land on /twiml?mode=... (Conversation Relay).
 * Without Twilio credentials it degrades to "simulation mode": the call is logged and
 * the UI offers the in-browser Voice Agent Simulator for the same mode + target.
 */
@Injectable()
export class OutboundCallService {
  private readonly logger = new Logger(OutboundCallService.name);
  private client?: TwilioClient;
  private clientKey?: string;

  constructor(
    private readonly events: EventsService,
    private readonly registry: CallRegistry,
  ) {}

  async placeCall(input: PlaceCallInput): Promise<PlaceCallResult> {
    const { to, mode, label, target } = input;
    const base: Omit<PlaceCallResult, 'ok' | 'simulated'> = { mode, target };
    const missing = appConfig.missingTwilioConfig();

    if (missing.length > 0) {
      const reason = `Simulation mode (missing ${missing.join(', ')})`;
      await this.events.log(EVENT_TYPE.CALL_OUTBOUND, `Simulated ${label} → ${maskPhone(to)}`, {
        simulated: true,
        mode,
        ...target,
        reason,
      });
      return { ...base, ok: true, simulated: true, reason };
    }

    const publicBase = appConfig.publicBaseUrl()!;
    const query = new URLSearchParams({ mode, ...definedEntries(target) }).toString();
    try {
      const call = await this.getClient().calls.create({
        to,
        from: appConfig.twilio().phoneNumber!,
        url: `${publicBase}/twiml?${query}`,
        method: 'POST',
        statusCallback: `${publicBase}/twiml/status?${query}`,
        statusCallbackMethod: 'POST',
        statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
      });
      this.registry.upsert(call.sid, { mode, label, status: 'dialing', source: 'twilio', ...target });
      await this.events.log(EVENT_TYPE.CALL_OUTBOUND, `Dialing · ${label} (${maskPhone(to)})`, {
        callSid: call.sid,
        mode,
        ...target,
      });
      return { ...base, ok: true, simulated: false, callSid: call.sid };
    } catch (err) {
      const message = (err as Error).message;
      this.logger.error(`Outbound call failed: ${message}`);
      await this.events.log(EVENT_TYPE.CALL_OUTBOUND, `Call failed · ${label}: ${message}`, {
        mode,
        ...target,
        error: message,
      });
      return { ...base, ok: false, simulated: false, error: message };
    }
  }

  private getClient(): TwilioClient {
    const { accountSid, authToken } = appConfig.twilio();
    const key = `${accountSid}:${authToken}`;
    if (!this.client || this.clientKey !== key) {
      this.client = twilio(accountSid, authToken);
      this.clientKey = key;
    }
    return this.client;
  }
}

function definedEntries(obj: object): Record<string, string> {
  return Object.fromEntries(
    Object.entries(obj)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => [k, String(v)]),
  );
}

