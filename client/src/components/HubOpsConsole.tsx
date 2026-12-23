import { useEffect, useState } from 'react';
import { api } from '../api';
import { formatClock, formatElapsedSla, formatNaira, formatQty, shortId, singularUnit } from '../format';
import type { EventType, HubState, Listing, Order, SimulatorLaunch } from '../types';
import { EditFarmerModal } from './EditFarmerModal';
import { RouteProgressRail } from './RouteProgressRail';

interface Props {
  state: HubState;
  onRefresh: () => Promise<void>;
  onOpenSimulator: (launch: SimulatorLaunch) => void;
  onToast: (message: string, tone?: 'ok' | 'warn' | 'err') => void;
}

const EVENT_PILL: Record<EventType, { label: string; cls: string }> = {
  CALL_INBOUND: { label: 'INBOUND', cls: 'bg-emerald-400/20 text-emerald-200 border-emerald-400/30' },
  CALL_OUTBOUND: { label: 'OUTBOUND', cls: 'bg-amber/25 text-amber border-amber/40' },
  TOOL_CALL: { label: 'TOOL', cls: 'bg-sky-400/20 text-sky-200 border-sky-400/30' },
  STATUS_CHANGE: { label: 'STATE', cls: 'bg-cream/15 text-cream border-cream/25' },
  SMS_SIMULATED: { label: 'SMS', cls: 'bg-lime-300/20 text-lime-200 border-lime-300/30' },
};

const ORDER_STATUS_STYLE: Record<Order['status'], { label: string; cls: string }> = {
  PENDING_FARMER_PREP: { label: 'PENDING_FARMER_PREP', cls: 'bg-amber-soft text-amber-deep border-amber/40' },
  EN_ROUTE_TO_HUB: { label: 'EN_ROUTE_TO_HUB', cls: 'bg-canopy-tint text-canopy-deep border-canopy/25' },
  QA_VERIFIED: { label: 'QA_VERIFIED', cls: 'bg-amber text-canopy-deep border-amber-deep/30' },
  DRIVER_ASSIGNED: { label: 'DRIVER_ASSIGNED', cls: 'bg-canopy text-cream border-canopy' },
};

