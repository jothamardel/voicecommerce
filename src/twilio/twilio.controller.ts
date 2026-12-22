import { All, Controller, ForbiddenException, Header, HttpCode, Logger, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import twilio from 'twilio';
import { CallRegistry } from '../calls/call-registry.service';
import { EVENT_TYPE, parseMode } from '../common/constants';
import { appConfig } from '../config';
import { EventsService } from '../prisma/events.service';
import { VoiceAgentService } from './voice-agent.service';
import { buildWelcomeGreeting } from './voice-prompts';

const TERMINAL_CALL_STATUSES = new Set(['completed', 'busy', 'failed', 'no-answer', 'canceled']);

@Controller('twiml')
export class TwilioController {
  private readonly logger = new Logger(TwilioController.name);

  constructor(
    private readonly agent: VoiceAgentService,
    private readonly registry: CallRegistry,
    private readonly events: EventsService,
  ) {}

  /**
   * Returns Twilio Conversation Relay TwiML for both inbound and outbound calls.
   * Supports GET and POST (Twilio lets you configure either webhook method).
   */
  @All()
  @HttpCode(200)
  @Header('Content-Type', 'text/xml; charset=utf-8')
  async twiml(@Req() req: Request): Promise<string> {
    this.verifySignatureIfEnabled(req);

    const mode = parseMode(req.query.mode);
    const orderId = queryStr(req.query.orderId);
    const listingId = queryStr(req.query.listingId);
    const driverId = queryStr(req.query.driverId);
    const body = (req.body ?? {}) as Record<string, string>;
    const callerPhone = (mode === 'inbound' ? body.From : body.To) || appConfig.demoTargetPhone();

    const ctx = await this.agent.loadContext({ mode, callerPhone, orderId, listingId, driverId });
    const greeting = buildWelcomeGreeting(ctx);
    const wsUrl = this.buildWsUrl(req, { mode, orderId, listingId, driverId });

    this.logger.log(`TwiML ${req.method} mode=${mode} callSid=${body.CallSid ?? 'n/a'} ws=${wsUrl}`);

    const voice = appConfig.voice();
    const attrs: Record<string, string | undefined> = {
      url: wsUrl,
      welcomeGreeting: greeting,
      language: voice.language,
      ttsProvider: voice.ttsProvider,
      voice: voice.voice,
      transcriptionProvider: voice.transcriptionProvider,
      dtmfDetection: 'true',
      interruptible: 'any',
    };

    const params: Record<string, string | undefined> = { mode, orderId, listingId, driverId, callerPhone };
    const attrXml = Object.entries(attrs)
      .filter(([, v]) => Boolean(v))
      .map(([k, v]) => `${k}="${escapeXml(v!)}"`)
      .join(' ');
    const paramXml = Object.entries(params)
      .filter(([, v]) => Boolean(v))
      .map(([k, v]) => `      <Parameter name="${escapeXml(k)}" value="${escapeXml(v!)}" />`)
      .join('\n');

    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<Response>',
      '  <Connect>',
      `    <ConversationRelay ${attrXml}>`,
      paramXml,
      '    </ConversationRelay>',
      '  </Connect>',
      '</Response>',
    ]
      .filter(Boolean)
      .join('\n');
  }

  /** Twilio outbound status callback — keeps the live Active Calls badge accurate. */
  @Post('status')
  @HttpCode(204)
  async statusCallback(@Req() req: Request): Promise<void> {
    this.verifySignatureIfEnabled(req);

    const body = (req.body ?? {}) as Record<string, string>;
    const callSid = body.CallSid;
    const status = (body.CallStatus || '').toLowerCase();
    if (!callSid || !status) return;

    const existing = this.registry.get(callSid);
    if (status === 'ringing' || status === 'in-progress') {
      this.registry.upsert(callSid, { mode: existing?.mode ?? parseMode(req.query.mode), status });
    } else if (TERMINAL_CALL_STATUSES.has(status)) {
      this.registry.remove(callSid);
      if (status !== 'completed') {
        await this.events.log(
          EVENT_TYPE.CALL_OUTBOUND,
          `${existing?.label ?? 'Outbound call'} ended: ${status}`,
          { callSid, status },
        );
      }
    }
  }

  private buildWsUrl(req: Request, params: Record<string, string | undefined>): string {
    const publicBase = appConfig.publicBaseUrl();
    const base = publicBase
      ? publicBase.replace(/^http/i, 'ws')
      : `${(req.headers['x-forwarded-proto'] || req.protocol) === 'https' ? 'wss' : 'ws'}://${req.headers['x-forwarded-host'] || req.headers.host || `localhost:${appConfig.port()}`}`;
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => Boolean(v)) as Array<[string, string]>,
    ).toString();
    return qs ? `${base}/ws?${qs}` : `${base}/ws`;
  }

  private verifySignatureIfEnabled(req: Request): void {
    if (!appConfig.validateSignature()) return;
    const authToken = appConfig.twilio().authToken!;
    const signature = req.header('x-twilio-signature') ?? '';
    const publicBase = appConfig.publicBaseUrl();
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol).split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    const fullUrl = publicBase ? `${publicBase}${req.originalUrl}` : `${proto}://${host}${req.originalUrl}`;
    const postParams = req.method === 'POST' ? ((req.body ?? {}) as Record<string, string>) : {};

    const ok = twilio.validateRequest(authToken, signature, fullUrl, postParams);
    if (!ok) {
      this.logger.warn(`Rejected invalid Twilio signature on ${req.method} ${req.originalUrl}`);
      throw new ForbiddenException('Invalid Twilio signature');
    }
  }
}

const queryStr = (v: unknown): string | undefined => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s || undefined;
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

