import { useId, useState } from 'react';
import { api } from '../api';
import {
  formatDisplayPhone,
  formatNaira,
  formatOrderDate,
  formatQty,
  produceImage,
  shortId,
  singularUnit,
} from '../format';
import type { Order, OrderDraft, PhoneAccount } from '../types';
import { RouteProgressRail } from './RouteProgressRail';

interface Props {
  account: PhoneAccount | null;
  onSignedIn: (account: PhoneAccount) => void;
  onSignOut: () => void;
  onSwitchPhone: () => void;
  onBrowseMarket: () => void;
  onReorder: (draft: OrderDraft) => void;
}

const FRIENDLY_STATUS: Record<Order['status'], { label: string; cls: string }> = {
  PENDING_FARMER_PREP: {
    label: 'Order Confirmed · Notifying Farmer',
    cls: 'bg-amber-soft text-amber-deep border-amber/30',
  },
  EN_ROUTE_TO_HUB: {
    label: 'Farmer Preparing · Heading to Jos Hub',
    cls: 'bg-canopy-tint text-canopy border-canopy/20',
  },
  QA_VERIFIED: {
    label: 'Quality Verified · Assigning Driver',
    cls: 'bg-amber/25 text-amber-deep border-amber/40',
  },
  DRIVER_ASSIGNED: {
    label: 'Driver Dispatched',
    cls: 'bg-canopy text-white border-canopy',
  },
};

