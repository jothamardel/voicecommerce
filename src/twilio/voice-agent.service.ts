import { Injectable, Logger } from '@nestjs/common';
import OpenAI from 'openai';
import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { ActionSource, CallMode, HUB_NAME } from '../common/constants';
import { formatQty, singularUnit, spokenNaira } from '../common/format';
import { appConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { ORDER_INCLUDE } from '../orders/orders.service';
import {
  buildSystemPrompt,
  buildWelcomeGreeting,
  sanitizeForVoice,
  toolsForMode,
  VoiceContext,
} from './voice-prompts';
import { ToolExecutionResult, VoiceToolsService } from './voice-tools.service';

export interface VoiceSession {
  id: string;
  mode: CallMode;
  source: ActionSource;
  callerPhone: string;
  orderId?: string;
  listingId?: string;
  driverId?: string;
  context: VoiceContext;
  greeting: string;
  messages: ChatCompletionMessageParam[];
  /** State bag used only by the offline fallback when OPENAI_API_KEY is unset. */
  fallbackState: FallbackState;
}

interface FallbackState {
  done?: boolean;
  pendingTool?: { name: string; args: Record<string, unknown> };
  flow?: 'farmer' | 'buyer';
  draft?: Record<string, unknown>;
}

export interface AgentTurnResult {
  reply: string;
  toolsExecuted: ToolExecutionResult[];
  aiLive: boolean;
}

const MAX_TOOL_ROUNDS = 5;

/**
 * Stateful per-call voice agent backed by OpenAI tool calling (default: gpt-4o-mini).
 * When OPENAI_API_KEY is missing, a deterministic fallback executes the exact same
 * VoiceToolsService handlers so demos and local testing work end-to-end without keys.
 */
@Injectable()
export class VoiceAgentService {
  private readonly logger = new Logger(VoiceAgentService.name);
  private openaiClient?: OpenAI;
  private openaiKey?: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tools: VoiceToolsService,
  ) {}

  async loadContext(params: {
    mode: CallMode;
    callerPhone?: string;
    orderId?: string;
    listingId?: string;
    driverId?: string;
  }): Promise<VoiceContext> {
    const callerPhone = params.callerPhone?.trim() || appConfig.demoTargetPhone();
    const order = params.orderId
      ? await this.prisma.order.findUnique({ where: { id: params.orderId }, include: ORDER_INCLUDE })
      : null;
    const listing = params.listingId
      ? await this.prisma.listing.findUnique({ where: { id: params.listingId } })
      : null;
    const driver = params.driverId
      ? await this.prisma.driver.findUnique({ where: { id: params.driverId } })
      : order?.driver ?? null;
    const routes =
      params.mode === 'inbound'
        ? await this.prisma.deliveryRoute.findMany({ orderBy: { fixedFee: 'asc' } })
        : undefined;
    return { mode: params.mode, callerPhone, order, listing, driver, routes };
  }

  async createSession(params: {
    id: string;
    mode: CallMode;
    source: ActionSource;
    callerPhone?: string;
    orderId?: string;
    listingId?: string;
    driverId?: string;
  }): Promise<VoiceSession> {
    const context = await this.loadContext(params);
    const greeting = buildWelcomeGreeting(context);
    const systemPrompt = buildSystemPrompt(context);
    return {
      id: params.id,
      mode: params.mode,
      source: params.source,
      callerPhone: context.callerPhone,
      orderId: params.orderId,
      listingId: params.listingId,
      driverId: params.driverId ?? context.driver?.id,
      context,
      greeting,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'assistant', content: greeting },
      ],
      fallbackState: {},
    };
  }

  recordInterrupt(session: VoiceSession, utteranceUntilInterrupt?: string): void {
    const last = session.messages[session.messages.length - 1];
    if (last?.role === 'assistant' && utteranceUntilInterrupt?.trim()) {
      last.content = utteranceUntilInterrupt.trim();
    }
  }

  async respond(session: VoiceSession, userText: string): Promise<AgentTurnResult> {
    const cleaned = userText.trim();
    if (!cleaned) {
      return { reply: 'Sorry, I did not catch that. Could you repeat please?', toolsExecuted: [], aiLive: appConfig.aiLive() };
    }
    session.messages.push({ role: 'user', content: cleaned });

    if (appConfig.aiLive()) {
      return this.respondWithOpenAI(session);
    }
    return this.respondOfflineFallback(session, cleaned);
  }

  private async respondWithOpenAI(session: VoiceSession): Promise<AgentTurnResult> {
    const client = this.getOpenAI();
    const model = appConfig.openai().model;
    const modeTools = toolsForMode(session.mode);
    const toolsExecuted: ToolExecutionResult[] = [];

    try {
      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        const completion = await client.chat.completions.create({
          model,
          messages: session.messages,
          tools: modeTools,
          tool_choice: 'auto',
          temperature: 0.25,
          max_tokens: 180,
        });
        const msg = completion.choices[0]?.message;
        if (!msg) break;

        if (!msg.tool_calls || msg.tool_calls.length === 0) {
          const reply = sanitizeForVoice(msg.content || 'Could you please repeat that?');
          session.messages.push({ role: 'assistant', content: reply });
          return { reply, toolsExecuted, aiLive: true };
        }

        session.messages.push({
          role: 'assistant',
          content: msg.content ?? '',
          tool_calls: msg.tool_calls,
        });

        for (const call of msg.tool_calls) {
          if (call.type !== 'function') continue;
          const args = safeParseObject(call.function.arguments);
          const result = await this.tools.execute(call.function.name, args, {
            source: session.source,
            callerPhone: session.callerPhone,
            orderId: session.orderId,
            listingId: session.listingId,
            driverId: session.driverId,
          });
          toolsExecuted.push(result);
          session.messages.push({
            role: 'tool',
            tool_call_id: call.id,
            content: JSON.stringify(result),
          });
        }
      }
      const fallback = 'Done. Please let me know if you need anything else.';
      session.messages.push({ role: 'assistant', content: fallback });
      return { reply: fallback, toolsExecuted, aiLive: true };
    } catch (err) {
      this.logger.error(`OpenAI call failed: ${(err as Error).message}`);
      const reply = 'Sorry, I had trouble reaching our system just now. Could you repeat that?';
      session.messages.push({ role: 'assistant', content: reply });
      return { reply, toolsExecuted, aiLive: true };
    }
  }

  /**
   * Deterministic offline voice agent used when OPENAI_API_KEY is unset.
   * Walks the same confirmation + tool-execution lifecycle for all 4 call modes.
   */
  private async respondOfflineFallback(session: VoiceSession, text: string): Promise<AgentTurnResult> {
    const state = session.fallbackState;
    const toolsExecuted: ToolExecutionResult[] = [];
    const execCtx = {
      source: session.source,
      callerPhone: session.callerPhone,
      orderId: session.orderId,
      listingId: session.listingId,
      driverId: session.driverId,
    };
    const replyWith = (reply: string): AgentTurnResult => {
      const clean = sanitizeForVoice(reply);
      session.messages.push({ role: 'assistant', content: clean });
      return { reply: clean, toolsExecuted, aiLive: false };
    };

    if (state.done) {
      return replyWith('Everything is already recorded for this call. Thank you for using VoiceCommerce.');
    }

    // Pending confirmation step for any mutating tool.
    if (state.pendingTool) {
      if (isNegative(text)) {
        state.pendingTool = undefined;
        return replyWith('No problem, I have not saved that yet. Tell me what you would like to change.');
      }
      if (isAffirmative(text)) {
        const pending = state.pendingTool;
        state.pendingTool = undefined;
        const res = await this.tools.execute(pending.name, pending.args, execCtx);
        toolsExecuted.push(res);
        if (!res.ok) return replyWith(`Sorry, I could not complete that: ${res.error}.`);
        state.done = true;
        return replyWith(confirmDoneLine(pending.name, res.data));
      }
    }

    // 1. Outbound farmer prep
    if (session.mode === 'farmer_prep' && session.context.order) {
      const o = session.context.order;
      if (isNegative(text)) {
        state.done = true;
        return replyWith('Understood, thank you for letting us know. We will notify the hub.');
      }
      const timeWindow = extractWindow(text);
      if (!timeWindow) {
        return replyWith(`Great. What time can you drop off the ${formatQty(o.quantity)} ${o.listing.unit} at ${HUB_NAME}?`);
      }
      state.pendingTool = { name: 'confirm_farmer_prep', args: { orderId: o.id, dropoffWindow: timeWindow } };
      return replyWith(
        `Got it: ${formatQty(o.quantity)} ${o.listing.unit} of ${o.listing.produce.toLowerCase()} dropped at ${HUB_NAME} ${timeWindow}. Should I confirm that now?`,
      );
    }

    // 2. Outbound driver dispatch
    if (session.mode === 'dispatch' && session.context.order && session.context.driver) {
      const o = session.context.order;
      if (isNegative(text)) {
        state.done = true;
        return replyWith('No problem, thank you. We will offer the trip to another driver.');
      }
      const pickupWindow = extractWindow(text);
      if (!pickupWindow) {
        return replyWith(
          `Great, the fixed fee to ${o.destinationPark} is ${spokenNaira(o.deliveryFee)}. What time can you pick up at ${HUB_NAME}?`,
        );
      }
      state.pendingTool = {
        name: 'assign_driver',
        args: { orderId: o.id, driverId: session.context.driver.id, pickupWindow },
      };
      return replyWith(
        `Confirmed: pickup ${pickupWindow} at ${HUB_NAME} to ${o.destinationPark} for ${spokenNaira(o.deliveryFee)}. Shall I lock you in?`,
      );
    }

    // 3. Outbound inventory check-in
    if (session.mode === 'check_in' && session.context.listing) {
      const l = session.context.listing;
      if (/sold\s*out|none|zero|finished|empty/i.test(text)) {
        state.pendingTool = { name: 'update_listing', args: { listingId: l.id, quantity: 0, status: 'SOLD_OUT' } };
        return replyWith(`Understood, your ${l.produce.toLowerCase()} is sold out. Should I mark the listing as sold out?`);
      }
      const nums = extractNumbers(text);
      const qty = nums[0] ?? (isAffirmative(text) ? l.quantity : undefined);
      const price = nums.find((n) => n >= 500 && n !== qty) ?? l.pricePerUnit;
      if (qty === undefined) {
        return replyWith(`How many ${l.unit} of ${l.produce.toLowerCase()} do you have left, and is the price still ${spokenNaira(l.pricePerUnit)}?`);
      }
      state.pendingTool = {
        name: 'update_listing',
        args: { listingId: l.id, quantity: qty, pricePerUnit: price, status: qty > 0 ? 'ACTIVE' : 'SOLD_OUT' },
      };
      return replyWith(
        `Let me confirm: ${formatQty(qty)} ${l.unit} of ${l.produce.toLowerCase()} at ${spokenNaira(price)} per ${singularUnit(l.unit)}. Is that right?`,
      );
    }

    // 4. Inbound (farmer listing OR buyer order)
    if (!state.flow) {
      if (/\b(sell|list|farmer|harvest|have\s+\d+)\b/i.test(text)) state.flow = 'farmer';
      else if (/\b(buy|order|need|want|looking|price|tomato|maize|potato|onion)\b/i.test(text)) state.flow = 'buyer';
      else {
        return replyWith('Are you calling to list farm produce for sale, or to buy produce today?');
      }
      state.draft = {};
    }

    if (state.flow === 'farmer') {
      return this.handleOfflineFarmer(session, text, state, replyWith);
    }
    return this.handleOfflineBuyer(session, text, state, execCtx, toolsExecuted, replyWith);
  }

  private handleOfflineFarmer(
    session: VoiceSession,
    text: string,
    state: FallbackState,
    replyWith: (r: string) => AgentTurnResult,
  ): AgentTurnResult {
    const d = (state.draft ??= {});
    const produceMatch = text.match(/\b(maize|tomatoes?|irish potatoes?|potatoes?|onions?|yams?|peppers?|cabbage|carrots?|beans|ginger)\b/i);
    if (produceMatch && !d.produce) d.produce = produceMatch[1];

    const unitMatch = text.match(/(\d+(?:\.\d+)?)\s*(bags?|baskets?|crates?|mudu|kg|kilograms?)/i);
    if (unitMatch) {
      d.quantity = Number(unitMatch[1]);
      d.unit = unitMatch[2].toLowerCase();
    } else if (!d.quantity) {
      const nums = extractNumbers(text).filter((n) => n > 0 && n < 1000);
      if (nums.length) d.quantity = nums[0];
    }

    const priceMatch = text.match(/(?:at|for|@|naira|price(?:\s+is)?)\s*(\d[\d,]{2,})/i) ?? text.match(/\b(\d{4,6})\b/);
    if (priceMatch) d.pricePerUnit = Number(priceMatch[1].replace(/,/g, ''));

    const locMatch = text.match(/\b(bokkos|barkin ladi|jos south|jos north|mangu|riyom|pankshin|bassa|jos)\b/i);
    if (locMatch) d.location = locMatch[1];

    const nameMatch = text.match(/(?:my name is|i am|this is|name is)\s+([A-Za-z]+(?:\s+[A-Za-z]+)?)/i);
    if (nameMatch) d.farmerName = nameMatch[1];

    if (!d.produce || !d.quantity || !d.unit) {
      return replyWith('What produce are you listing, how much do you have, and in what unit such as bags, baskets, crates, or mudu?');
    }
    if (!d.pricePerUnit) {
      return replyWith(`What is your price in naira per ${singularUnit(String(d.unit))} of ${String(d.produce).toLowerCase()}?`);
    }
    if (!d.location) {
      return replyWith('Which town or local government in Plateau State is the farm located in?');
    }
    if (!d.farmerName) {
      d.farmerName = extractBareName(text) || undefined;
    }
    if (!d.farmerName) {
      return replyWith('May I have your name so we can publish the listing?');
    }

    const args = {
      produce: String(d.produce),
      quantity: Number(d.quantity),
      unit: String(d.unit),
      pricePerUnit: Number(d.pricePerUnit),
      location: String(d.location),
      availability: 'Ready now',
      farmerName: String(d.farmerName),
      farmerPhone: session.callerPhone,
    };
    state.pendingTool = { name: 'create_listing', args };
    return replyWith(
      `Let me confirm: ${formatQty(args.quantity)} ${args.unit} of ${args.produce.toLowerCase()} at ${spokenNaira(args.pricePerUnit)} per ${singularUnit(args.unit)} from ${args.location} under ${args.farmerName}. Shall I list this now?`,
    );
  }

  private async handleOfflineBuyer(
    session: VoiceSession,
    text: string,
    state: FallbackState,
    execCtx: { source: ActionSource; callerPhone: string },
    toolsExecuted: ToolExecutionResult[],
    replyWith: (r: string) => AgentTurnResult,
  ): AgentTurnResultPromise {
    const d = (state.draft ??= {});

    if (!d.listingId) {
      const produceMatch = text.match(/\b(maize|tomatoes?|irish potatoes?|potatoes?|onions?|yams?|peppers?|cabbage|carrots?|beans)\b/i);
      const query = produceMatch ? produceMatch[1] : '';
      const searchRes = await this.tools.execute('search_listings', { produce: query }, execCtx);
      toolsExecuted.push(searchRes);
      const matches = (searchRes.data as Array<Record<string, unknown>>) ?? [];
      if (matches.length === 0) {
        return replyWith('Sorry, we do not have that produce in stock right now. Would you like maize, tomatoes, or Irish potatoes?');
      }
      if (!produceMatch && matches.length > 1) {
        const list = matches
          .slice(0, 3)
          .map((m) => `${m.produce} at ${spokenNaira(Number(m.pricePerUnit))} per ${singularUnit(String(m.unit))}`)
          .join(', ');
        return replyWith(`We currently have ${list}. Which produce would you like to order?`);
      }
      const chosen = matches[0];
      d.listingId = chosen.listingId;
      d.produce = chosen.produce;
      d.unit = chosen.unit;
      d.pricePerUnit = Number(chosen.pricePerUnit);
      d.availableQty = Number(chosen.quantity);
    }

    if (!d.quantity) {
      const nums = extractNumbers(text).filter((n) => n > 0 && n <= Number(d.availableQty || 500));
      if (nums.length) d.quantity = nums[0];
    }

    if (!d.routeId) {
      const routeRes = await this.tools.execute('get_delivery_routes', {}, execCtx);
      toolsExecuted.push(routeRes);
      const routes = (routeRes.data as Array<{ routeId: string; destination: string; fixedFee: number; estimatedTime: string }>) ?? [];
      const lower = text.toLowerCase();
      const matched = routes.find((r) =>
        r.destination
          .toLowerCase()
          .split(/[\s,]+/)
          .filter((w) => w.length > 3 && w !== 'park')
          .some((w) => lower.includes(w)),
      );
      if (matched) {
        d.routeId = matched.routeId;
        d.destination = matched.destination;
        d.fixedFee = matched.fixedFee;
        d.estimatedTime = matched.estimatedTime;
      } else if (!d.quantity) {
        return replyWith(
          `We have ${formatQty(Number(d.availableQty))} ${d.unit} of ${String(d.produce).toLowerCase()} at ${spokenNaira(Number(d.pricePerUnit))} per ${singularUnit(String(d.unit))}. How many would you like, and which delivery park?`,
        );
      } else {
        const routeList = routes.map((r) => `${r.destination} for ${spokenNaira(r.fixedFee)}`).join(', ');
        return replyWith(`Where should we deliver from ${HUB_NAME}? Our fixed routes are ${routeList}.`);
      }
    }

    if (!d.quantity) {
      return replyWith(`How many ${d.unit} of ${String(d.produce).toLowerCase()} would you like delivered to ${d.destination}?`);
    }

    const nameMatch = text.match(/(?:my name is|i am|this is|name is)\s+([A-Za-z]+(?:\s+[A-Za-z]+)?)/i);
    if (nameMatch) d.buyerName = nameMatch[1];
    else if (!d.buyerName && d.askedName) d.buyerName = extractBareName(text) || 'Phone Buyer';

    if (!d.buyerName) {
      d.askedName = true;
      return replyWith('What name should I put on this order?');
    }

    const subtotal = Math.round(Number(d.quantity) * Number(d.pricePerUnit));
    const fee = Number(d.fixedFee);
    const total = subtotal + fee;
    state.pendingTool = {
      name: 'place_order',
      args: {
        listingId: String(d.listingId),
        quantity: Number(d.quantity),
        buyerName: String(d.buyerName),
        buyerPhone: session.callerPhone,
        routeId: String(d.routeId),
      },
    };
    return replyWith(
      `Your locked total is ${spokenNaira(subtotal)} for ${formatQty(Number(d.quantity))} ${d.unit} of ${String(d.produce).toLowerCase()} plus ${spokenNaira(fee)} fixed delivery to ${d.destination}, making ${spokenNaira(total)} all in. Shall I place this order?`,
    );
  }

  private getOpenAI(): OpenAI {
    const { apiKey, baseURL } = appConfig.openai();
    const key = `${apiKey}:${baseURL ?? ''}`;
    if (!this.openaiClient || this.openaiKey !== key) {
      this.openaiClient = new OpenAI({ apiKey, baseURL });
      this.openaiKey = key;
    }
    return this.openaiClient;
  }
}

