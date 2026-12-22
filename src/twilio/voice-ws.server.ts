import { Injectable, Logger } from '@nestjs/common';
import type { IncomingMessage, Server as HttpServer } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { CallRegistry } from '../calls/call-registry.service';
import { ActionSource, CallMode, EVENT_TYPE, parseMode } from '../common/constants';
import { formatDuration, maskPhone } from '../common/format';
import { appConfig } from '../config';
import { EventsService } from '../prisma/events.service';
import { VoiceAgentService, VoiceSession } from './voice-agent.service';

interface RelayEvent {
  type: string;
  callSid?: string;
  from?: string;
  to?: string;
  customParameters?: Record<string, string>;
  voicePrompt?: string;
  last?: boolean;
  utteranceUntilInterrupt?: string;
  digit?: string;
}

/**
 * Attaches a raw `ws` WebSocketServer directly to NestJS's HTTP server on `/ws`.
 * Handles both Twilio Conversation Relay calls and the browser Voice Agent Simulator
 * through the exact same message flow (`setup`, `prompt`, `interrupt`, `dtmf`).
 */
@Injectable()
export class VoiceWsServer {
  private readonly logger = new Logger(VoiceWsServer.name);
  private wss?: WebSocketServer;

  constructor(
    private readonly agent: VoiceAgentService,
    private readonly registry: CallRegistry,
    private readonly events: EventsService,
  ) {}

  attach(server: HttpServer): void {
    this.wss = new WebSocketServer({ noServer: true });

    server.on('upgrade', (req, socket, head) => {
      const pathname = new URL(req.url || '/', 'http://localhost').pathname;
      if (pathname !== '/ws') return;
      this.wss!.handleUpgrade(req, socket, head, (ws) => {
        this.wss!.emit('connection', ws, req);
      });
    });

    this.wss.on('connection', (ws, req) => this.handleConnection(ws, req));
    this.logger.log('ConversationRelay WebSocket server mounted on /ws');
  }

  private handleConnection(ws: WebSocket, req: IncomingMessage): void {
    const query = new URL(req.url || '/ws', 'http://localhost').searchParams;
    const isSimulator = query.get('source') === 'simulator';
    const source: ActionSource = isSimulator ? 'simulator' : 'voice';

    let session: VoiceSession | null = null;
    let callSid = `SIM-${Date.now().toString(36)}`;
    let startedAt = Date.now();
    let promptBuffer = '';
    let turnQueue = Promise.resolve();

    const sendJson = (payload: object) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
    };

    const initSession = async (params: {
      sid?: string;
      mode: CallMode;
      callerPhone?: string;
      orderId?: string;
      listingId?: string;
      driverId?: string;
    }) => {
      if (params.sid) callSid = params.sid;
      startedAt = Date.now();
      session = await this.agent.createSession({
        id: callSid,
        mode: params.mode,
        source,
        callerPhone: params.callerPhone,
        orderId: params.orderId,
        listingId: params.listingId,
        driverId: params.driverId,
      });

      const label = buildCallLabel(session, isSimulator);
      this.registry.upsert(callSid, {
        mode: session.mode,
        source: isSimulator ? 'simulator' : 'twilio',
        status: 'in-progress',
        label,
        orderId: session.orderId,
        listingId: session.listingId,
        driverId: session.driverId,
      });

      if (session.mode === 'inbound') {
        await this.events.log(
          EVENT_TYPE.CALL_INBOUND,
          `${isSimulator ? 'Simulated inbound' : 'Inbound'} call connected (${maskPhone(session.callerPhone)})`,
          { callSid, mode: session.mode, source },
        );
      } else {
        await this.events.log(EVENT_TYPE.CALL_OUTBOUND, `${label} connected`, {
          callSid,
          mode: session.mode,
          orderId: session.orderId,
          listingId: session.listingId,
          source,
        });
      }

      if (isSimulator) {
        sendJson({
          type: 'meta',
          event: 'ready',
          callSid,
          mode: session.mode,
          aiLive: appConfig.aiLive(),
          aiModel: appConfig.openai().model,
          greeting: session.greeting,
        });
        sendJson({ type: 'text', token: session.greeting, last: true });
      }
    };

