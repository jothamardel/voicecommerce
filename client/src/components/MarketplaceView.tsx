import { useMemo, useState } from 'react';
import { formatNaira, formatQty, produceImage, singularUnit } from '../format';
import type { HubState, Listing, OrderDraft, SimulatorLaunch } from '../types';

interface Props {
  state: HubState;
  signedInPhone: string | null;
  onOrderDraft: (draft: OrderDraft) => void;
  onOpenVoice: (launch: SimulatorLaunch) => void;
  onOpenTrackOrders: () => void;
}

type SortKey = 'newest' | 'price_asc' | 'price_desc';

export function MarketplaceView({
  state,
  signedInPhone,
  onOrderDraft,
  onOpenVoice,
  onOpenTrackOrders,
}: Props) {
  const [query, setQuery] = useState('');
  const [selectedLocation, setSelectedLocation] = useState<string>('ALL');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>('newest');

  const locations = useMemo(() => {
    const set = new Set<string>();
    for (const l of state.listings) {
      if (l.location.trim()) set.add(l.location.trim());
    }
    return [...set].sort();
  }, [state.listings]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = state.listings.filter((l) => {
      if (selectedLocation !== 'ALL' && l.location.trim() !== selectedLocation) return false;
      if (verifiedOnly && l.verifiedLoads <= 0) return false;
      if (inStockOnly && (l.status === 'SOLD_OUT' || l.quantity <= 0)) return false;
      if (!q) return true;
      return (
        l.produce.toLowerCase().includes(q) ||
        l.location.toLowerCase().includes(q) ||
        l.farmerName.toLowerCase().includes(q) ||
        l.unit.toLowerCase().includes(q)
      );
    });

    if (sortBy === 'price_asc') return [...list].sort((a, b) => a.pricePerUnit - b.pricePerUnit);
    if (sortBy === 'price_desc') return [...list].sort((a, b) => b.pricePerUnit - a.pricePerUnit);
    return list;
  }, [state.listings, query, selectedLocation, verifiedOnly, inStockOnly, sortBy]);

  const lowestDeliveryFee = state.routes[0]?.fixedFee ?? 2500;

  function openCheckout(listing: Listing) {
    onOrderDraft({ listing });
  }

  return (
    <div className="space-y-9 sm:space-y-12 min-w-0">
      {/* Editorial Storefront Header + Search */}
      <section className="pt-1 sm:pt-2 space-y-5 sm:space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-5 sm:gap-6">
          <div className="max-w-2xl space-y-2.5 min-w-0">
            <div className="inline-flex items-center gap-2 rounded-full bg-canopy-tint px-3 py-1 text-[11px] sm:text-xs font-semibold text-canopy">
              <span className="h-1.5 w-1.5 rounded-full bg-canopy shrink-0" />
              <span className="truncate">{state.hubName} · Plateau State Hub</span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-ink leading-[1.14]">
              Farm to city by voice. No apps, no middlemen.
            </h1>
            <p className="text-sm sm:text-base text-muted leading-relaxed">
              Bridging rural infrastructure &amp; digital literacy gaps — bringing fresh farm produce direct from
              Plateau villages to city consumers with quality checks in Jos and locked fixed delivery rates.
            </p>
          </div>

          {/* Search Field (16px text-base on mobile prevents iOS Safari auto-zoom) */}
          <div className="w-full lg:w-[24rem] shrink-0">
            <label htmlFor="market-search" className="sr-only">
              Search produce, town, or farmer
            </label>
            <div className="relative">
              <svg
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted"
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M14.5 14.5L18 18M9 15.5a6.5 6.5 0 100-13 6.5 6.5 0 000 13z"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
              </svg>
              <input
                id="market-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search maize, tomatoes, Bokkos, farmer…"
                className="w-full rounded-2xl border border-canopy/12 bg-white py-3 pl-10 pr-4 text-base sm:text-sm text-ink placeholder:text-muted/65 shadow-xs transition-all focus:border-canopy focus:outline-none focus:ring-2 focus:ring-canopy/15"
              />
            </div>
          </div>
        </div>

        {/* Fixed Delivery Rate Ribbon: clean 2-col cards on mobile, single bar on sm+ */}
        <div className="rounded-2xl border border-canopy/8 bg-white/85 p-3.5 sm:px-4 sm:py-3 space-y-2.5 sm:space-y-0 sm:flex sm:flex-wrap sm:items-center sm:justify-between gap-3">
          <div className="space-y-2 sm:space-y-0 sm:flex sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-2 text-xs">
            <span className="font-semibold text-canopy-deep flex items-center gap-1.5">
              <svg className="h-4 w-4 text-canopy shrink-0" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path
                  d="M3 6.5h9.5v7H3v-7zm9.5 2h2.7l1.8 2.2v2.8h-4.5v-5zM6.5 15a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm8 0a1.5 1.5 0 110-3 1.5 1.5 0 010 3z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
              </svg>
              Fixed Delivery from Jos Hub
            </span>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 sm:contents">
              {state.routes.map((route) => (
                <span key={route.id} className="text-muted truncate">
                  <strong className="font-semibold text-ink">{route.destination.replace(/,\s*Jos$/i, '')}</strong>{' '}
                  <span className="tabular-nums font-medium text-canopy">{formatNaira(route.fixedFee)}</span>
                  <span className="hidden sm:inline text-muted/75"> · {route.estimatedTime}</span>
                </span>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenTrackOrders}
            className="text-xs font-semibold text-canopy hover:text-canopy-mid transition-colors shrink-0"
          >
            {signedInPhone ? 'View my orders →' : 'Track an order by phone →'}
          </button>
        </div>
      </section>

      {/* Filter & Sort Controls + Product Grid */}
      <section aria-labelledby="catalog-heading" className="space-y-4 sm:space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="catalog-heading" className="text-lg sm:text-xl font-extrabold text-ink">
            Available Produce
          </h2>
          <span className="text-xs text-muted">
            Direct farm-gate lots · updated live via phone calls
          </span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
          {/* Horizontally swipeable chip bar on mobile, wraps cleanly on sm+ */}
          <div className="flex flex-nowrap overflow-x-auto vc-no-scrollbar -mx-4 px-4 pb-0.5 sm:mx-0 sm:px-0 sm:pb-0 sm:flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedLocation('ALL');
                setVerifiedOnly(false);
                setInStockOnly(false);
              }}
              className={`shrink-0 rounded-full px-3.5 py-2 sm:py-1.5 text-xs font-semibold transition-colors ${
                selectedLocation === 'ALL' && !verifiedOnly && !inStockOnly
                  ? 'bg-canopy text-white'
                  : 'bg-white border border-canopy/10 text-muted hover:text-ink hover:border-canopy/25'
              }`}
            >
              All Harvests ({state.listings.length})
            </button>

            <button
              type="button"
              onClick={() => setInStockOnly((v) => !v)}
              className={`shrink-0 rounded-full px-3.5 py-2 sm:py-1.5 text-xs font-semibold transition-colors ${
                inStockOnly
                  ? 'bg-canopy text-white'
                  : 'bg-white border border-canopy/10 text-muted hover:text-ink hover:border-canopy/25'
              }`}
            >
              In Stock
            </button>

            <button
              type="button"
              onClick={() => setVerifiedOnly((v) => !v)}
              className={`shrink-0 rounded-full px-3.5 py-2 sm:py-1.5 text-xs font-semibold transition-colors ${
                verifiedOnly
                  ? 'bg-canopy text-white'
                  : 'bg-white border border-canopy/10 text-muted hover:text-ink hover:border-canopy/25'
              }`}
            >
              Verified Suppliers
            </button>

            {locations.map((loc) => (
              <button
                key={loc}
                type="button"
                onClick={() => setSelectedLocation((curr) => (curr === loc ? 'ALL' : loc))}
                className={`shrink-0 rounded-full px-3.5 py-2 sm:py-1.5 text-xs font-semibold transition-colors ${
                  selectedLocation === loc
                    ? 'bg-canopy text-white'
                    : 'bg-white border border-canopy/10 text-muted hover:text-ink hover:border-canopy/25'
                }`}
              >
                {loc}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
            <label htmlFor="market-sort" className="text-xs text-muted">
              Sort
            </label>
            <select
              id="market-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="rounded-xl border border-canopy/12 bg-white px-3 py-2 sm:py-1.5 text-sm sm:text-xs font-semibold text-ink focus:border-canopy focus:outline-none"
            >
              <option value="newest">Freshly Listed</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
            </select>
          </div>
        </div>

        {/* Product Cards */}
        {filtered.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {filtered.map((listing) => {
              const soldOut = listing.status === 'SOLD_OUT' || listing.quantity <= 0;
              const isVerified = listing.verifiedLoads > 0;

              return (
                <article
                  key={listing.id}
                  className={`group vc-card rounded-3xl overflow-hidden flex flex-col ${
                    soldOut ? 'opacity-75' : 'vc-card-hover'
                  }`}
                >
                  {/* Visual Produce Header */}
                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-cream">
                    <img
                      src={produceImage(listing.produce)}
                      alt={`${listing.produce} from ${listing.location}`}
                      loading="lazy"
                      className={`h-full w-full object-cover transition-transform duration-500 ease-out ${
                        soldOut ? 'grayscale-[45%]' : 'group-hover:scale-[1.04]'
                      }`}
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/35 via-black/10 to-transparent"
                    />

                    {/* Top-left Origin Tag */}
                    <span className="absolute top-3.5 left-3.5 inline-flex items-center gap-1 rounded-full bg-white/92 backdrop-blur-sm px-2.5 py-1 text-[11px] font-semibold text-ink shadow-xs">
                      <svg className="h-3 w-3 text-canopy" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                        <path
                          fillRule="evenodd"
                          d="M8 1.5A4.5 4.5 0 003.5 6c0 3.04 3.45 7.36 4.1 8.15a.52.52 0 00.8 0c.65-.79 4.1-5.11 4.1-8.15A4.5 4.5 0 008 1.5zm0 6.25a1.75 1.75 0 100-3.5 1.75 1.75 0 000 3.5z"
                          clipRule="evenodd"
                        />
                      </svg>
                      {listing.location}
                    </span>

                    {/* Top-right Verified or Sold Out Pill */}
                    {soldOut ? (
                      <span className="absolute top-3.5 right-3.5 rounded-full bg-ink/85 px-2.5 py-1 text-[11px] font-semibold text-white">
                        Sold Out
                      </span>
                    ) : isVerified ? (
                      <span
                        title={`${listing.verifiedLoads} quality-verified load${listing.verifiedLoads === 1 ? '' : 's'} delivered through Jos Hub`}
                        className="absolute top-3.5 right-3.5 inline-flex items-center gap-1 rounded-full bg-canopy/92 backdrop-blur-sm px-2.5 py-1 text-[11px] font-semibold text-white shadow-xs"
                      >
                        <svg className="h-3 w-3 text-amber" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                          <path
                            fillRule="evenodd"
                            d="M8 1.5l1.9 1.1 2.2-.1 1 2 1.4 1.7-.5 2.1.5 2.1-1.4 1.7-1 2-2.2-.1L8 14.5l-1.9-1.1-2.2.1-1-2-1.4-1.7.5-2.1-.5-2.1 1.4-1.7 1-2 2.2.1L8 1.5zm2.7 5.2a.75.75 0 00-1.06-1.06L7.25 8.03 6.36 7.14a.75.75 0 00-1.06 1.06l1.42 1.42a.75.75 0 001.06 0l2.92-2.92z"
                            clipRule="evenodd"
                          />
                        </svg>
                        Verified Supplier
                      </span>
                    ) : null}
                  </div>

                  {/* Card Body */}
                  <div className="p-5 flex-1 flex flex-col justify-between gap-5">
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="text-lg font-bold text-ink leading-snug">{listing.produce}</h3>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                            soldOut
                              ? 'bg-alert/10 text-alert'
                              : listing.quantity <= 5
                                ? 'bg-amber-soft text-amber-deep'
                                : 'bg-canopy-tint text-canopy'
                          }`}
                        >
                          {soldOut ? 'Out of stock' : `${formatQty(listing.quantity)} ${listing.unit} left`}
                        </span>
                      </div>

                      <p className="mt-1 text-xs text-muted">
                        Grown by <span className="font-medium text-ink">{listing.farmerName}</span> · {listing.availability}
                      </p>

                      {/* Price Row */}
                      <div className="mt-4 flex items-baseline justify-between gap-2">
                        <div>
                          <span className="font-display text-2xl font-extrabold tabular-nums text-canopy-deep">
                            {formatNaira(listing.pricePerUnit)}
                          </span>
                          <span className="ml-1 text-xs font-medium text-muted">
                            / {singularUnit(listing.unit)}
                          </span>
                        </div>
                        <span className="text-[11px] text-muted">
                          Delivery from <strong className="font-semibold text-ink">{formatNaira(lowestDeliveryFee)}</strong>
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={soldOut}
                      onClick={() => openCheckout(listing)}
                      className="w-full rounded-xl bg-canopy px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-canopy-mid active:scale-[0.99] disabled:bg-rule disabled:text-muted"
                    >
                      {soldOut ? 'Currently Unavailable' : 'Place Order'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="vc-card rounded-3xl p-12 text-center space-y-3">
            <p className="text-base font-bold text-ink">No matching harvests found</p>
            <p className="text-xs text-muted">Try clearing your search or location filters to see all available Plateau produce.</p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSelectedLocation('ALL');
                setVerifiedOnly(false);
                setInStockOnly(false);
              }}
              className="rounded-xl bg-canopy px-4 py-2 text-xs font-bold text-white hover:bg-canopy-mid"
            >
              Show All Harvests
            </button>
          </div>
        )}
      </section>

      {/* Quiet Marketplace Trust & Voice Ordering Band */}
      <section className="rounded-3xl border border-canopy/10 bg-white p-6 sm:p-8">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 items-center">
          <div className="space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-canopy">1 · Lock Price Upfront</span>
            <p className="text-xs text-muted leading-relaxed">
              See your exact produce subtotal plus fixed Jos Hub delivery fee before you confirm.
            </p>
          </div>
          <div className="space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-canopy">2 · Checked at Jos Hub</span>
            <p className="text-xs text-muted leading-relaxed">
              Farmers drop harvests at VoiceCommerce Center, Jos where staff inspect quality before dispatch.
            </p>
          </div>
          <div className="space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-canopy">3 · Track by Phone</span>
            <p className="text-xs text-muted leading-relaxed">
              Sign in with just your phone number anytime to see live prep, QA, and driver updates.
            </p>
          </div>
          <div className="rounded-2xl bg-canvas border border-rule/80 p-4 space-y-2.5">
            <p className="text-xs font-bold text-ink">Prefer ordering by phone call?</p>
            <p className="text-[11px] text-muted leading-snug">
              {state.config.twilioNumber
                ? `Dial ${state.config.twilioNumber} or try our interactive voice line.`
                : 'Try our interactive voice assistant right in your browser.'}
            </p>
            <button
              type="button"
              onClick={() => onOpenVoice({ mode: 'inbound', title: 'VoiceCommerce Phone Assistant' })}
              className="w-full rounded-xl bg-amber/90 px-3.5 py-2 text-xs font-bold text-canopy-deep transition-colors hover:bg-amber"
            >
              Talk to Voice Assistant
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