export function MyOrdersView({
  account,
  onSignedIn,
  onSignOut,
  onSwitchPhone,
  onBrowseMarket,
  onReorder,
}: Props) {
  const inputId = useId();
  const [phoneInput, setPhoneInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'orders' | 'listings'>('orders');

  async function handleInlineLogin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const next = await api.loginWithPhone(phoneInput.trim());
      setPhoneInput('');
      onSignedIn(next);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  // Signed-out state: calm inline phone sign-in card
  if (!account) {
    return (
      <section className="mx-auto max-w-md py-10 sm:py-16">
        <div className="vc-card rounded-3xl p-7 sm:p-8 space-y-6">
          <div className="space-y-2 text-center">
            <div className="mx-auto h-12 w-12 rounded-2xl bg-canopy-tint flex items-center justify-center text-canopy">
              <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <h1 className="text-2xl font-extrabold text-ink">Track your orders</h1>
            <p className="text-xs sm:text-sm text-muted leading-relaxed">
              Enter your phone number — no password required. View past orders, live Jos Hub quality checks, and driver dispatch updates.
            </p>
          </div>

          <form onSubmit={handleInlineLogin} className="space-y-4">
            <div>
              <label htmlFor={inputId} className="block text-xs font-semibold text-ink">
                Phone Number
              </label>
              <span className="block text-[11px] text-muted mt-0.5">
                e.g. 0803 000 1122 or +1 555 010 0001
              </span>
              <input
                id={inputId}
                type="tel"
                required
                minLength={7}
                autoComplete="tel"
                placeholder="Enter your phone number"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                className="mt-2 w-full rounded-xl border border-rule bg-canvas px-4 py-3 text-base sm:text-sm font-medium text-ink placeholder:text-muted/50 focus:border-canopy focus:bg-white focus:outline-none focus:ring-2 focus:ring-canopy/15"
              />
              <p className="vc-error-msg mt-1 text-xs font-medium text-alert">
                Enter a valid phone number (at least 7 digits).
              </p>
            </div>

            {error && (
              <div role="alert" className="rounded-xl border border-alert/30 bg-alert/10 px-3.5 py-2.5 text-xs font-medium text-alert">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-canopy px-5 py-3 text-sm font-bold text-white shadow-xs transition-colors hover:bg-canopy-mid disabled:opacity-50"
            >
              {submitting ? 'Signing in…' : 'Continue with Phone'}
            </button>
          </form>

          <p className="text-center text-xs text-muted">
            New to VoiceCommerce?{' '}
            <button
              type="button"
              onClick={onBrowseMarket}
              className="font-semibold text-canopy underline underline-offset-4 hover:text-canopy-mid"
            >
              Browse fresh harvests
            </button>
          </p>
        </div>
      </section>
    );
  }

  const hasListings = account.farmerListings.length > 0;
  const currentTab = hasListings ? activeTab : 'orders';

  return (
    <div className="space-y-8">
      {/* Account Summary Header */}
      <section className="vc-card rounded-3xl p-6 sm:p-7 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="h-12 w-12 rounded-2xl bg-canopy text-white font-display font-extrabold text-lg flex items-center justify-center shrink-0">
              {(account.displayName?.[0] ?? '#').toUpperCase()}
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-ink leading-tight">
                {account.displayName ? `Welcome back, ${account.displayName}` : 'Your Orders & Tracking'}
              </h1>
              <p className="text-xs text-muted mt-0.5 font-mono">{formatDisplayPhone(account.phone)}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSwitchPhone}
              className="rounded-xl border border-canopy/15 bg-white px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:bg-cream"
            >
              Switch Number
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="rounded-xl px-3.5 py-2 text-xs font-semibold text-muted transition-colors hover:bg-cream hover:text-ink"
            >
              Sign Out
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="rounded-2xl bg-canvas border border-rule/80 px-4 py-3.5">
            <span className="text-xs text-muted">Active Orders</span>
            <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-canopy-deep">
              {account.summary.activeOrders}
            </p>
          </div>
          <div className="rounded-2xl bg-canvas border border-rule/80 px-4 py-3.5">
            <span className="text-xs text-muted">Dispatched</span>
            <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-ink">
              {account.summary.completedOrders}
            </p>
          </div>
          <div className="col-span-2 sm:col-span-1 rounded-2xl bg-canvas border border-rule/80 px-4 py-3.5">
            <span className="text-xs text-muted">Total Spent</span>
            <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-ink">
              {formatNaira(account.summary.totalSpent)}
            </p>
          </div>
        </div>
      </section>

      {/* Optional Buyer Orders / My Farm Listings Tabs */}
      {hasListings && (
        <div className="inline-flex rounded-2xl bg-white border border-canopy/10 p-1 shadow-xs">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
              currentTab === 'orders' ? 'bg-canopy text-white' : 'text-muted hover:text-ink'
            }`}
          >
            My Orders ({account.orders.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('listings')}
            className={`rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
              currentTab === 'listings' ? 'bg-canopy text-white' : 'text-muted hover:text-ink'
            }`}
          >
            My Farm Listings ({account.farmerListings.length})
          </button>
        </div>
      )}

      {/* Orders List */}
      {currentTab === 'orders' ? (
        <section aria-label="Your orders" className="space-y-4">
          {account.orders.length > 0 ? (
            account.orders.map((order) => {
              const status = FRIENDLY_STATUS[order.status];
              const activeCall = account.activeCalls.find((c) => c.orderId === order.id);
              const canReorder = order.listing.status === 'ACTIVE' && order.listing.quantity > 0;

              return (
                <article key={order.id} className="vc-card rounded-3xl p-5 sm:p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                    <div className="flex items-start gap-4 min-w-0">
                      <img
                        src={produceImage(order.listing.produce)}
                        alt={order.listing.produce}
                        className="h-16 w-16 rounded-2xl object-cover shrink-0 border border-rule/70"
                      />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-muted">#{shortId(order.id)}</span>
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${status.cls}`}
                          >
                            {status.label}
                          </span>
                        </div>
                        <h2 className="text-lg font-bold text-ink leading-snug">
                          {formatQty(order.quantity)} {order.listing.unit} {order.listing.produce}
                        </h2>
                        <p className="text-xs text-muted">
                          Placed {formatOrderDate(order.createdAt)} · To{' '}
                          <strong className="font-semibold text-ink">{order.destinationPark}</strong> ({order.route.estimatedTime})
                        </p>
                      </div>
                    </div>

                    <div className="flex sm:flex-col items-baseline sm:items-end justify-between gap-1 shrink-0">
                      <p className="font-display text-xl font-extrabold tabular-nums text-canopy-deep">
                        {formatNaira(order.totalPrice)}
                      </p>
                      <p className="text-[11px] tabular-nums text-muted">
                        {formatNaira(order.produceSubtotal)} produce + {formatNaira(order.deliveryFee)} delivery
                      </p>
                    </div>
                  </div>

                  {/* Live 4-step Tracker */}
                  <div className="rounded-2xl bg-canvas border border-rule/70 px-4 py-3.5">
                    <RouteProgressRail order={order} activeCall={activeCall} variant="customer" />
                  </div>

                  {/* Bottom Details + Reorder */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
                      <span>
                        Farmer: <strong className="font-semibold text-ink">{order.listing.farmerName}</strong> ({order.listing.location})
                      </span>
                      {order.farmerDropoffWindow && (
                        <span>
                          Jos Hub drop-off: <strong className="font-semibold text-ink">{order.farmerDropoffWindow}</strong>
                        </span>
                      )}
                      {order.driver && (
                        <span>
                          Driver: <strong className="font-semibold text-canopy-deep">{order.driver.name}</strong> ({order.driver.vehicleType})
                          {order.driverPickupWindow ? ` · ${order.driverPickupWindow}` : ''}
                        </span>
                      )}
                    </div>

                    {canReorder && (
                      <button
                        type="button"
                        onClick={() =>
                          onReorder({
                            listing: order.listing,
                            routeId: order.routeId,
                            quantity: order.quantity,
                          })
                        }
                        className="w-full sm:w-auto rounded-xl border border-canopy/20 bg-white px-4 py-2.5 sm:py-2 text-xs font-bold text-canopy transition-colors hover:bg-canopy hover:text-white"
                      >
                        Reorder
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          ) : (
            <div className="vc-card rounded-3xl p-12 text-center space-y-3">
              <h2 className="text-lg font-bold text-ink">No orders found for {formatDisplayPhone(account.phone)}</h2>
              <p className="text-xs text-muted max-w-md mx-auto leading-relaxed">
                Once you place an order on the Marketplace or by phone call with this number, it will appear here with live Jos Hub quality and dispatch tracking.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onBrowseMarket}
                  className="rounded-xl bg-canopy px-5 py-2.5 text-sm font-bold text-white hover:bg-canopy-mid"
                >
                  Browse Fresh Harvests
                </button>
              </div>
            </div>
          )}
        </section>
      ) : (
        /* Farmer's Own Listings Tab */
        <section aria-label="Your farm listings" className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {account.farmerListings.map((listing) => (
            <article key={listing.id} className="vc-card rounded-3xl p-5 flex items-center gap-4">
              <img
                src={produceImage(listing.produce)}
                alt={listing.produce}
                className="h-20 w-20 rounded-2xl object-cover shrink-0 border border-rule/70"
              />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-ink truncate">{listing.produce}</h3>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      listing.status === 'SOLD_OUT' ? 'bg-alert/10 text-alert' : 'bg-canopy-tint text-canopy'
                    }`}
                  >
                    {listing.status === 'SOLD_OUT' ? 'Sold Out' : `${formatQty(listing.quantity)} ${listing.unit}`}
                  </span>
                </div>
                <p className="text-xs text-muted">
                  {listing.location} · {listing.availability}
                </p>
                <p className="text-sm font-extrabold tabular-nums text-canopy-deep">
                  {formatNaira(listing.pricePerUnit)}
                  <span className="text-xs font-medium text-muted"> / {singularUnit(listing.unit)}</span>
                </p>
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}