    ws.on('message', (raw) => {
      let msg: RelayEvent;
      try {
        msg = JSON.parse(raw.toString()) as RelayEvent;
      } catch {
        return;
      }

      turnQueue = turnQueue
        .then(async () => {
          if (msg.type === 'setup') {
            const cp = msg.customParameters ?? {};
            const mode = parseMode(cp.mode ?? query.get('mode'));
            const orderId = cp.orderId || query.get('orderId') || undefined;
            const listingId = cp.listingId || query.get('listingId') || undefined;
            const driverId = cp.driverId || query.get('driverId') || undefined;
            const callerPhone = (mode === 'inbound' ? msg.from : msg.to) || cp.callerPhone || appConfig.demoTargetPhone();
            await initSession({ sid: msg.callSid, mode, callerPhone, orderId, listingId, driverId });
            return;
          }

          // Guard against prompts arriving before explicit setup (e.g. direct ws clients).
          if (!session) {
            await initSession({
              mode: parseMode(query.get('mode')),
              orderId: query.get('orderId') || undefined,
              listingId: query.get('listingId') || undefined,
              driverId: query.get('driverId') || undefined,
            });
          }

          if (msg.type === 'interrupt') {
            this.agent.recordInterrupt(session!, msg.utteranceUntilInterrupt);
            promptBuffer = '';
            return;
          }

          if (msg.type === 'dtmf' && msg.digit) {
            const spoken = msg.digit === '1' ? 'Yes' : msg.digit === '2' ? 'No' : `Pressed ${msg.digit}`;
            const result = await this.agent.respond(session!, spoken);
            if (isSimulator) {
              for (const t of result.toolsExecuted) sendJson({ type: 'meta', event: 'tool', tool: t });
            }
            sendJson({ type: 'text', token: result.reply, last: true });
            return;
          }

          if (msg.type === 'prompt') {
            const chunk = msg.voicePrompt ?? '';
            promptBuffer = promptBuffer ? `${promptBuffer} ${chunk}` : chunk;
            if (msg.last === false) return;
            const utterance = promptBuffer.trim();
            promptBuffer = '';
            if (!utterance) return;

            this.logger.log(`[${callSid}] Caller: "${utterance}"`);
            const result = await this.agent.respond(session!, utterance);
            this.logger.log(`[${callSid}] Agent: "${result.reply}"`);
            if (isSimulator) {
              for (const t of result.toolsExecuted) sendJson({ type: 'meta', event: 'tool', tool: t });
            }
            sendJson({ type: 'text', token: result.reply, last: true });
          }
        })
        .catch((err) => {
          this.logger.error(`WS message error (${callSid}): ${(err as Error).message}`);
          sendJson({ type: 'text', token: 'Sorry, something went wrong. Could you repeat that?', last: true });
        });
    });

    ws.on('close', () => {
      if (!session) return;
      this.registry.remove(callSid);
      const duration = formatDuration(Date.now() - startedAt);
      const type = session.mode === 'inbound' ? EVENT_TYPE.CALL_INBOUND : EVENT_TYPE.CALL_OUTBOUND;
      this.events
        .log(type, `${buildCallLabel(session, isSimulator)} ended (${duration})`, { callSid, mode: session.mode, source })
        .catch(() => undefined);
    });
  }
}

function buildCallLabel(session: VoiceSession, isSimulator: boolean): string {
  const prefix = isSimulator ? 'Sim · ' : '';
  if (session.mode === 'farmer_prep' && session.context.order) {
    return `${prefix}Farmer prep (${session.context.order.listing.farmerName})`;
  }
  if (session.mode === 'dispatch' && session.context.driver) {
    return `${prefix}Driver dispatch (${session.context.driver.name})`;
  }
  if (session.mode === 'check_in' && session.context.listing) {
    return `${prefix}Stock check (${session.context.listing.produce})`;
  }
  return `${prefix}Inbound voice call`;
}