export function HubOpsConsole({ state, onRefresh, onOpenSimulator, onToast }: Props) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedFilter, setFeedFilter] = useState<'ALL' | 'CALLS' | 'TOOLS' | 'STATUS' | 'SMS'>('ALL');
  const [resetting, setResetting] = useState(false);
  const [editingListing, setEditingListing] = useState<Listing | null>(null);

  // Smooth 1s elapsed-time SLA ticker
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  async function runAction(key: string, fn: () => Promise<void>) {
    setBusyKey(key);
    try {
      await fn();
      await onRefresh();
    } catch (err) {
      onToast((err as Error).message, 'err');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCallFarmer(order: Order) {
    await runAction(`farmer-${order.id}`, async () => {
      const res = await api.notifyFarmer(order.id);
      if (res.simulated) {
        onToast(`Twilio in simulation mode — opening Farmer Prep voice simulator for ${order.listing.farmerName}.`, 'warn');
        onOpenSimulator({
          mode: 'farmer_prep',
          orderId: order.id,
          title: `Farmer Prep · ${order.listing.farmerName} (#${shortId(order.id)})`,
        });
      } else if (res.ok) {
        onToast(`Dialing ${order.listing.farmerName} via Twilio Conversation Relay.`, 'ok');
      } else {
        onToast(`Twilio call failed: ${res.error}`, 'err');
      }
    });
  }

  async function handleConfirmFarmerManual(order: Order) {
    await runAction(`confirm-${order.id}`, async () => {
      await api.confirmFarmerManual(order.id, 'Confirmed by hub staff');
      onToast(`Order #${shortId(order.id)} marked EN_ROUTE_TO_HUB (manual hub override).`, 'ok');
    });
  }

  async function handlePassQa(order: Order) {
    await runAction(`qa-${order.id}`, async () => {
      const res = await api.passQa(order.id);
      if (!res.driver) {
        onToast(`QA verified, but no driver is registered for ${order.destinationPark}.`, 'warn');
        return;
      }
      if (res.call?.simulated) {
        onToast(`QA verified! Opening Driver Dispatch simulator for ${res.driver.name}.`, 'warn');
        onOpenSimulator({
          mode: 'dispatch',
          orderId: order.id,
          driverId: res.driver.id,
          title: `Dispatch · ${res.driver.name} → ${order.destinationPark}`,
        });
      } else if (res.call?.ok) {
        onToast(`QA passed — auto-dialing driver ${res.driver.name} (${formatNaira(order.deliveryFee)} fixed).`, 'ok');
      } else {
        onToast(`QA passed, but driver call failed: ${res.call?.error ?? 'unknown error'}`, 'err');
      }
    });
  }

  async function handleCheckStock(listingId: string, produce: string, farmerName: string) {
    await runAction(`checkin-${listingId}`, async () => {
      const res = await api.checkInListing(listingId);
      if (res.simulated) {
        onToast(`Opening Stock Check voice simulator for ${farmerName} (${produce}).`, 'warn');
        onOpenSimulator({
          mode: 'check_in',
          listingId,
          title: `Stock Check · ${produce} (${farmerName})`,
        });
      } else if (res.ok) {
        onToast(`Dialing ${farmerName} for live ${produce} stock check.`, 'ok');
      } else {
        onToast(`Stock check call failed: ${res.error}`, 'err');
      }
    });
  }

  async function handleReset() {
    setResetting(true);
    try {
      await api.resetDemo();
      await onRefresh();
      onToast('Demo database reset and re-seeded cleanly.', 'ok');
    } catch (err) {
      onToast((err as Error).message, 'err');
    } finally {
      setResetting(false);
    }
  }

  const filteredEvents = state.events.filter((e) => {
    if (feedFilter === 'ALL') return true;
    if (feedFilter === 'CALLS') return e.type === 'CALL_INBOUND' || e.type === 'CALL_OUTBOUND';
    if (feedFilter === 'TOOLS') return e.type === 'TOOL_CALL';
    if (feedFilter === 'STATUS') return e.type === 'STATUS_CHANGE';
    if (feedFilter === 'SMS') return e.type === 'SMS_SIMULATED';
    return true;
  });

  const kpis = [
    { label: 'Active Listings', value: String(state.metrics.activeListings), accent: false },
    { label: 'Verified Loads Today', value: String(state.metrics.verifiedLoadsToday), accent: false },
    { label: 'Awaiting QA', value: String(state.metrics.awaitingQa), accent: state.metrics.awaitingQa > 0 },
    { label: 'Assigned Drivers', value: String(state.metrics.assignedDrivers), accent: false },
    { label: 'Active Calls', value: String(state.metrics.activeCalls), liveDot: state.metrics.activeCalls > 0 },
  ];

  return (
    <div className="space-y-6">
      {/* Shift Telemetry Strip */}
      <section aria-label="Shift telemetry" className="rounded-2xl bg-canopy-deep text-cream p-4 sm:p-5 border border-canopy-mid">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber">
              Hub Mission Control · {state.hubName}
            </p>
            <h1 className="text-lg sm:text-xl font-bold text-cream mt-0.5">
              Shift Operations &amp; Voice Telemetry
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3 py-1 text-[11px] font-medium text-cream/90">
              <span
                className={`h-2 w-2 rounded-full ${
                  state.config.twilioLive ? 'bg-emerald-400' : 'bg-amber'
                }`}
              />
              {state.config.twilioLive ? 'Twilio Live' : 'Simulation Mode'}
            </span>
            <button
              type="button"
              onClick={() => onOpenSimulator({ mode: 'inbound', title: 'Inbound Voice Call Simulator' })}
              className="rounded-xl border border-amber/40 bg-amber/15 px-3 py-1.5 text-xs font-semibold text-amber transition-colors hover:bg-amber/25"
            >
              Voice Simulator
            </button>
            <button
              type="button"
              disabled={resetting}
              onClick={handleReset}
              className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-cream/85 transition-colors hover:bg-white/10 disabled:opacity-50"
            >
              {resetting ? 'Resetting…' : 'Reset Demo'}
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 sm:grid-cols-5 gap-2.5 sm:gap-3">
          {kpis.map((kpi, idx) => (
            <div
              key={kpi.label}
              className={`rounded-xl bg-white/5 border border-white/10 px-3.5 py-2.5 ${
                idx === kpis.length - 1 ? 'col-span-2 sm:col-span-1' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-medium text-cream/70">{kpi.label}</span>
                {kpi.liveDot && <span className="h-2 w-2 rounded-full bg-amber vc-pulse-amber" />}
              </div>
              <p
                className={`mt-1 font-display text-2xl font-extrabold tabular-nums ${
                  kpi.accent || kpi.liveDot ? 'text-amber' : 'text-cream'
                }`}
              >
                {kpi.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Main Split: Left (Order Queue + Inventory), Right (Sticky Live Telemetry Feed) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 min-w-0 space-y-6">
          {/* Order Queue */}
          <section aria-labelledby="queue-heading" className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 id="queue-heading" className="text-lg font-bold text-canopy-deep">
                Order Queue ({state.orders.length})
              </h2>
              <span className="text-xs text-muted">
                QA gate auto-dispatches route driver on click
              </span>
            </div>

            {state.orders.map((order) => {
              const style = ORDER_STATUS_STYLE[order.status];
              const activeCall = state.activeCalls.find((c) => c.orderId === order.id);
              const sla = formatElapsedSla(order.createdAt, nowMs);
              const slaClosed = order.status === 'DRIVER_ASSIGNED';

              return (
                <article
                  key={order.id}
                  className="vc-card rounded-3xl p-5 space-y-4"
                >
                  {/* Top Meta Row */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-muted">#{shortId(order.id)}</span>
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold ${style.cls}`}
                        >
                          {style.label}
                        </span>
                        {!slaClosed && (
                          <span
                            title="Elapsed time since order creation"
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                              sla.severity === 'urgent'
                                ? 'bg-alert/15 text-alert'
                                : sla.severity === 'warn'
                                  ? 'bg-amber-soft text-amber-deep'
                                  : 'bg-cream text-muted'
                            }`}
                          >
                            SLA {sla.label}
                          </span>
                        )}
                      </div>

                      <h3 className="mt-1.5 text-base font-bold text-canopy-deep">
                        {formatQty(order.quantity)} {order.listing.unit} {order.listing.produce}
                        <span className="font-normal text-muted"> · from {order.listing.farmerName} ({order.listing.location})</span>
                      </h3>
                      <p className="mt-0.5 text-xs text-muted">
                        Buyer <strong className="text-ink">{order.buyerName}</strong> →{' '}
                        <strong className="text-ink">{order.destinationPark}</strong> ({order.route.estimatedTime})
                      </p>
                    </div>

                    <div className="rounded-xl bg-cream/90 border border-rule/80 px-3 py-2 text-right">
                      <p className="font-display text-base font-extrabold tabular-nums text-canopy-deep">
                        {formatNaira(order.totalPrice)}
                      </p>
                      <p className="text-[11px] tabular-nums text-muted">
                        {formatNaira(order.produceSubtotal)} + {formatNaira(order.deliveryFee)} fee
                      </p>
                    </div>
                  </div>

                  {/* Compact 4-node progress rail */}
                  <RouteProgressRail order={order} activeCall={activeCall} compact variant="ops" />

                  {/* Operational Notes */}
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                    {order.farmerDropoffWindow && (
                      <span>
                        Farmer drop-off: <strong className="text-ink">{order.farmerDropoffWindow}</strong>
                      </span>
                    )}
                    {order.driver && (
                      <span>
                        Driver: <strong className="text-canopy-deep">{order.driver.name}</strong> ({order.driver.vehicleType})
                        {order.driverPickupWindow ? ` · pickup ${order.driverPickupWindow}` : ''}
                      </span>
                    )}
                  </div>

                  {/* State-Gated Actions */}
                  <div className="pt-3 border-t border-rule/80 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5">
                    <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full sm:w-auto">
                      {order.status === 'PENDING_FARMER_PREP' && (
                        <>
                          <button
                            type="button"
                            disabled={busyKey === `farmer-${order.id}`}
                            onClick={() => handleCallFarmer(order)}
                            className="w-full sm:w-auto rounded-xl bg-canopy px-4 py-2.5 sm:py-2 text-xs font-bold text-cream transition-colors hover:bg-canopy-mid disabled:opacity-50"
                          >
                            {busyKey === `farmer-${order.id}` ? 'Dialing…' : 'Call Farmer'}
                          </button>
                          <button
                            type="button"
                            disabled={busyKey === `confirm-${order.id}`}
                            onClick={() => handleConfirmFarmerManual(order)}
                            title="Manual demo override if the live farmer call fails"
                            className="w-full sm:w-auto rounded-xl border border-rule bg-white px-3.5 py-2.5 sm:py-2 text-xs font-semibold text-muted transition-colors hover:border-canopy/40 hover:text-ink disabled:opacity-50"
                          >
                            {busyKey === `confirm-${order.id}` ? 'Saving…' : 'Mark Farmer Confirmed'}
                          </button>
                        </>
                      )}

                      {order.status === 'EN_ROUTE_TO_HUB' && (
                        <button
                          type="button"
                          disabled={busyKey === `qa-${order.id}`}
                          onClick={() => handlePassQa(order)}
                          className="w-full sm:w-auto rounded-xl bg-amber px-4 py-2.5 sm:py-2 text-xs font-extrabold text-canopy-deep shadow-xs transition-colors hover:bg-amber/90 disabled:opacity-50"
                        >
                          {busyKey === `qa-${order.id}` ? 'Passing QA & Dialing…' : 'Pass QA & Dispatch Driver'}
                        </button>
                      )}

                      {order.status === 'QA_VERIFIED' && (
                        <>
                          <button
                            type="button"
                            disabled={busyKey === `qa-${order.id}`}
                            onClick={() => handlePassQa(order)}
                            className="w-full sm:w-auto rounded-xl bg-amber px-4 py-2.5 sm:py-2 text-xs font-bold text-canopy-deep transition-colors hover:bg-amber/90 disabled:opacity-50"
                          >
                            {busyKey === `qa-${order.id}` ? 'Re-dialing…' : 'Re-dial Route Driver'}
                          </button>
                          <span className="text-xs font-medium text-amber-deep">
                            QA passed — awaiting driver verbal acceptance
                          </span>
                        </>
                      )}

                      {order.status === 'DRIVER_ASSIGNED' && (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-canopy">
                          <svg className="h-4 w-4" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                            <path
                              fillRule="evenodd"
                              d="M8 14A6 6 0 108 2a6 6 0 000 12zm3.22-7.78a.75.75 0 00-1.06-1.06L7.25 8.07 5.84 6.66a.75.75 0 00-1.06 1.06l1.94 1.94a.75.75 0 001.06 0l3.44-3.44z"
                              clipRule="evenodd"
                            />
                          </svg>
                          Dispatched · Simulated SMS sent to buyer &amp; farmer
                        </span>
                      )}
                    </div>

                    {order.status === 'PENDING_FARMER_PREP' && (
                      <span className="text-[11px] text-muted">Pass QA unlocks after farmer confirms</span>
                    )}
                  </div>
                </article>
              );
            })}
          </section>

          {/* Produce Inventory & Check Stock */}
          <section aria-labelledby="inventory-heading" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="inventory-heading" className="text-lg font-bold text-canopy-deep">
                Available Produce ({state.listings.length})
              </h2>
              <span className="text-xs text-muted">Edit farmer contact or run live stock check</span>
            </div>

            {/* Mobile (< md): Clean Stacked Produce Cards (zero horizontal table push) */}
            <div className="md:hidden space-y-3">
              {state.listings.map((l) => (
                <article key={l.id} className="vc-card rounded-2xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-ink truncate">{l.produce}</h3>
                      <p className="text-xs text-muted truncate">
                        {l.farmerName} · {l.location}
                      </p>
                      <p className="font-mono text-[11px] text-muted/85 mt-0.5">{l.farmerPhone}</p>
                    </div>
                    <span
                      className={`shrink-0 inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                        l.status === 'SOLD_OUT'
                          ? 'bg-alert/15 text-alert'
                          : 'bg-canopy-tint text-canopy-deep'
                      }`}
                    >
                      {l.status === 'SOLD_OUT' ? 'SOLD OUT' : `${formatQty(l.quantity)} ${l.unit}`}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-rule/70">
                    <span className="font-display text-sm font-extrabold tabular-nums text-canopy-deep">
                      {formatNaira(l.pricePerUnit)}
                      <span className="font-sans text-[11px] font-medium text-muted">/{singularUnit(l.unit)}</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingListing(l)}
                        className="rounded-xl border border-rule bg-white px-3 py-2 text-xs font-semibold text-ink hover:bg-cream"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === `checkin-${l.id}`}
                        onClick={() => handleCheckStock(l.id, l.produce, l.farmerName)}
                        className="rounded-xl border border-canopy/30 bg-white px-3 py-2 text-xs font-semibold text-canopy-deep hover:bg-canopy hover:text-cream disabled:opacity-50"
                      >
                        {busyKey === `checkin-${l.id}` ? 'Dialing…' : 'Check Stock'}
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            {/* Desktop (md+): Crisp Produce Table */}
            <div className="hidden md:block vc-card rounded-3xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-cream/90 border-b border-rule text-[11px] uppercase tracking-wider text-muted">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Produce &amp; Farmer</th>
                      <th className="px-4 py-3 font-semibold">Stock</th>
                      <th className="px-4 py-3 font-semibold">Unit Price</th>
                      <th className="px-4 py-3 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule/70">
                    {state.listings.map((l) => (
                      <tr key={l.id} className="hover:bg-cream/40 transition-colors">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-ink">{l.produce}</div>
                          <div className="text-[11px] text-muted">
                            {l.farmerName} · {l.location}
                          </div>
                          <div className="font-mono text-[10px] text-muted/85">{l.farmerPhone}</div>
                        </td>
                        <td className="px-4 py-3 tabular-nums">
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 font-semibold ${
                              l.status === 'SOLD_OUT'
                                ? 'bg-alert/15 text-alert'
                                : 'bg-canopy-tint text-canopy-deep'
                            }`}
                          >
                            {l.status === 'SOLD_OUT' ? 'SOLD OUT' : `${formatQty(l.quantity)} ${l.unit}`}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-semibold tabular-nums text-ink">
                          {formatNaira(l.pricePerUnit)}/{singularUnit(l.unit)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingListing(l)}
                              className="rounded-lg border border-rule bg-white px-2.5 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-canopy/40 hover:bg-cream"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `checkin-${l.id}`}
                              onClick={() => handleCheckStock(l.id, l.produce, l.farmerName)}
                              className="rounded-lg border border-canopy/30 bg-white px-3 py-1.5 text-xs font-semibold text-canopy-deep transition-colors hover:bg-canopy hover:text-cream disabled:opacity-50"
                            >
                              {busyKey === `checkin-${l.id}` ? 'Dialing…' : 'Check Stock'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>

        {/* Right Column: Live Call & Tool Telemetry Feed */}
        <aside
          aria-labelledby="telemetry-heading"
          className="lg:col-span-5 min-w-0 lg:sticky lg:top-20 rounded-2xl bg-canopy-deep text-cream border border-canopy-mid shadow-md overflow-hidden flex flex-col max-h-[26rem] lg:max-h-[calc(100dvh-6.5rem)]"
        >
          <div className="px-4 py-3.5 border-b border-white/10 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-amber vc-pulse-amber" />
                <h2 id="telemetry-heading" className="text-sm font-bold text-cream">
                  Live Call &amp; Tool Telemetry
                </h2>
              </div>
              <span className="font-mono text-[11px] text-cream/65 tabular-nums">
                {filteredEvents.length} events
              </span>
            </div>

            {/* Active Calls Banner inside Telemetry */}
            {state.activeCalls.length > 0 && (
              <div className="rounded-xl border border-amber/40 bg-amber/15 px-3 py-2 space-y-1">
                {state.activeCalls.map((c) => (
                  <div key={c.callSid} className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-amber truncate">{c.label}</span>
                    <span className="font-mono text-[10px] uppercase text-cream/85 shrink-0">{c.status}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Filter Pills */}
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter telemetry events">
              {(['ALL', 'CALLS', 'TOOLS', 'STATUS', 'SMS'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFeedFilter(tab)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    feedFilter === tab
                      ? 'bg-amber text-canopy-deep'
                      : 'bg-white/5 text-cream/75 hover:bg-white/10 hover:text-cream'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          {/* Reverse-chronological log */}
          <ol className="flex-1 overflow-y-auto vc-scroll divide-y divide-white/8 px-4 py-2">
            {filteredEvents.map((ev) => {
              const pill = EVENT_PILL[ev.type] ?? { label: ev.type, cls: 'bg-white/10 text-cream border-white/20' };
              return (
                <li key={ev.id} className="py-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wide ${pill.cls}`}
                    >
                      {pill.label}
                    </span>
                    <time className="font-mono text-[10px] text-cream/55 tabular-nums">
                      {formatClock(ev.createdAt)}
                    </time>
                  </div>
                  <p className="text-xs leading-relaxed text-cream/90 break-words">{ev.message}</p>
                </li>
              );
            })}
            {filteredEvents.length === 0 && (
              <li className="py-8 text-center text-xs text-cream/60">No events match this filter yet.</li>
            )}
          </ol>
        </aside>
      </div>

      <EditFarmerModal
        listing={editingListing}
        allListings={state.listings}
        onClose={() => setEditingListing(null)}
        onSaved={(updated, updatedCount) => {
          setEditingListing(null);
          onRefresh();
          onToast(
            updatedCount > 1
              ? `Updated ${updated.farmerName}'s name & phone across ${updatedCount} listings.`
              : `Updated farmer details for ${updated.produce} (${updated.farmerName}).`,
            'ok',
          );
        }}
      />
    </div>
  );
}

