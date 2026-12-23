export type OrderStatus =
  | 'PENDING_FARMER_PREP'
  | 'EN_ROUTE_TO_HUB'
  | 'QA_VERIFIED'
  | 'DRIVER_ASSIGNED';

export type ListingStatus = 'ACTIVE' | 'SOLD_OUT';

export type EventType =
  | 'CALL_INBOUND'
  | 'CALL_OUTBOUND'
  | 'TOOL_CALL'
  | 'SMS_SIMULATED'
  | 'STATUS_CHANGE';

export type CallMode = 'inbound' | 'farmer_prep' | 'dispatch' | 'check_in';

export interface DeliveryRoute {
  id: string;
  origin: string;
  destination: string;
  fixedFee: number;
  estimatedTime: string;
}

export interface Driver {
  id: string;
  name: string;
  phone: string;
  routeId: string;
  vehicleType: string;
  isAvailable: boolean;
  route?: DeliveryRoute;
}

export interface Listing {
  id: string;
  produce: string;
  quantity: number;
  unit: string;
  pricePerUnit: number;
  currency: string;
  location: string;
  availability: string;
  farmerName: string;
  farmerPhone: string;
  status: ListingStatus;
  createdAt: string;
  updatedAt: string;
  verifiedLoads: number;
}

export interface Order {
  id: string;
  listingId: string;
  routeId: string;
  driverId: string | null;
  quantity: number;
  produceSubtotal: number;
  deliveryFee: number;
  totalPrice: number;
  buyerName: string;
  buyerPhone: string;
  destinationPark: string;
  farmerDropoffWindow: string | null;
  driverPickupWindow: string | null;
  status: OrderStatus;
  createdAt: string;
  listing: Listing;
  route: DeliveryRoute;
  driver: Driver | null;
}

export interface EventLog {
  id: string;
  type: EventType;
  message: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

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

export interface HubMetrics {
  activeListings: number;
  verifiedLoadsToday: number;
  awaitingQa: number;
  pendingFarmerPrep: number;
  assignedDrivers: number;
  activeCalls: number;
  gmvToday: number;
}

export interface HubConfig {
  twilioLive: boolean;
  missingTwilioConfig: string[];
  aiLive: boolean;
  aiModel: string;
  autoCallFarmer: boolean;
  twilioNumber: string | null;
}

export interface HubState {
  hubName: string;
  serverTime: string;
  config: HubConfig;
  routes: DeliveryRoute[];
  drivers: Driver[];
  listings: Listing[];
  orders: Order[];
  events: EventLog[];
  activeCalls: ActiveCall[];
  metrics: HubMetrics;
}

export interface PhoneAccount {
  phone: string;
  displayName: string | null;
  orders: Order[];
  farmerListings: Listing[];
  activeCalls: ActiveCall[];
  summary: {
    totalOrders: number;
    activeOrders: number;
    completedOrders: number;
    totalSpent: number;
    farmerListingsCount: number;
  };
}

export interface OrderDraft {
  listing: Listing;
  routeId?: string;
  quantity?: number;
}

export interface CallResult {
  ok: boolean;
  simulated: boolean;
  mode: CallMode;
  target: { orderId?: string; listingId?: string; driverId?: string };
  callSid?: string;
  error?: string;
  reason?: string;
}

export interface SimulatorLaunch {
  mode: CallMode;
  orderId?: string;
  listingId?: string;
  driverId?: string;
  title?: string;
}
