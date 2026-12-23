import type { CallResult, Driver, HubState, Listing, Order, PhoneAccount } from './types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }
  if (!res.ok) {
    const errObj = data as { message?: string | string[]; error?: string } | null;
    const msg = Array.isArray(errObj?.message)
      ? errObj.message.join(', ')
      : errObj?.message || errObj?.error || `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export const api = {
  getState: () => request<HubState>('/api/state'),

  loginWithPhone: (phone: string) =>
    request<PhoneAccount>('/api/auth/phone', {
      method: 'POST',
      body: JSON.stringify({ phone }),
    }),

  getAccount: (phone: string) =>
    request<PhoneAccount>(`/api/account?phone=${encodeURIComponent(phone)}`),

  placeOrder: (body: {
    listingId: string;
    routeId: string;
    quantity: number;
    buyerName: string;
    buyerPhone: string;
  }) => request<Order>('/api/orders', { method: 'POST', body: JSON.stringify(body) }),

  notifyFarmer: (orderId: string) =>
    request<CallResult>(`/api/orders/${encodeURIComponent(orderId)}/notify-farmer`, { method: 'POST' }),

  confirmFarmerManual: (orderId: string, dropoffWindow = 'Confirmed by hub staff') =>
    request<Order>(`/api/orders/${encodeURIComponent(orderId)}/confirm-farmer`, {
      method: 'POST',
      body: JSON.stringify({ dropoffWindow }),
    }),

  passQa: (orderId: string) =>
    request<{ order: Order; driver: Driver | null; call: CallResult | null }>(
      `/api/orders/${encodeURIComponent(orderId)}/pass-qa`,
      { method: 'POST' },
    ),

  checkInListing: (listingId: string) =>
    request<CallResult>(`/api/checkin/${encodeURIComponent(listingId)}`, { method: 'POST' }),

  updateFarmerDetails: (
    listingId: string,
    body: {
      farmerName: string;
      farmerPhone: string;
      location: string;
      availability: string;
      applyToAllFarmerListings: boolean;
    },
  ) =>
    request<{ listing: Listing; updatedCount: number }>(
      `/api/listings/${encodeURIComponent(listingId)}/farmer`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  resetDemo: () => request<{ ok: boolean }>('/api/reset', { method: 'POST' }),
};
