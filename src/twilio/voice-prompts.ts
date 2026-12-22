import type { ChatCompletionTool } from 'openai/resources/chat/completions';
import { CallMode, HUB_NAME } from '../common/constants';
import { formatQty, singularUnit, spokenNaira } from '../common/format';
import { Listing, DeliveryRoute, Driver } from '@prisma/client';
import { OrderWithRelations } from '../orders/orders.service';

export interface VoiceContext {
  mode: CallMode;
  callerPhone: string;
  order?: OrderWithRelations | null;
  listing?: Listing | null;
  driver?: Driver | null;
  routes?: DeliveryRoute[];
}

const VOICE_STYLE_RULES = `
Rules for every spoken response:
- Speak in warm, plain, concise Nigerian-friendly English. Strictly 1 to 2 short sentences per turn.
- NEVER use markdown, bullet points, asterisks, quotes, emojis, or currency symbols like ₦ or NGN. Write "62,000 naira", not "₦62,000".
- Understand rural agricultural units: bags, baskets, crates, mudu, and kg.
- Understand Plateau State places: Bokkos, Barkin Ladi, Jos South, Mangu, Riyom, Pankshin, Terminus Park, Rayfield, Bukuru, Abuja Utako Park.
- Before calling any action tool (create_listing, place_order, confirm_farmer_prep, assign_driver, update_listing), ALWAYS read back the key numbers, unit, and naira amount once and ask for a quick yes to confirm.
- After a tool succeeds, confirm clearly in one short sentence and say goodbye if the task is finished.
`.trim();

export function buildWelcomeGreeting(ctx: VoiceContext): string {
  if (ctx.mode === 'farmer_prep' && ctx.order) {
    const o = ctx.order;
    return `Hello ${o.listing.farmerName}, this is VoiceCommerce calling. You have an order for ${formatQty(o.quantity)} ${o.listing.unit} of ${o.listing.produce.toLowerCase()} worth ${spokenNaira(o.produceSubtotal)}. Can you prepare it and drop it off at ${HUB_NAME}, and what time can you bring it?`;
  }
  if (ctx.mode === 'dispatch' && ctx.order) {
    const o = ctx.order;
    const driverName = ctx.driver?.name ?? 'driver';
    return `Hello ${driverName}, this is VoiceCommerce dispatch at ${HUB_NAME}. We have a QA verified load of ${formatQty(o.quantity)} ${o.listing.unit} of ${o.listing.produce.toLowerCase()} going to ${o.destinationPark} for a fixed fee of ${spokenNaira(o.deliveryFee)}. Can you take this trip and when can you pick it up?`;
  }
  if (ctx.mode === 'check_in' && ctx.listing) {
    const l = ctx.listing;
    return `Hello ${l.farmerName}, this is VoiceCommerce checking in on your ${l.produce.toLowerCase()} listing. We currently show ${formatQty(l.quantity)} ${l.unit} at ${spokenNaira(l.pricePerUnit)} per ${singularUnit(l.unit)}. How much do you still have left, and is the price the same?`;
  }
  return `Welcome to VoiceCommerce, Jos. Are you calling to list farm produce for sale, or would you like to order produce today?`;
}

