import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { OutboundCallService, PlaceCallResult } from '../calls/outbound-call.service';
import { ActionSource, EVENT_TYPE, HUB_NAME, LISTING_STATUS, ORDER_STATUS } from '../common/constants';
import { formatNaira, formatQty, shortId, toNumber } from '../common/format';
import { isValidPhone, normalizePhone } from '../common/phone';
import { appConfig } from '../config';
import { EventsService } from '../prisma/events.service';
import { PrismaService } from '../prisma/prisma.service';

export const ORDER_INCLUDE = { listing: true, route: true, driver: true } as const;
export type OrderWithRelations = Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>;

export interface CreateOrderInput {
  listingId: string;
  routeId: string;
  quantity: number;
  buyerName: string;
  buyerPhone: string;
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly calls: OutboundCallService,
  ) {}

  async findOrThrow(orderId: string): Promise<OrderWithRelations> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE });
    if (!order) throw new NotFoundException(`Order ${orderId} not found`);
    return order;
  }

  /**
   * Places an order with an atomic stock decrement and a server-side locked price:
   * totalPrice = quantity × listing.pricePerUnit + route.fixedFee (never trusted from the client).
   */
  async create(input: CreateOrderInput, source: ActionSource): Promise<OrderWithRelations> {
    const quantity = toNumber(input.quantity);
    if (!input.listingId) throw new BadRequestException('listingId is required');
    if (!input.routeId) throw new BadRequestException('routeId is required');
    if (!(quantity > 0)) throw new BadRequestException('quantity must be greater than 0');
    if (!input.buyerName?.trim()) throw new BadRequestException('buyerName is required');
    if (!isValidPhone(input.buyerPhone ?? '')) {
      throw new BadRequestException('Please enter a valid buyer phone number');
    }
    const normalizedBuyerPhone = normalizePhone(input.buyerPhone);

    const order = await this.prisma.$transaction(async (tx) => {
      const listing = await tx.listing.findUnique({ where: { id: input.listingId } });
      if (!listing) throw new NotFoundException(`Listing ${input.listingId} not found`);
      const route = await tx.deliveryRoute.findUnique({ where: { id: input.routeId } });
      if (!route) throw new NotFoundException(`Route ${input.routeId} not found`);

      const decremented = await tx.listing.updateMany({
        where: { id: listing.id, status: LISTING_STATUS.ACTIVE, quantity: { gte: quantity } },
        data: { quantity: { decrement: quantity } },
      });
      if (decremented.count === 0) {
        throw new ConflictException(
          listing.status !== LISTING_STATUS.ACTIVE
            ? `${listing.produce} is sold out`
            : `Only ${formatQty(listing.quantity)} ${listing.unit} of ${listing.produce} left`,
        );
      }
      const after = await tx.listing.findUniqueOrThrow({ where: { id: listing.id } });
      if (after.quantity <= 0) {
        await tx.listing.update({ where: { id: listing.id }, data: { status: LISTING_STATUS.SOLD_OUT, quantity: 0 } });
      }

      const produceSubtotal = Math.round(quantity * listing.pricePerUnit);
      const deliveryFee = route.fixedFee;
      return tx.order.create({
        data: {
          listingId: listing.id,
          routeId: route.id,
          quantity,
          produceSubtotal,
          deliveryFee,
          totalPrice: produceSubtotal + deliveryFee,
          buyerName: input.buyerName.trim(),
          buyerPhone: normalizedBuyerPhone,
          destinationPark: route.destination,
          status: ORDER_STATUS.PENDING_FARMER_PREP,
        },
        include: ORDER_INCLUDE,
      });
    });

    await this.events.log(
      EVENT_TYPE.STATUS_CHANGE,
      `Order placed · ${order.buyerName} · ${formatQty(order.quantity)} ${order.listing.unit} ${order.listing.produce} → ${order.destinationPark} · locked ${formatNaira(order.totalPrice)}`,
      {
        orderId: order.id,
        source,
        produceSubtotal: order.produceSubtotal,
        deliveryFee: order.deliveryFee,
        totalPrice: order.totalPrice,
      },
    );
    await this.events.log(
      EVENT_TYPE.SMS_SIMULATED,
      `SMS → ${order.buyerName}: "VoiceCommerce order #${shortId(order.id)} confirmed. ${formatNaira(order.produceSubtotal)} produce + ${formatNaira(order.deliveryFee)} delivery = ${formatNaira(order.totalPrice)} locked. ETA ${order.route.estimatedTime} after hub QA."`,
      { orderId: order.id, to: order.buyerPhone },
    );

    if (appConfig.autoCallFarmer()) {
      this.notifyFarmer(order.id).catch((err) => this.logger.warn(`Auto farmer call failed: ${err.message}`));
    }
    return order;
  }

  async notifyFarmer(orderId: string): Promise<PlaceCallResult> {
    const order = await this.findOrThrow(orderId);
    if (order.status !== ORDER_STATUS.PENDING_FARMER_PREP) {
      throw new ConflictException(`Order is ${order.status}; farmer prep call only applies to PENDING_FARMER_PREP`);
    }
    return this.calls.placeCall({
      to: order.listing.farmerPhone,
      mode: 'farmer_prep',
      label: `Prep call to ${order.listing.farmerName} (${formatQty(order.quantity)} ${order.listing.unit} ${order.listing.produce})`,
      target: { orderId },
    });
  }

  /** PENDING_FARMER_PREP → EN_ROUTE_TO_HUB (voice tool or hub manual override). */
  async confirmFarmerPrep(orderId: string, dropoffWindow: string, source: ActionSource): Promise<OrderWithRelations> {
    const order = await this.findOrThrow(orderId);
    if (order.status !== ORDER_STATUS.PENDING_FARMER_PREP) {
      throw new ConflictException(`Order is already ${order.status}`);
    }
    const window = dropoffWindow?.trim() || 'Today';
    const updated = await this.prisma.order.update({
      where: { id: orderId },
      data: { status: ORDER_STATUS.EN_ROUTE_TO_HUB, farmerDropoffWindow: window },
      include: ORDER_INCLUDE,
    });
    await this.events.log(
      EVENT_TYPE.STATUS_CHANGE,
      `#${shortId(orderId)} → EN_ROUTE_TO_HUB · ${updated.listing.farmerName} drops off "${window}"${source === 'hub' ? ' (manual override)' : ''}`,
      { orderId, source, from: order.status, to: updated.status },
    );
    await this.events.log(
      EVENT_TYPE.SMS_SIMULATED,
      `SMS → ${updated.buyerName}: "Your ${updated.listing.produce.toLowerCase()} is on the way to ${HUB_NAME} for quality checks (drop-off ${window})."`,
      { orderId, to: updated.buyerPhone },
    );
    return updated;
  }

  /**
   * Manual QA gate: EN_ROUTE_TO_HUB → QA_VERIFIED, then immediately dials the route driver.
   * Calling again while QA_VERIFIED re-dials (useful if the driver missed the call).
   */
  async passQa(orderId: string) {
    let order = await this.findOrThrow(orderId);
    if (order.status === ORDER_STATUS.EN_ROUTE_TO_HUB) {
      order = await this.prisma.order.update({
        where: { id: orderId },
        data: { status: ORDER_STATUS.QA_VERIFIED },
        include: ORDER_INCLUDE,
      });
      await this.events.log(
        EVENT_TYPE.STATUS_CHANGE,
        `#${shortId(orderId)} → QA_VERIFIED · ${formatQty(order.quantity)} ${order.listing.unit} ${order.listing.produce} passed hub inspection`,
        { orderId, source: 'hub', from: ORDER_STATUS.EN_ROUTE_TO_HUB, to: ORDER_STATUS.QA_VERIFIED },
      );
    } else if (order.status !== ORDER_STATUS.QA_VERIFIED) {
      throw new ConflictException(
        order.status === ORDER_STATUS.PENDING_FARMER_PREP
          ? 'Goods have not been confirmed by the farmer yet (status PENDING_FARMER_PREP)'
          : `Order is already ${order.status}`,
      );
    }

    const driver =
      (await this.prisma.driver.findFirst({ where: { routeId: order.routeId, isAvailable: true }, orderBy: { name: 'asc' } })) ??
      (await this.prisma.driver.findFirst({ where: { routeId: order.routeId }, orderBy: { name: 'asc' } }));
    if (!driver) {
      await this.events.log(EVENT_TYPE.STATUS_CHANGE, `No driver seeded for ${order.destinationPark} — dispatch blocked`, { orderId });
      return { order, driver: null, call: null };
    }

    const call = await this.calls.placeCall({
      to: driver.phone,
      mode: 'dispatch',
      label: `Dispatch call to ${driver.name} (${order.destinationPark}, ${formatNaira(order.deliveryFee)} fixed)`,
      target: { orderId, driverId: driver.id },
    });
    return { order, driver, call };
  }

  /** QA_VERIFIED → DRIVER_ASSIGNED once the driver verbally accepts. */
  async assignDriver(orderId: string, driverId: string, pickupWindow: string, source: ActionSource): Promise<OrderWithRelations> {
    const order = await this.findOrThrow(orderId);
    if (order.status !== ORDER_STATUS.QA_VERIFIED) {
      throw new ConflictException(`Order must be QA_VERIFIED before assigning a driver (currently ${order.status})`);
    }
    const driver = await this.prisma.driver.findUnique({ where: { id: driverId } });
    if (!driver) throw new NotFoundException(`Driver ${driverId} not found`);
    if (driver.routeId !== order.routeId) {
      throw new BadRequestException(`${driver.name} does not run the ${order.destinationPark} route`);
    }
    const window = pickupWindow?.trim() || 'Within the hour';
    const [updated] = await this.prisma.$transaction([
      this.prisma.order.update({
        where: { id: orderId },
        data: { status: ORDER_STATUS.DRIVER_ASSIGNED, driverId, driverPickupWindow: window },
        include: ORDER_INCLUDE,
      }),
      this.prisma.driver.update({ where: { id: driverId }, data: { isAvailable: false } }),
    ]);

    await this.events.log(
      EVENT_TYPE.STATUS_CHANGE,
      `#${shortId(orderId)} → DRIVER_ASSIGNED · ${driver.name} picks up "${window}" for ${formatNaira(updated.deliveryFee)}`,
      { orderId, driverId, source, from: order.status, to: updated.status },
    );
    await this.events.log(
      EVENT_TYPE.SMS_SIMULATED,
      `SMS → ${updated.buyerName}: "Driver ${driver.name} (${driver.vehicleType}) collects your order at ${HUB_NAME} ${window}. Meet at ${updated.destinationPark}, ETA ${updated.route.estimatedTime}."`,
      { orderId, to: updated.buyerPhone },
    );
    await this.events.log(
      EVENT_TYPE.SMS_SIMULATED,
      `SMS → ${updated.listing.farmerName}: "Your ${updated.listing.produce.toLowerCase()} passed QA and has been dispatched to ${updated.destinationPark}. Payment of ${formatNaira(updated.produceSubtotal)} is being processed."`,
      { orderId, to: updated.listing.farmerPhone },
    );
    return updated;
  }
}
