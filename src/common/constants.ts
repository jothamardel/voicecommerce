export const HUB_NAME = 'VoiceCommerce Center, Jos';

export const ORDER_STATUS = {
  PENDING_FARMER_PREP: 'PENDING_FARMER_PREP',
  EN_ROUTE_TO_HUB: 'EN_ROUTE_TO_HUB',
  QA_VERIFIED: 'QA_VERIFIED',
  DRIVER_ASSIGNED: 'DRIVER_ASSIGNED',
} as const;
export type OrderStatus = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];

export const LISTING_STATUS = {
  ACTIVE: 'ACTIVE',
  SOLD_OUT: 'SOLD_OUT',
} as const;
export type ListingStatus = (typeof LISTING_STATUS)[keyof typeof LISTING_STATUS];

export const EVENT_TYPE = {
  CALL_INBOUND: 'CALL_INBOUND',
  CALL_OUTBOUND: 'CALL_OUTBOUND',
  TOOL_CALL: 'TOOL_CALL',
  SMS_SIMULATED: 'SMS_SIMULATED',
  STATUS_CHANGE: 'STATUS_CHANGE',
} as const;
export type EventType = (typeof EVENT_TYPE)[keyof typeof EVENT_TYPE];

export const CALL_MODES = ['inbound', 'farmer_prep', 'dispatch', 'check_in'] as const;
export type CallMode = (typeof CALL_MODES)[number];

export function parseMode(value: unknown): CallMode {
  const v = String(value ?? '').trim();
  return (CALL_MODES as readonly string[]).includes(v) ? (v as CallMode) : 'inbound';
}

/** Where a state change originated — shown in the telemetry feed. */
export type ActionSource = 'web' | 'voice' | 'simulator' | 'hub' | 'system';