type AgentTurnResultPromise = Promise<AgentTurnResult>;

function safeParseObject(json: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function isAffirmative(text: string): boolean {
  return /\b(yes|yeah|yep|sure|ok|okay|confirm|confirmed|go ahead|correct|right|proceed|lock|do it|agree|accept)\b/i.test(text);
}

function isNegative(text: string): boolean {
  return /\b(no|nope|nah|cancel|decline|cannot|can't|busy|not available|reject|wrong)\b/i.test(text);
}

function extractNumbers(text: string): number[] {
  return [...text.matchAll(/\b\d[\d,]*(?:\.\d+)?\b/g)]
    .map((m) => Number(m[0].replace(/,/g, '')))
    .filter((n) => !Number.isNaN(n));
}

function extractWindow(text: string): string | null {
  const m = text.match(
    /\b((?:today|tomorrow|this\s+(?:morning|afternoon|evening)|in\s+\d+\s*(?:mins?|minutes?|hours?|hrs?)|within\s+(?:an?|the)\s+hour|now|right\s+now)(?:\s+(?:at|by|around)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?|(?:at|by|around)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?|\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i,
  );
  return m ? m[0].trim() : null;
}

function extractBareName(text: string): string | null {
  const cleaned = text.replace(/[^a-zA-Z\s'-]/g, '').trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 1 && words.length <= 3 && !isAffirmative(cleaned) && !isNegative(cleaned)) {
    return words.join(' ');
  }
  return null;
}

function confirmDoneLine(tool: string, data: unknown): string {
  const d = (data ?? {}) as Record<string, unknown>;
  switch (tool) {
    case 'create_listing':
      return `Your listing for ${d.produce} is now live on VoiceCommerce. Thank you and goodbye.`;
    case 'place_order':
      return `Order ${d.reference} is confirmed with a locked total of ${spokenNaira(Number(d.totalPrice))}. We will notify the farmer now, goodbye.`;
    case 'confirm_farmer_prep':
      return `Thank you, we have marked your order as en route to ${HUB_NAME} for ${d.dropoffWindow}. See you at the hub.`;
    case 'assign_driver':
      return `You are locked in for pickup ${d.pickupWindow} at ${HUB_NAME} for ${spokenNaira(Number(d.deliveryFee))}. Safe drive.`;
    case 'update_listing':
      return `Your listing is updated. Thank you for checking in with VoiceCommerce.`;
    default:
      return 'All saved. Thank you for calling VoiceCommerce.';
  }
}

