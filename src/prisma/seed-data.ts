import { PrismaClient } from '@prisma/client';

const HUB = 'VoiceCommerce Center, Jos';
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  await prisma.$transaction([
    prisma.eventLog.deleteMany(),
    prisma.order.deleteMany(),
    prisma.driver.deleteMany(),
    prisma.listing.deleteMany(),
    prisma.deliveryRoute.deleteMany(),
  ]);
}

/**
 * Seeds the hub-and-spoke demo: 4 fixed-fee routes out of the Jos hub, one driver per route,
 * 3 Plateau State listings, and two historical orders so the console has something to show.
 * Every farmer/driver phone points at DEMO_TARGET_PHONE so outbound calls ring the presenter.
 */
export async function seedDemoData(
  prisma: PrismaClient,
  demoPhone: string = process.env.DEMO_TARGET_PHONE?.trim() || '+15550100001',
): Promise<void> {
  const routeSpecs = [
    { destination: 'Terminus Park, Jos', fixedFee: 2500, estimatedTime: '35 min' },
    { destination: 'Rayfield, Jos', fixedFee: 3000, estimatedTime: '45 min' },
    { destination: 'Bukuru Park', fixedFee: 3500, estimatedTime: '55 min' },
    { destination: 'Abuja Utako Park', fixedFee: 18000, estimatedTime: '4–5 hrs' },
  ];
  const routes = [];
  for (const spec of routeSpecs) {
    routes.push(await prisma.deliveryRoute.create({ data: { origin: HUB, ...spec } }));
  }
  const [terminus, rayfield, bukuru, abuja] = routes;

  const driverSpecs = [
    { name: 'Musa Danjuma', routeId: terminus.id, vehicleType: 'Tricycle (Keke)' },
    { name: 'Ibrahim Pam', routeId: rayfield.id, vehicleType: 'Mini-van' },
    { name: 'Gyang Davou', routeId: bukuru.id, vehicleType: 'Pickup truck' },
    { name: 'Danladi Bitrus', routeId: abuja.id, vehicleType: 'Toyota Hiace' },
  ];
  const drivers = [];
  for (const spec of driverSpecs) {
    drivers.push(await prisma.driver.create({ data: { ...spec, phone: demoPhone } }));
  }
  const abujaDriver = drivers[3];

  const maize = await prisma.listing.create({
    data: {
      produce: 'Maize',
      quantity: 34,
      unit: 'bags',
      pricePerUnit: 62000,
      location: 'Bokkos',
      availability: 'Ready now',
      farmerName: 'Rifkatu Dung',
      farmerPhone: demoPhone,
      createdAt: minutesAgo(60 * 26),
    },
  });
  const tomatoes = await prisma.listing.create({
    data: {
      produce: 'Tomatoes',
      quantity: 21,
      unit: 'baskets',
      pricePerUnit: 18000,
      location: 'Jos South',
      availability: 'Harvested daily, mornings',
      farmerName: 'Pam Choji',
      farmerPhone: demoPhone,
      createdAt: minutesAgo(60 * 5),
    },
  });
  await prisma.listing.create({
    data: {
      produce: 'Irish Potatoes',
      quantity: 30,
      unit: 'bags',
      pricePerUnit: 45000,
      location: 'Barkin Ladi',
      availability: 'Available from Friday',
      farmerName: 'Lydia Gyang',
      farmerPhone: demoPhone,
      createdAt: minutesAgo(90),
    },
  });

  // Historical order #1 — fully dispatched to Abuja (makes Rifkatu a Verified Hub Supplier).
  await prisma.order.create({
    data: {
      listingId: maize.id,
      routeId: abuja.id,
      driverId: abujaDriver.id,
      quantity: 6,
      produceSubtotal: 6 * 62000,
      deliveryFee: abuja.fixedFee,
      totalPrice: 6 * 62000 + abuja.fixedFee,
      buyerName: 'Chiamaka Obi',
      buyerPhone: demoPhone,
      destinationPark: abuja.destination,
      farmerDropoffWindow: 'Today by 9am',
      driverPickupWindow: 'Today 11am',
      status: 'DRIVER_ASSIGNED',
      createdAt: minutesAgo(180),
    },
  });
  await prisma.driver.update({ where: { id: abujaDriver.id }, data: { isAvailable: false } });

  // Historical order #2 — farmer confirmed, goods heading to the hub, waiting for QA.
  await prisma.order.create({
    data: {
      listingId: tomatoes.id,
      routeId: terminus.id,
      quantity: 4,
      produceSubtotal: 4 * 18000,
      deliveryFee: terminus.fixedFee,
      totalPrice: 4 * 18000 + terminus.fixedFee,
      buyerName: 'Halima Yusuf',
      buyerPhone: demoPhone,
      destinationPark: terminus.destination,
      farmerDropoffWindow: 'Today by 2pm',
      status: 'EN_ROUTE_TO_HUB',
      createdAt: minutesAgo(22),
    },
  });

  const events: Array<{ type: string; message: string; at: number; metadata?: object }> = [
    { type: 'CALL_INBOUND', message: 'Inbound call · Lydia Gyang (farmer) connected', at: 92 },
    {
      type: 'TOOL_CALL',
      message: 'create_listing → 30 bags Irish Potatoes @ ₦45,000 · Barkin Ladi',
      at: 90,
      metadata: { tool: 'create_listing', source: 'voice' },
    },
    { type: 'STATUS_CHANGE', message: 'Order placed · Halima Yusuf · 4 baskets Tomatoes → Terminus Park, Jos · locked ₦74,500', at: 22 },
    { type: 'CALL_OUTBOUND', message: 'Prep call to Pam Choji connected', at: 20 },
    {
      type: 'TOOL_CALL',
      message: 'confirm_farmer_prep → drop-off "Today by 2pm"',
      at: 19,
      metadata: { tool: 'confirm_farmer_prep', source: 'voice' },
    },
    { type: 'STATUS_CHANGE', message: 'Tomatoes order → EN_ROUTE_TO_HUB (drop-off Today by 2pm)', at: 19 },
    { type: 'SMS_SIMULATED', message: 'SMS → Halima Yusuf: "Your tomatoes are on the way to VoiceCommerce Center, Jos for QA."', at: 19 },
    { type: 'STATUS_CHANGE', message: 'Demo data seeded · 4 routes · 4 drivers · 3 listings', at: 0 },
  ];
  for (const e of events) {
    await prisma.eventLog.create({
      data: {
        type: e.type,
        message: e.message,
        metadata: e.metadata ? JSON.stringify(e.metadata) : null,
        createdAt: minutesAgo(e.at),
      },
    });
  }
}