export function buildSystemPrompt(ctx: VoiceContext): string {
  if (ctx.mode === 'farmer_prep' && ctx.order) {
    const o = ctx.order;
    return [
      `You are the VoiceCommerce outbound voice agent calling farmer ${o.listing.farmerName} about order ${o.id}.`,
      `Order details: ${formatQty(o.quantity)} ${o.listing.unit} of ${o.listing.produce} (farmer payout ${spokenNaira(o.produceSubtotal)}) to be dropped off at ${HUB_NAME} for quality inspection.`,
      `Goal: confirm the farmer can prepare the order and ask for their drop-off time window at ${HUB_NAME}. Read back the quantity and drop-off time once, then call confirm_farmer_prep with orderId "${o.id}" and dropoffWindow.`,
      `If the farmer cannot fulfill the order, apologize politely and do NOT call confirm_farmer_prep.`,
      VOICE_STYLE_RULES,
    ].join('\n\n');
  }

  if (ctx.mode === 'dispatch' && ctx.order && ctx.driver) {
    const o = ctx.order;
    return [
      `You are the VoiceCommerce dispatch agent calling driver ${ctx.driver.name} (${ctx.driver.vehicleType}) about QA-verified order ${o.id}.`,
      `Trip details: pick up ${formatQty(o.quantity)} ${o.listing.unit} of ${o.listing.produce} at ${HUB_NAME}, deliver to ${o.destinationPark} (estimated ${o.route.estimatedTime}), fixed delivery fee ${spokenNaira(o.deliveryFee)}.`,
      `Goal: confirm the driver accepts the fixed fee and ask for their pickup window at ${HUB_NAME}. Read back the destination, fixed fee, and pickup time once, then call assign_driver with orderId "${o.id}", driverId "${ctx.driver.id}", and pickupWindow.`,
      `If the driver declines, thank them and do NOT call assign_driver.`,
      VOICE_STYLE_RULES,
    ].join('\n\n');
  }

  if (ctx.mode === 'check_in' && ctx.listing) {
    const l = ctx.listing;
    return [
      `You are the VoiceCommerce inventory check-in agent calling farmer ${l.farmerName} about listing ${l.id}.`,
      `Current listing: ${formatQty(l.quantity)} ${l.unit} of ${l.produce} at ${spokenNaira(l.pricePerUnit)} per ${singularUnit(l.unit)} in ${l.location}.`,
      `Goal: verify remaining quantity and whether price changed (or if sold out). Read back the updated quantity and price once, then call update_listing with listingId "${l.id}".`,
      VOICE_STYLE_RULES,
    ].join('\n\n');
  }

  const routeSummary = (ctx.routes ?? [])
    .map((r) => `${r.destination} (${spokenNaira(r.fixedFee)}, ${r.estimatedTime})`)
    .join('; ');

  return [
    `You are the VoiceCommerce inbound voice agent in Plateau State, Nigeria. All orders route through our central hub, ${HUB_NAME}, with pre-calculated fixed delivery fees.`,
    `Caller phone number on file: ${ctx.callerPhone}.`,
    routeSummary ? `Known delivery routes from ${HUB_NAME}: ${routeSummary}.` : '',
    `Two inbound workflows:`,
    `1. FARMER LISTING: collect produce, quantity, unit (bags, baskets, crates, mudu, kg), pricePerUnit in naira, location, availability, and farmerName. Read back the full summary once, then call create_listing (use caller phone "${ctx.callerPhone}" if they do not give another).`,
    `2. BUYER ORDER: call search_listings to check live stock and get_delivery_routes for fixed delivery fees. Tell the buyer the exact produce subtotal plus fixed delivery fee and locked all-in total before ordering. Collect quantity, destination route, and buyerName. Read back the all-in total once, then call place_order.`,
    VOICE_STYLE_RULES,
  ]
    .filter(Boolean)
    .join('\n\n');
}

