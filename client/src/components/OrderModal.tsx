import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api';
import { formatNaira, formatQty, produceImage, singularUnit } from '../format';
import type { DeliveryRoute, Order, OrderDraft } from '../types';

interface Props {
  draft: OrderDraft | null;
  routes: DeliveryRoute[];
  defaultBuyerName?: string | null;
  defaultBuyerPhone?: string | null;
  onClose: () => void;
  onOrderPlaced: (order: Order) => void;
}

export function OrderModal({
  draft,
  routes,
  defaultBuyerName,
  defaultBuyerPhone,
  onClose,
  onOrderPlaced,
}: Props) {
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

  const listing = draft?.listing ?? null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (draft) {
      const maxQty = Math.max(1, Math.floor(draft.listing.quantity));
      const desiredQty = draft.quantity ? Math.min(draft.quantity, maxQty) : Math.min(2, maxQty);
      setQuantity(String(desiredQty));
      setRouteId(
        draft.routeId && routes.some((r) => r.id === draft.routeId)
          ? draft.routeId
          : routes[0]?.id ?? '',
      );
      if (defaultBuyerName) setBuyerName((prev) => prev || defaultBuyerName);
      if (defaultBuyerPhone) setBuyerPhone(defaultBuyerPhone);
      setError(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [draft, routes, defaultBuyerName, defaultBuyerPhone]);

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
      style={{ ['--sheet-max' as string]: '36rem' }}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      className="vc-sheet border border-canopy/10 bg-white p-0 text-ink shadow-2xl"
    >
      {listing && (
        <div className="flex flex-col">
          {/* Mobile sheet drag handle */}
          <div aria-hidden="true" className="sm:hidden flex justify-center pt-2.5">
            <span className="h-1 w-10 rounded-full bg-rule" />
          </div>

          {/* Header with produce thumbnail */}
          <div className="flex items-center justify-between gap-3 border-b border-rule/80 px-5 sm:px-6 py-4 sm:py-5">
            <div className="flex items-center gap-3.5 min-w-0">
              <img
                src={produceImage(listing.produce)}
                alt={listing.produce}
                className="h-14 w-14 rounded-2xl object-cover shrink-0 border border-rule/60"
              />
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-canopy">
                  Locked Farm + Delivery Price
                </p>
                <h1 id={titleId} className="text-xl font-extrabold text-ink leading-tight truncate">
                  {listing.produce}
                </h1>
                <p className="text-xs text-muted truncate">
                  {listing.farmerName} · {listing.location} · {formatNaira(listing.pricePerUnit)}/
                  {singularUnit(listing.unit)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="Close checkout"
              className="rounded-full p-2 text-muted transition-colors hover:bg-cream hover:text-ink"
            >
              <svg className="h-5 w-5" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-5">
            {/* Quantity Stepper Row */}
            <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl bg-canvas border border-rule/80 p-4">
              <div className="flex-1 min-w-[9rem]">
                <label htmlFor={qtyId} className="block text-xs font-semibold text-ink">
                  Quantity ({listing.unit})
                </label>
                <span className="block text-[11px] text-muted mt-0.5">
                  {formatQty(listing.quantity)} {listing.unit} available right now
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
                  className="mt-2 w-full rounded-xl border border-rule bg-white px-3.5 py-2.5 sm:py-2 text-base sm:text-sm font-bold tabular-nums text-ink focus:border-canopy focus:outline-none focus:ring-2 focus:ring-canopy/15"
                />
                <p className="vc-error-msg mt-1 text-xs font-medium text-alert">
                  Enter a quantity between 1 and {formatQty(listing.quantity)}.
                </p>
              </div>

              <div className="text-right">
                <span className="block text-[11px] font-medium text-muted">Produce subtotal</span>
                <span className="font-display text-xl font-extrabold tabular-nums text-canopy-deep">
                  {formatNaira(produceSubtotal)}
                </span>
              </div>
            </div>

            {/* Destination Delivery Park */}
            <fieldset>
              <legend className="text-xs font-semibold text-ink">
                Choose Delivery Destination <span className="font-normal text-muted">(fixed rate from Jos Hub)</span>
              </legend>
              <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {routes.map((route) => {
                  const selected = route.id === selectedRoute?.id;
                  return (
                    <label
                      key={route.id}
                      className={`cursor-pointer rounded-2xl border p-3.5 transition-all ${
                        selected
                          ? 'border-canopy bg-canopy-tint/60 ring-1 ring-canopy'
                          : 'border-rule bg-white hover:border-canopy/35'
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
                        <span className="text-sm font-semibold text-ink leading-tight">
                          Jos Hub → {route.destination}
                        </span>
                        <span className="shrink-0 text-sm font-bold tabular-nums text-canopy-deep">
                          {formatNaira(route.fixedFee)}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-muted">Fixed fee · Est. {route.estimatedTime} post-QA</p>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {/* Buyer Contact */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor={nameId} className="block text-xs font-semibold text-ink">
                  Your Name
                </label>
                <span className="block text-[11px] text-muted mt-0.5">For park pickup &amp; order receipt</span>
                <input
                  id={nameId}
                  type="text"
                  required
                  minLength={2}
                  autoComplete="name"
                  placeholder="e.g. Amina Bello"
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-rule bg-white px-3.5 py-2.5 text-base sm:text-sm text-ink placeholder:text-muted/50 focus:border-canopy focus:outline-none focus:ring-2 focus:ring-canopy/15"
                />
                <p className="vc-error-msg mt-1 text-xs font-medium text-alert">
                  Enter your name (at least 2 characters).
                </p>
              </div>
              <div>
                <label htmlFor={phoneId} className="block text-xs font-semibold text-ink">
                  Phone Number
                </label>
                <span className="block text-[11px] text-muted mt-0.5">Used to sign in &amp; track this order</span>
                <input
                  id={phoneId}
                  type="tel"
                  required
                  minLength={7}
                  autoComplete="tel"
                  placeholder="0803 000 1122 or +234..."
                  value={buyerPhone}
                  onChange={(e) => setBuyerPhone(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-rule bg-white px-3.5 py-2.5 text-base sm:text-sm text-ink placeholder:text-muted/50 focus:border-canopy focus:outline-none focus:ring-2 focus:ring-canopy/15"
                />
                <p className="vc-error-msg mt-1 text-xs font-medium text-alert">
                  Enter a valid phone number so you can track your order.
                </p>
              </div>
            </div>

            {/* All-In Locked Total Summary */}
            <div className="rounded-2xl bg-canopy-deep px-5 py-4 text-cream">
              <div className="flex items-center justify-between text-xs text-cream/80">
                <span>
                  Produce Subtotal ({formatQty(numericQty)} {listing.unit} {listing.produce})
                </span>
                <span className="font-semibold tabular-nums text-cream">{formatNaira(produceSubtotal)}</span>
              </div>
              <div className="mt-1 flex items-center justify-between text-xs text-cream/80">
                <span>Delivery (Jos Hub → {selectedRoute?.destination ?? '—'})</span>
                <span className="font-semibold tabular-nums text-cream">+ {formatNaira(deliveryFee)}</span>
              </div>
              <div className="mt-3 pt-3 border-t border-white/15 flex items-baseline justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-amber">Locked Total</span>
                  {selectedRoute && (
                    <span className="ml-2 text-[11px] text-cream/70">· ETA {selectedRoute.estimatedTime}</span>
                  )}
                </div>
                <span className="font-display text-2xl font-extrabold tabular-nums text-white">
                  {formatNaira(lockedTotal)}
                </span>
              </div>
            </div>

            {error && (
              <div role="alert" className="rounded-xl border border-alert/30 bg-alert/10 px-4 py-2.5 text-xs font-medium text-alert">
                {error}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3 pt-1">
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                className="w-full sm:w-auto rounded-xl px-4 py-3 sm:py-2.5 text-sm font-semibold text-muted transition-colors hover:bg-cream hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || numericQty <= 0}
                className="w-full sm:w-auto rounded-xl bg-canopy px-6 py-3 sm:py-2.5 text-sm font-bold text-white shadow-sm transition-all hover:bg-canopy-mid disabled:opacity-50"
              >
                {submitting ? 'Confirming Order…' : `Confirm Order · ${formatNaira(lockedTotal)}`}
              </button>
            </div>
          </form>
        </div>
      )}
    </dialog>
  );
}
