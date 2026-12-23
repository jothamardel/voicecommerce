import { BadRequestException, Injectable, Logger, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { CallRegistry } from '../calls/call-registry.service';
import { OutboundCallService, PlaceCallResult } from '../calls/outbound-call.service';
import { EVENT_TYPE, HUB_NAME, LISTING_STATUS, ORDER_STATUS } from '../common/constants';
import { isValidPhone, normalizePhone, phonesMatch } from '../common/phone';
import { appConfig } from '../config';
import { EventsService } from '../prisma/events.service';
import { PrismaService } from '../prisma/prisma.service';
import { resetDatabase, seedDemoData } from '../prisma/seed-data';

const VERIFIED_STATUSES: string[] = [ORDER_STATUS.QA_VERIFIED, ORDER_STATUS.DRIVER_ASSIGNED];

@Injectable()
export class HubService implements OnApplicationBootstrap {
  private readonly logger = new Logger(HubService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly calls: OutboundCallService,
    private readonly registry: CallRegistry,
  ) {}

  /** Fresh deployments (e.g. a new Railway volume) get demo data automatically. */
  async onApplicationBootstrap(): Promise<void> {
    try {
      if ((await this.prisma.deliveryRoute.count()) === 0) {
        this.logger.log('Empty database detected — seeding demo data');
        await seedDemoData(this.prisma, appConfig.demoTargetPhone());
      }
    } catch (err) {
      this.logger.error(`Auto-seed failed (did you run "prisma db push"?): ${(err as Error).message}`);
    }
  }

  async getState() {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const [routes, drivers, listings, orders, events] = await Promise.all([
      this.prisma.deliveryRoute.findMany({ orderBy: { fixedFee: 'asc' } }),
      this.prisma.driver.findMany({ include: { route: true }, orderBy: { name: 'asc' } }),
      this.prisma.listing.findMany({ orderBy: [{ status: 'asc' }, { createdAt: 'desc' }] }),
      this.prisma.order.findMany({
        include: { listing: true, route: true, driver: true },
        orderBy: { createdAt: 'desc' },
        take: 60,
      }),
      this.prisma.eventLog.findMany({ orderBy: { createdAt: 'desc' }, take: 80 }),
    ]);

    // Data-backed reliability: loads from this farmer that passed hub QA.
    const verifiedBySupplier = new Map<string, number>();
    for (const o of orders) {
      if (!VERIFIED_STATUSES.includes(o.status)) continue;
      const key = supplierKey(o.listing.farmerName, o.listing.farmerPhone);
      verifiedBySupplier.set(key, (verifiedBySupplier.get(key) ?? 0) + 1);
    }

    const activeCalls = this.registry.list();
    const todays = orders.filter((o) => o.createdAt >= startOfDay);

    return {
      hubName: HUB_NAME,
      serverTime: new Date().toISOString(),
      config: {
        twilioLive: appConfig.twilioLive(),
        missingTwilioConfig: appConfig.missingTwilioConfig(),
        aiLive: appConfig.aiLive(),
        aiModel: appConfig.openai().model,
        autoCallFarmer: appConfig.autoCallFarmer(),
        twilioNumber: appConfig.twilio().phoneNumber ?? null,
      },
      routes,
      drivers,
      listings: listings.map((l) => ({
        ...l,
        verifiedLoads: verifiedBySupplier.get(supplierKey(l.farmerName, l.farmerPhone)) ?? 0,
      })),
      orders,
      events: events.map((e) => ({ ...e, metadata: safeJson(e.metadata) })),
      activeCalls,
      metrics: {
        activeListings: listings.filter((l) => l.status === LISTING_STATUS.ACTIVE).length,
        verifiedLoadsToday: todays.filter((o) => VERIFIED_STATUSES.includes(o.status)).length,
        awaitingQa: orders.filter((o) => o.status === ORDER_STATUS.EN_ROUTE_TO_HUB).length,
        pendingFarmerPrep: orders.filter((o) => o.status === ORDER_STATUS.PENDING_FARMER_PREP).length,
        assignedDrivers: orders.filter((o) => o.status === ORDER_STATUS.DRIVER_ASSIGNED).length,
        activeCalls: activeCalls.length,
        gmvToday: todays.reduce((sum, o) => sum + o.totalPrice, 0),
      },
    };
  }

  async getAccountByPhone(rawPhone: string) {
    if (!isValidPhone(rawPhone)) {
      throw new BadRequestException('Please enter a valid phone number (e.g. 0803 000 1122 or +2348030001122)');
    }
    const phone = normalizePhone(rawPhone);

    const [allListings, allOrders] = await Promise.all([
      this.prisma.listing.findMany({ orderBy: [{ status: 'asc' }, { createdAt: 'desc' }] }),
      this.prisma.order.findMany({
        include: { listing: true, route: true, driver: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const verifiedBySupplier = new Map<string, number>();
    for (const o of allOrders) {
      if (!VERIFIED_STATUSES.includes(o.status)) continue;
      const key = supplierKey(o.listing.farmerName, o.listing.farmerPhone);
      verifiedBySupplier.set(key, (verifiedBySupplier.get(key) ?? 0) + 1);
    }

    const orders = allOrders.filter((o) => phonesMatch(o.buyerPhone, phone));
    const farmerListings = allListings
      .filter((l) => phonesMatch(l.farmerPhone, phone))
      .map((l) => ({
        ...l,
        verifiedLoads: verifiedBySupplier.get(supplierKey(l.farmerName, l.farmerPhone)) ?? 0,
      }));

    const orderIds = new Set(orders.map((o) => o.id));
    const listingIds = new Set(farmerListings.map((l) => l.id));
    const activeCalls = this.registry
      .list()
      .filter((c) => (c.orderId && orderIds.has(c.orderId)) || (c.listingId && listingIds.has(c.listingId)));

    const displayName = orders[0]?.buyerName ?? farmerListings[0]?.farmerName ?? null;
    const completedOrders = orders.filter((o) => o.status === ORDER_STATUS.DRIVER_ASSIGNED).length;

    return {
      phone,
      displayName,
      orders,
      farmerListings,
      activeCalls,
      summary: {
        totalOrders: orders.length,
        activeOrders: orders.length - completedOrders,
        completedOrders,
        totalSpent: orders.reduce((sum, o) => sum + o.totalPrice, 0),
        farmerListingsCount: farmerListings.length,
      },
    };
  }

  async checkIn(listingId: string): Promise<PlaceCallResult> {
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing) throw new NotFoundException(`Listing ${listingId} not found`);
    return this.calls.placeCall({
      to: listing.farmerPhone,
      mode: 'check_in',
      label: `Stock check to ${listing.farmerName} (${listing.produce})`,
      target: { listingId },
    });
  }

  async reset(): Promise<void> {
    await resetDatabase(this.prisma);
    await seedDemoData(this.prisma, appConfig.demoTargetPhone());
    await this.events.log(EVENT_TYPE.STATUS_CHANGE, 'Demo reset by hub staff · data re-seeded', { source: 'hub' });
  }
}

const supplierKey = (name: string, phone: string) => `${name.trim().toLowerCase()}|${phone.trim()}`;

function safeJson(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

