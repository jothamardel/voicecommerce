import { formatNaira, formatQty, shortId, singularUnit } from '../format';
import type { ActiveCall, HubState, Listing, Order, SimulatorLaunch } from '../types';
import { RouteProgressRail } from './RouteProgressRail';

interface Props {
  state: HubState;
  onSelectListing: (listing: Listing) => void;
  onOpenSimulator: (launch: SimulatorLaunch) => void;
  onJumpToOps: () => void;
}

const STATUS_BADGE: Record<Order['status'], { label: string; cls: string }> = {
  PENDING_FARMER_PREP: { label: 'Pending Farmer Prep', cls: 'bg-amber-soft text-amber-deep border-amber/40' },
  EN_ROUTE_TO_HUB: { label: 'En Route to Jos Hub', cls: 'bg-canopy-tint text-canopy-deep border-canopy/25' },
  QA_VERIFIED: { label: 'QA Verified · Calling Driver', cls: 'bg-amber text-canopy-deep border-amber-deep/30' },
  DRIVER_ASSIGNED: { label: 'Driver Dispatched', cls: 'bg-canopy text-cream border-canopy' },
};

export function MarketplaceView({ state, onSelectListing, onOpenSimulator, onJumpToOps }: Props) {
  const activeCallForOrder = (orderId: string): ActiveCall | undefined =>
    state.activeCalls.find((c) => c.orderId === orderId);

  return (
    <div className="space-y-8">
      {/* Compact Hub-and-Spoke Hero Strip */}
      <section className="rounded-2xl bg-canopy text-cream p-6 md:p-7 shadow-sm border border-canopy-mid relative overflow-hidden">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-amber">
              <span className="h-2 w-2 rounded-full bg-amber" />
              Plateau State Hub-and-Spoke · {state.hubName}
            </div>
            <h1 className="mt-3 text-2xl md:text-3xl font-extrabold tracking-tight text-cream">
              Farm-gate produce, QA-checked in Jos, delivered at locked fixed rates.
            </h1>
            <p className="mt-2 text-sm text-cream/80 leading-relaxed">
              Farmers list harvests by phone call. Buyers order by voice or below with upfront hub-to-park fees locked before dispatch.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenSimulator({ mode: 'inbound', title: 'Inbound Voice Hotline (Farmer / Buyer)' })}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber px-4 py-2.5 text-sm font-bold text-canopy-deep shadow-sm transition-colors hover:bg-amber/90"
            >
              <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                <path d="M2 3.5A1.5 1.5 0 013.5 2h1.148a1.5 1.5 0 011.465 1.175l.716 3.223a1.5 1.5 0 01-1.052 1.767l-.933.267c-.41.117-.643.555-.48.95a11.542 11.542 0 006.254 6.254c.395.163.833-.07.95-.48l.267-.933a1.5 1.5 0 011.767-1.052l3.223.716A1.5 1.5 0 0118 15.352V16.5a1.5 1.5 0 01-1.5 1.5H15c-1.149 0-2.263-.15-3.326-.43A13.022 13.022 0 012.43 8.326 13.019 13.019 0 012 5V3.5z" />
              </svg>
              Call Voice Agent (Simulator)
            </button>
            <div className="rounded-xl border border-white/15 bg-canopy-deep/70 px-3.5 py-2 text-xs text-cream/85 text-center">
              {state.config.twilioNumber ? (
                <>
                  Twilio Hotline: <span className="font-mono font-semibold text-amber">{state.config.twilioNumber}</span>
                </>
              ) : (
                <span>Simulation Mode · Set Twilio env vars for PSTN</span>
              )}
            </div>
          </div>
        </div>

        {/* Fixed Hub Rate Cards */}
        <div className="mt-6 pt-5 border-t border-white/15 grid grid-cols-2 md:grid-cols-4 gap-3">
          {state.routes.map((route) => (
            <div key={route.id} className="rounded-xl bg-canopy-deep/65 border border-white/10 px-3.5 py-2.5">
              <p className="text-[11px] font-medium text-cream/70 truncate">Jos Hub → {route.destination}</p>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="font-display text-base font-bold tabular-nums text-amber">
                  {formatNaira(route.fixedFee)}
                </span>
                <span className="text-[11px] text-cream/75">{route.estimatedTime}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Live Produce Inventory */}
      <section aria-labelledby="produce-heading">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
          <div>
            <h2 id="produce-heading" className="text-xl font-bold text-canopy-deep">
              Live Harvest Listings
            </h2>
            <p className="text-xs text-muted mt-0.5">
              Updated live via farmer voice calls &amp; hub stock checks · All prices in NGN
            </p>
          </div>
          <span className="text-xs font-semibold text-canopy-deep bg-canopy-tint border border-canopy/15 rounded-full px-3 py-1 tabular-nums">
            {state.metrics.activeListings} active lots
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {state.listings.map((listing) => {
            const soldOut = listing.status === 'SOLD_OUT' || listing.quantity <= 0;
            const isVerified = listing.verifiedLoads > 0;

            return (
              <article
                key={listing.id}
                className={`rounded-2xl border bg-paper p-5 flex flex-col justify-between transition-all ${
                  soldOut ? 'border-rule/70 opacity-75' : 'border-rule hover:border-canopy/40 shadow-xs'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-bold text-canopy-deep leading-tight">{listing.produce}</h3>
                      <p className="mt-0.5 text-xs text-muted">
                        {listing.location}, Plateau State · {listing.availability}
                      </p>
                    </div>
                    {isVerified ? (
                      <span
                        title={`${listing.verifiedLoads} QA-verified hub load${listing.verifiedLoads === 1 ? '' : 's'}`}
                        className="inline-flex items-center gap-1 shrink-0 rounded-full border border-canopy/20 bg-canopy-tint px-2.5 py-1 text-[11px] font-semibold text-canopy-deep"
                      >
                        <svg className="h-3 w-3 text-canopy" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                          <path
                            fillRule="evenodd"
                            d="M8 1.5l1.9 1.1 2.2-.1 1 2 1.4 1.7-.5 2.1.5 2.1-1.4 1.7-1 2-2.2-.1L8 14.5l-1.9-1.1-2.2.1-1-2-1.4-1.7.5-2.1-.5-2.1 1.4-1.7 1-2 2.2.1L8 1.5zm2.7 5.2a.75.75 0 00-1.06-1.06L7.25 8.03 6.36 7.14a.75.75 0 00-1.06 1.06l1.42 1.42a.75.75 0 001.06 0l2.92-2.92z"
                            clipRule="evenodd"
                          />
                        </svg>
                        Verified Hub Supplier
                      </span>
                    ) : (
                      <span className="inline-flex shrink-0 rounded-full border border-rule bg-cream px-2.5 py-1 text-[11px] font-medium text-muted">
                        Plateau Supplier
                      </span>
                    )}
                  </div>

                  {/* Price & Stock Row */}
                  <div className="mt-4 flex items-baseline justify-between gap-3 rounded-xl bg-cream/80 border border-rule/70 px-3.5 py-3">
                    <div>
                      <span className="font-display text-2xl font-extrabold tabular-nums text-canopy-deep">
                        {formatNaira(listing.pricePerUnit)}
                      </span>
                      <span className="ml-1 text-xs font-medium text-muted">/ {singularUnit(listing.unit)}</span>
                    </div>
                    <div className="text-right">
                      <span
                        className={`block text-sm font-bold tabular-nums ${
                          soldOut ? 'text-alert' : 'text-ink'
                        }`}
                      >
                        {soldOut ? 'Sold out' : `${formatQty(listing.quantity)} ${listing.unit}`}
                      </span>
                      <span className="text-[11px] text-muted">in stock</span>
                    </div>
                  </div>

                  <p className="mt-3 text-xs text-muted">
                    Farmer: <span className="font-semibold text-ink">{listing.farmerName}</span>
                    {isVerified && (
                      <span className="ml-1.5 text-[11px] text-canopy">
                        · {listing.verifiedLoads} QA load{listing.verifiedLoads === 1 ? '' : 's'}
                      </span>
                    )}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-rule/70 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-muted">
                    Hub delivery from <strong className="text-ink">{formatNaira(state.routes[0]?.fixedFee ?? 2500)}</strong>
                  </span>
                  <button
                    type="button"
                    disabled={soldOut}
                    onClick={() => onSelectListing(listing)}
                    className="rounded-lg bg-canopy px-3.5 py-2 text-xs font-bold text-cream transition-colors hover:bg-canopy-mid disabled:bg-rule disabled:text-muted"
                  >
                    {soldOut ? 'Unavailable' : 'Order & Lock Fee'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Live Route Progress Rail (Active Orders) */}
      <section aria-labelledby="orders-rail-heading">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
          <div>
            <h2 id="orders-rail-heading" className="text-xl font-bold text-canopy-deep">
              Live Hub-and-Spoke Order Tracker
            </h2>
            <p className="text-xs text-muted mt-0.5">
              Every load passes through {state.hubName} before fixed-fee driver dispatch
            </p>
          </div>
          <button
            type="button"
            onClick={onJumpToOps}
            className="text-xs font-semibold text-canopy underline underline-offset-4 hover:text-canopy-mid"
          >
            Manage QA &amp; Dispatch in Hub Ops →
          </button>
        </div>

        <div className="space-y-3.5">
          {state.orders.map((order) => {
            const badge = STATUS_BADGE[order.status];
            const activeCall = activeCallForOrder(order.id);
            return (
              <div
                key={order.id}
                className="rounded-2xl border border-rule bg-paper p-5 shadow-xs space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-muted">#{shortId(order.id)}</span>
                      <h3 className="text-base font-bold text-canopy-deep">
                        {formatQty(order.quantity)} {order.listing.unit} {order.listing.produce}
                      </h3>
                      <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      Buyer <strong className="text-ink">{order.buyerName}</strong> · {order.listing.location} → Jos Hub →{' '}
                      <strong className="text-ink">{order.destinationPark}</strong> ({order.route.estimatedTime})
                    </p>
                  </div>

                  <div className="text-left sm:text-right">
                    <p className="font-display text-lg font-extrabold tabular-nums text-canopy-deep">
                      {formatNaira(order.totalPrice)}
                    </p>
                    <p className="text-[11px] tabular-nums text-muted">
                      {formatNaira(order.produceSubtotal)} produce + {formatNaira(order.deliveryFee)} fixed fee
                    </p>
                  </div>
                </div>

                <RouteProgressRail order={order} activeCall={activeCall} />
              </div>
            );
          })}

          {state.orders.length === 0 && (
            <div className="rounded-2xl border border-dashed border-rule bg-paper/60 p-8 text-center text-sm text-muted">
              No orders yet. Pick a listing above or place an order through the Voice Agent Simulator.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

