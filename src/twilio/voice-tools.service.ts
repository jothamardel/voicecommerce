import { Injectable } from '@nestjs/common';
import { ActionSource, EVENT_TYPE } from '../common/constants';
import { formatNaira, formatQty, shortId } from '../common/format';
import { appConfig } from '../config';
import { ListingsService } from '../hub/listings.service';
import { OrdersService } from '../orders/orders.service';
import { EventsService } from '../prisma/events.service';

export interface ToolExecutionContext {
  source: ActionSource;
  callerPhone: string;
  orderId?: string;
  listingId?: string;
  driverId?: string;
}

export interface ToolExecutionResult {
  ok: boolean;
  tool: string;
  summary: string;
  data?: unknown;
  error?: string;
}

/** Executes the 7 voice-agent LLM tool calls against Prisma and logs every execution to EventLog. */
@Injectable()
export class VoiceToolsService {
  constructor(
    private readonly listings: ListingsService,
    private readonly orders: OrdersService,
    private readonly events: EventsService,
  ) {}

  async execute(
    name: string,
    rawArgs: Record<string, unknown>,
    ctx: ToolExecutionContext,
  ): Promise<ToolExecutionResult> {
    try {
      const result = await this.dispatch(name, rawArgs, ctx);
      await this.events.log(EVENT_TYPE.TOOL_CALL, `${name} → ${result.summary}`, {
        tool: name,
        args: rawArgs,
        source: ctx.source,
        ok: true,
      });
      return result;
    } catch (err) {
      const error = (err as Error).message;
      await this.events.log(EVENT_TYPE.TOOL_CALL, `${name} failed · ${error}`, {
        tool: name,
        args: rawArgs,
        source: ctx.source,
        ok: false,
      });
      return { ok: false, tool: name, summary: error, error };
    }
  }

  private async dispatch(
    name: string,
    args: Record<string, unknown>,
    ctx: ToolExecutionContext,
  ): Promise<ToolExecutionResult> {
    switch (name) {
      case 'create_listing': {
        const listing = await this.listings.create(
          {
            produce: str(args.produce),
            quantity: Number(args.quantity),
            unit: str(args.unit),
            pricePerUnit: Number(args.pricePerUnit),
            location: str(args.location),
            availability: str(args.availability) || 'Ready now',
            farmerName: str(args.farmerName),
            farmerPhone: str(args.farmerPhone) || ctx.callerPhone || appConfig.demoTargetPhone(),
          },
          ctx.source,
        );
        return {
          ok: true,
          tool: name,
          summary: `${formatQty(listing.quantity)} ${listing.unit} ${listing.produce} @ ${formatNaira(listing.pricePerUnit)} · ${listing.location}`,
          data: {
            listingId: listing.id,
            produce: listing.produce,
            quantity: listing.quantity,
            unit: listing.unit,
            pricePerUnit: listing.pricePerUnit,
            location: listing.location,
          },
        };
      }

      case 'search_listings': {
        const rows = await this.listings.search(str(args.produce), str(args.location) || undefined);
        return {
          ok: true,
          tool: name,
          summary: `${rows.length} match${rows.length === 1 ? '' : 'es'} for "${str(args.produce) || 'all'}"`,
          data: rows.map((l) => ({
            listingId: l.id,
            produce: l.produce,
            quantity: l.quantity,
            unit: l.unit,
            pricePerUnit: l.pricePerUnit,
            location: l.location,
            availability: l.availability,
            farmerName: l.farmerName,
          })),
        };
      }

      case 'get_delivery_routes': {
        const routes = await this.listings.routes();
        return {
          ok: true,
          tool: name,
          summary: `${routes.length} fixed-fee routes from Jos hub`,
          data: routes.map((r) => ({
            routeId: r.id,
            origin: r.origin,
            destination: r.destination,
            fixedFee: r.fixedFee,
            estimatedTime: r.estimatedTime,
          })),
        };
      }

      case 'place_order': {
        const order = await this.orders.create(
          {
            listingId: str(args.listingId),
            routeId: str(args.routeId),
            quantity: Number(args.quantity),
            buyerName: str(args.buyerName),
            buyerPhone: str(args.buyerPhone) || ctx.callerPhone || appConfig.demoTargetPhone(),
          },
          ctx.source,
        );
        return {
          ok: true,
          tool: name,
          summary: `#${shortId(order.id)} · ${formatQty(order.quantity)} ${order.listing.unit} ${order.listing.produce} → ${order.destinationPark} · ${formatNaira(order.totalPrice)}`,
          data: {
            orderId: order.id,
            reference: shortId(order.id),
            produceSubtotal: order.produceSubtotal,
            deliveryFee: order.deliveryFee,
            totalPrice: order.totalPrice,
            destinationPark: order.destinationPark,
            estimatedTime: order.route.estimatedTime,
            status: order.status,
          },
        };
      }

      case 'confirm_farmer_prep': {
        const orderId = ctx.orderId || str(args.orderId);
        const dropoffWindow = str(args.dropoffWindow) || 'Today';
        const order = await this.orders.confirmFarmerPrep(orderId, dropoffWindow, ctx.source);
        return {
          ok: true,
          tool: name,
          summary: `#${shortId(order.id)} → EN_ROUTE_TO_HUB (drop-off "${dropoffWindow}")`,
          data: { orderId: order.id, status: order.status, dropoffWindow: order.farmerDropoffWindow },
        };
      }

      case 'assign_driver': {
        const orderId = ctx.orderId || str(args.orderId);
        const driverId = ctx.driverId || str(args.driverId);
        const pickupWindow = str(args.pickupWindow) || 'Within the hour';
        const order = await this.orders.assignDriver(orderId, driverId, pickupWindow, ctx.source);
        return {
          ok: true,
          tool: name,
          summary: `#${shortId(order.id)} → DRIVER_ASSIGNED (${order.driver?.name}, pickup "${pickupWindow}")`,
          data: {
            orderId: order.id,
            status: order.status,
            driverName: order.driver?.name,
            pickupWindow: order.driverPickupWindow,
            deliveryFee: order.deliveryFee,
          },
        };
      }

      case 'update_listing': {
        const listingId = ctx.listingId || str(args.listingId);
        const updated = await this.listings.update(
          listingId,
          {
            quantity: args.quantity !== undefined ? Number(args.quantity) : undefined,
            pricePerUnit: args.pricePerUnit !== undefined ? Number(args.pricePerUnit) : undefined,
            status: args.status !== undefined ? str(args.status) : undefined,
          },
          ctx.source,
        );
        return {
          ok: true,
          tool: name,
          summary: `${updated.produce} → ${formatQty(updated.quantity)} ${updated.unit} @ ${formatNaira(updated.pricePerUnit)} (${updated.status})`,
          data: {
            listingId: updated.id,
            quantity: updated.quantity,
            pricePerUnit: updated.pricePerUnit,
            status: updated.status,
          },
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  }
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());