const ALL_TOOLS: Record<string, ChatCompletionTool> = {
  create_listing: {
    type: 'function',
    function: {
      name: 'create_listing',
      description: 'Create a new produce listing from a farmer after reading back and confirming details.',
      parameters: {
        type: 'object',
        properties: {
          produce: { type: 'string', description: 'Produce name, e.g. Maize, Tomatoes, Irish Potatoes, Onions' },
          quantity: { type: 'number', description: 'Available quantity (> 0)' },
          unit: { type: 'string', description: 'Unit such as bags, baskets, crates, mudu, kg' },
          pricePerUnit: { type: 'number', description: 'Price per single unit in Nigerian Naira (NGN)' },
          location: { type: 'string', description: 'Farm town or LGA in Plateau State, e.g. Bokkos, Barkin Ladi' },
          availability: { type: 'string', description: 'When produce is ready, e.g. Ready now, From Friday' },
          farmerName: { type: 'string', description: 'Name of the farmer' },
          farmerPhone: { type: 'string', description: 'Phone number of the farmer (defaults to caller phone)' },
        },
        required: ['produce', 'quantity', 'unit', 'pricePerUnit', 'location', 'availability', 'farmerName', 'farmerPhone'],
      },
    },
  },
  search_listings: {
    type: 'function',
    function: {
      name: 'search_listings',
      description: 'Search active produce listings by produce name and optional location.',
      parameters: {
        type: 'object',
        properties: {
          produce: { type: 'string', description: 'Produce keyword to search for, or empty string to list all active' },
          location: { type: 'string', description: 'Optional Plateau State town or LGA filter' },
        },
        required: ['produce'],
      },
    },
  },
  get_delivery_routes: {
    type: 'function',
    function: {
      name: 'get_delivery_routes',
      description: 'List all fixed-fee delivery routes from VoiceCommerce Center, Jos to destination parks.',
      parameters: { type: 'object', properties: {} },
    },
  },
  place_order: {
    type: 'function',
    function: {
      name: 'place_order',
      description: 'Place a buyer order with locked produce subtotal + fixed delivery fee after verbal confirmation.',
      parameters: {
        type: 'object',
        properties: {
          listingId: { type: 'string', description: 'ID of the produce listing from search_listings' },
          quantity: { type: 'number', description: 'Quantity ordered' },
          buyerName: { type: 'string', description: 'Name of the buyer' },
          buyerPhone: { type: 'string', description: 'Buyer phone number (defaults to caller phone)' },
          routeId: { type: 'string', description: 'ID of the delivery route from get_delivery_routes' },
        },
        required: ['listingId', 'quantity', 'buyerName', 'buyerPhone', 'routeId'],
      },
    },
  },
  confirm_farmer_prep: {
    type: 'function',
    function: {
      name: 'confirm_farmer_prep',
      description: 'Mark an order as EN_ROUTE_TO_HUB after the farmer verbally confirms preparation and hub drop-off time.',
      parameters: {
        type: 'object',
        properties: {
          orderId: { type: 'string', description: 'Order ID' },
          dropoffWindow: { type: 'string', description: 'When the farmer will drop goods off at VoiceCommerce Center, Jos' },
        },
        required: ['orderId', 'dropoffWindow'],
      },
    },
  },
  assign_driver: {
    type: 'function',
    function: {
      name: 'assign_driver',
      description: 'Assign a driver to a QA-verified order after they verbally accept the fixed fee and state a pickup time.',
      parameters: {
        type: 'object',
        properties: {
          orderId: { type: 'string', description: 'Order ID' },
          driverId: { type: 'string', description: 'Driver ID' },
          pickupWindow: { type: 'string', description: 'When the driver will pick up at VoiceCommerce Center, Jos' },
        },
        required: ['orderId', 'driverId', 'pickupWindow'],
      },
    },
  },
  update_listing: {
    type: 'function',
    function: {
      name: 'update_listing',
      description: 'Update remaining stock quantity, optional unit price, or status during a farmer check-in call.',
      parameters: {
        type: 'object',
        properties: {
          listingId: { type: 'string', description: 'Listing ID' },
          quantity: { type: 'number', description: 'Remaining quantity (0 marks SOLD_OUT)' },
          pricePerUnit: { type: 'number', description: 'Optional updated price per unit in NGN' },
          status: { type: 'string', enum: ['ACTIVE', 'SOLD_OUT'], description: 'Optional explicit status' },
        },
        required: ['listingId', 'quantity'],
      },
    },
  },
};

export function toolsForMode(mode: CallMode): ChatCompletionTool[] {
  switch (mode) {
    case 'farmer_prep':
      return [ALL_TOOLS.confirm_farmer_prep];
    case 'dispatch':
      return [ALL_TOOLS.assign_driver];
    case 'check_in':
      return [ALL_TOOLS.update_listing];
    case 'inbound':
    default:
      return [ALL_TOOLS.create_listing, ALL_TOOLS.search_listings, ALL_TOOLS.get_delivery_routes, ALL_TOOLS.place_order];
  }
}

/** Strip markdown/emojis so TTS never speaks formatting punctuation. */
export function sanitizeForVoice(text: string): string {
  return text
    .replace(/[*_`#~>]+/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/₦\s?(\d[\d,]*)/g, '$1 naira')
    .replace(/\bNGN\s?(\d[\d,]*)/gi, '$1 naira')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

