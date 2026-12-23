import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api';
import type { Listing } from '../types';

interface Props {
  listing: Listing | null;
  allListings: Listing[];
  onClose: () => void;
  onSaved: (listing: Listing, updatedCount: number) => void;
}

export function EditFarmerModal({ listing, allListings, onClose, onSaved }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const nameId = useId();
  const phoneId = useId();
  const locationId = useId();
  const availabilityId = useId();
  const scopeId = useId();

  const [farmerName, setFarmerName] = useState('');
  const [farmerPhone, setFarmerPhone] = useState('');
  const [location, setLocation] = useState('');
  const [availability, setAvailability] = useState('');
  const [applyToAll, setApplyToAll] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const siblingCount = listing
    ? allListings.filter(
        (other) =>
          other.id !== listing.id &&
          other.farmerPhone.trim() === listing.farmerPhone.trim() &&
          other.farmerName.trim().toLowerCase() === listing.farmerName.trim().toLowerCase(),
      ).length
    : 0;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (listing) {
      setFarmerName(listing.farmerName);
      setFarmerPhone(listing.farmerPhone);
      setLocation(listing.location);
      setAvailability(listing.availability);
      setApplyToAll(true);
      setError(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [listing]);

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

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!listing) return;
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await api.updateFarmerDetails(listing.id, {
        farmerName: farmerName.trim(),
        farmerPhone: farmerPhone.trim(),
        location: location.trim(),
        availability: availability.trim(),
        applyToAllFarmerListings: applyToAll,
      });
      dialogRef.current?.close();
      onSaved(res.listing, res.updatedCount);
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
      style={{ ['--sheet-max' as string]: '34rem' }}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      className="vc-sheet border border-canopy/10 bg-white p-0 text-ink shadow-2xl"
    >
      {listing && (
        <div className="flex flex-col">
          {/* Header */}
          <div className="flex items-start justify-between gap-4 bg-canopy px-5 sm:px-6 py-4 sm:py-5 text-cream rounded-t-3xl sm:rounded-t-2xl">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber">
                Hub Directory · Supplier Details
              </p>
              <h1 id={titleId} className="mt-1 text-xl font-bold leading-tight">
                Edit Farmer Details
              </h1>
              <p className="mt-1 text-xs text-cream/80">
                Listing: <strong className="text-cream">{listing.produce}</strong> · currently under {listing.farmerName}
              </p>
            </div>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="Close edit farmer modal"
              className="rounded-lg p-1.5 text-cream/80 transition-colors hover:bg-white/10 hover:text-cream focus-visible:outline-2 focus-visible:outline-amber"
            >
              <svg className="h-5 w-5" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-5">
            {/* Farmer Identity (can apply across all listings) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor={nameId} className="block text-xs font-semibold uppercase tracking-wider text-muted">
                  Farmer Name
                </label>
                <span className="block text-[11px] text-muted mt-0.5">Spoken by the voice agent on calls</span>
                <input
                  id={nameId}
                  type="text"
                  required
                  minLength={2}
                  autoFocus
                  value={farmerName}
                  onChange={(e) => setFarmerName(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-rule bg-white px-3.5 py-2.5 sm:py-2 text-base sm:text-sm font-medium text-ink focus:border-canopy focus:outline-none focus:ring-2 focus:ring-canopy/20"
                />
                <p className="vc-error-msg mt-1 text-xs font-medium text-alert">
                  Error: Enter a farmer name (at least 2 characters).
                </p>
              </div>

              <div>
                <label htmlFor={phoneId} className="block text-xs font-semibold uppercase tracking-wider text-muted">
                  Farmer Phone
                </label>
                <span className="block text-[11px] text-muted mt-0.5">E.164 format dialed on prep &amp; stock calls</span>
                <input
                  id={phoneId}
                  type="tel"
                  required
                  minLength={7}
                  placeholder="+2348030001122"
                  value={farmerPhone}
                  onChange={(e) => setFarmerPhone(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-rule bg-white px-3.5 py-2.5 sm:py-2 font-mono text-base sm:text-sm text-ink focus:border-canopy focus:outline-none focus:ring-2 focus:ring-canopy/20"
                />
                <p className="vc-error-msg mt-1 text-xs font-medium text-alert">
                  Error: Enter a valid phone number (at least 7 digits).
                </p>
              </div>
            </div>

            {/* Farmer-wide scope toggle */}
            <label
              htmlFor={scopeId}
              className="flex items-start gap-3 rounded-xl border border-rule bg-cream/80 px-3.5 py-3 cursor-pointer"
            >
              <input
                id={scopeId}
                type="checkbox"
                checked={applyToAll}
                onChange={(e) => setApplyToAll(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-rule accent-canopy"
              />
              <span className="text-xs leading-snug">
                <strong className="block font-semibold text-canopy-deep">
                  Apply name &amp; phone change to all listings by {listing.farmerName}
                </strong>
                <span className="block text-[11px] text-muted mt-0.5">
                  {siblingCount > 0
                    ? `Also updates ${siblingCount} other listing${siblingCount === 1 ? '' : 's'} by this farmer. Location and availability always stay on ${listing.produce} only.`
                    : `Currently ${listing.farmerName}'s only listing. Location and availability always apply to this listing only.`}
                </span>
              </span>
            </label>

            {/* Per-Listing Farm Details */}
            <div className="pt-1 border-t border-rule/70 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor={locationId} className="block text-xs font-semibold uppercase tracking-wider text-muted">
                  Location ({listing.produce} only)
                </label>
                <span className="block text-[11px] text-muted mt-0.5">Plateau State town or LGA</span>
                <input
                  id={locationId}
                  type="text"
                  required
                  minLength={2}
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-rule bg-white px-3.5 py-2.5 sm:py-2 text-base sm:text-sm text-ink focus:border-canopy focus:outline-none focus:ring-2 focus:ring-canopy/20"
                />
                <p className="vc-error-msg mt-1 text-xs font-medium text-alert">
                  Error: Enter a farm location (at least 2 characters).
                </p>
              </div>

              <div>
                <label
                  htmlFor={availabilityId}
                  className="block text-xs font-semibold uppercase tracking-wider text-muted"
                >
                  Availability ({listing.produce} only)
                </label>
                <span className="block text-[11px] text-muted mt-0.5">Harvest or pickup window</span>
                <input
                  id={availabilityId}
                  type="text"
                  required
                  minLength={2}
                  value={availability}
                  onChange={(e) => setAvailability(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-rule bg-white px-3.5 py-2.5 sm:py-2 text-base sm:text-sm text-ink focus:border-canopy focus:outline-none focus:ring-2 focus:ring-canopy/20"
                />
                <p className="vc-error-msg mt-1 text-xs font-medium text-alert">
                  Error: Enter availability details.
                </p>
              </div>
            </div>

            {error && (
              <div role="alert" className="rounded-lg border border-alert/30 bg-alert/10 px-3.5 py-2.5 text-xs font-medium text-alert">
                {error}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3 pt-1">
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                className="w-full sm:w-auto rounded-xl border border-rule bg-white px-4 py-3 sm:py-2 text-sm font-semibold text-ink transition-colors hover:bg-cream"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto rounded-xl bg-canopy px-5 py-3 sm:py-2 text-sm font-bold text-cream shadow-xs transition-colors hover:bg-canopy-mid disabled:opacity-50"
              >
                {submitting ? 'Saving…' : 'Save Details'}
              </button>
            </div>
          </form>
        </div>
      )}
    </dialog>
  );
}

