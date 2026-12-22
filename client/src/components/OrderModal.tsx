import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api';
import { formatNaira, formatQty, singularUnit } from '../format';
import type { DeliveryRoute, Listing, Order } from '../types';

interface Props {
  listing: Listing | null;
  routes: DeliveryRoute[];
  onClose: () => void;
  onOrderPlaced: (order: Order) => void;
}

export function OrderModal({ listing, routes, onClose, onOrderPlaced }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const qtyId = useId();
  const nameId = useId();
  const phoneId = useId();

  const [quantity, setQuantity] = useState('2');
  const [routeId, setRouteId] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (listing) {
      setQuantity(String(Math.min(2, Math.max(1, Math.floor(listing.quantity)))));
      setRouteId((prev) => (routes.some((r) => r.id === prev) ? prev : routes[0]?.id ?? ''));
      setError(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [listing, routes]);

  // Safari fallback for closedby="any" light dismiss (Modern Web Guidance)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const selectedRoute = routes.find((r) => r.id === routeId) ?? routes[0];
  const numericQty = Math.max(0, Number(quantity) || 0);
  const produceSubtotal = listing ? Math.round(numericQty * listing.pricePerUnit) : 0;
  const deliveryFee = selectedRoute?.fixedFee ?? 0;
  const lockedTotal = produceSubtotal + deliveryFee;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!listing || !selectedRoute) return;
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const order = await api.placeOrder({
        listingId: listing.id,
        routeId: selectedRoute.id,
        quantity: Number(quantity),
        buyerName: buyerName.trim(),
        buyerPhone: buyerPhone.trim(),
      });
      setBuyerName('');
      setBuyerPhone('');
      dialogRef.current?.close();
      onOrderPlaced(order);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      className="w-[min(36rem,calc(100vw-2rem))] rounded-2xl border border-rule bg-paper p-0 text-ink shadow-2xl"
    >
      {listing && (
        <div className="flex flex-col">
          {/* Header */}
          <div className="flex items-start justify-between gap-4 bg-canopy px-6 py-5 text-cream rounded-t-2xl">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber">
                Upfront Price Lock · Jos Hub Dispatch
              </p>
              <h1 id={titleId} className="mt-1 text-xl font-bold leading-tight">
                Order {listing.produce}
              </h1>
              <p className="mt-1 text-xs text-cream/80">
                {listing.farmerName} · {listing.location} · {formatQty(listing.quantity)} {listing.unit} available @{' '}
                {formatNaira(listing.pricePerUnit)}/{singularUnit(listing.unit)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="Close order modal"
              className="rounded-lg p-1.5 text-cream/80 transition-colors hover:bg-white/10 hover:text-cream focus-visible:outline-2 focus-visible:outline-amber"
            >
              <svg className="h-5 w-5" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-5" noValidate={false}>
            {/* Quantity */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor={qtyId} className="block text-xs font-semibold uppercase tracking-wider text-muted">
                  Quantity ({listing.unit})
                </label>
                <span className="block text-[11px] text-muted mt-0.5">
                  Max {formatQty(listing.quantity)} {listing.unit} in stock
                </span>
                <input
                  id={qtyId}
                  type="number"
                  min={1}
                  max={listing.quantity}
                  step="any"
                  required
                  autoFocus
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-rule bg-white px-3 py-2 text-sm font-semibold tabular-nums text-ink focus:border-canopy focus:outline-none focus:ring-2 focus:ring-canopy/20"
                />
                <p className="vc-error-msg mt-1 text-xs font-medium text-alert">
                  Error: Enter a quantity between 1 and {formatQty(listing.quantity)}.
                </p>
              </div>

              <div className="rounded-xl border border-rule bg-cream/70 px-3.5 py-2.5 flex flex-col justify-center">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Route Origin</span>
                <span className="mt-0.5 text-sm font-semibold text-canopy-deep">VoiceCommerce Center, Jos</span>
                <span className="text-[11px] text-muted">Farmer drops off · Hub verifies QA</span>
              </div>
            </div>

            {/* Destination Route Rate Card */}
            <fieldset>
              <legend className="text-xs font-semibold uppercase tracking-wider text-muted">
                Select Fixed Hub-to-Park Delivery Route
              </legend>
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {routes.map((route) => {
                  const selected = route.id === selectedRoute?.id;
                  return (
                    <label
                      key={route.id}
                      className={`cursor-pointer rounded-xl border p-3 transition-all ${
                        selected
                          ? 'border-canopy bg-canopy-tint/70 ring-1 ring-canopy'
                          : 'border-rule bg-white hover:border-canopy/40'
                      }`}
                    >
                      <input
                        type="radio"
                        name="deliveryRoute"
                        value={route.id}
                        checked={selected}
                        onChange={() => setRouteId(route.id)}
                        className="sr-only"
                      />
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-semibold text-ink leading-tight">{route.destination}</span>
                        <span className="shrink-0 text-sm font-bold tabular-nums text-canopy-deep">
                          {formatNaira(route.fixedFee)}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted">
                        <span>Fixed rate</span>
                        <span className="rounded-full bg-cream px-2 py-0.5 font-medium text-ink">
                          ETA {route.estimatedTime}
                        </span>
                      </div>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {/* Live Upfront Price Breakdown Card */}
            <div className="rounded-xl bg-canopy-deep px-4 py-3.5 text-cream">
              <div className="flex items-center justify-between text-xs text-cream/80">
                <span>
                  Produce subtotal ({formatQty(numericQty)} {listing.unit} × {formatNaira(listing.pricePerUnit)})
                </span>
                <span className="font-semibold tabular-nums text-cream">{formatNaira(produceSubtotal)}</span>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-xs text-cream/80">
                <span>Fixed Hub-to-Park fee ({selectedRoute?.destination ?? '—'})</span>
                <span className="font-semibold tabular-nums text-cream">{formatNaira(deliveryFee)}</span>
              </div>
              <div className="mt-3 pt-2.5 border-t border-white/15 flex items-baseline justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-amber">
                    Locked All-In Total
                  </span>
                  {selectedRoute && (
                    <span className="ml-2 inline-flex items-center rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-cream">
                      ETA {selectedRoute.estimatedTime} post-QA
                    </span>
                  )}
                </div>
                <span className="font-display text-2xl font-extrabold tabular-nums text-amber transition-all">
                  {formatNaira(lockedTotal)}
                </span>
              </div>
            </div>

            {/* Buyer Contact */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor={nameId} className="block text-xs font-semibold uppercase tracking-wider text-muted">
                  Buyer Name
                </label>
                <span className="block text-[11px] text-muted mt-0.5">Used on hub dispatch sheet</span>
                <input
                  id={nameId}
                  type="text"
                  required
                  minLength={2}
                  autoComplete="name"
                  placeholder="e.g. Amina Bello"
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-rule bg-white px-3 py-2 text-sm text-ink placeholder:text-muted/60 focus:border-canopy focus:outline-none focus:ring-2 focus:ring-canopy/20"
                />
                <p className="vc-error-msg mt-1 text-xs font-medium text-alert">
                  Error: Enter the buyer name (at least 2 characters).
                </p>
              </div>
              <div>
                <label htmlFor={phoneId} className="block text-xs font-semibold uppercase tracking-wider text-muted">
                  Buyer Phone
                </label>
                <span className="block text-[11px] text-muted mt-0.5">Format: +2348012345678 or +1555...</span>
                <input
                  id={phoneId}
                  type="tel"
                  required
                  minLength={7}
                  autoComplete="tel"
                  placeholder="+2348030001122"
                  value={buyerPhone}
                  onChange={(e) => setBuyerPhone(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-rule bg-white px-3 py-2 text-sm text-ink placeholder:text-muted/60 focus:border-canopy focus:outline-none focus:ring-2 focus:ring-canopy/20"
                />
                <p className="vc-error-msg mt-1 text-xs font-medium text-alert">
                  Error: Enter a valid phone number for SMS confirmation.
                </p>
              </div>
            </div>

            {error && (
              <div role="alert" className="rounded-lg border border-alert/30 bg-alert/10 px-3.5 py-2.5 text-xs font-medium text-alert">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                className="rounded-lg border border-rule bg-white px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-cream"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || numericQty <= 0}
                className="rounded-lg bg-amber px-5 py-2.5 text-sm font-bold text-canopy-deep shadow-sm transition-all hover:bg-amber/90 disabled:opacity-50"
              >
                {submitting ? 'Locking Price…' : `Lock Price · ${formatNaira(lockedTotal)}`}
              </button>
            </div>
          </form>
        </div>
      )}
    </dialog>
  );
}

