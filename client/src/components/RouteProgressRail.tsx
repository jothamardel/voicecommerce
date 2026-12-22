import type { ActiveCall, Order } from '../types';

interface Props {
  order: Order;
  activeCall?: ActiveCall;
  compact?: boolean;
}

const STEPS = [
  { key: 'LISTED', label: 'Listed', detail: 'Farm stock live' },
  { key: 'EN_ROUTE_TO_HUB', label: 'Farmer Prep @ Hub', detail: 'Drop-off to Jos Hub' },
  { key: 'QA_VERIFIED', label: 'QA Verified', detail: 'Jos Hub inspection' },
  { key: 'DRIVER_ASSIGNED', label: 'Driver Dispatched', detail: 'Fixed-fee transit' },
] as const;

function currentIndex(status: Order['status']): number {
  switch (status) {
    case 'PENDING_FARMER_PREP':
      return 0;
    case 'EN_ROUTE_TO_HUB':
      return 1;
    case 'QA_VERIFIED':
      return 2;
    case 'DRIVER_ASSIGNED':
      return 3;
  }
}

export function RouteProgressRail({ order, activeCall, compact = false }: Props) {
  const doneIdx = currentIndex(order.status);
  // Active call pulses the node currently being advanced by voice (e.g. farmer_prep -> node 1, dispatch -> node 3)
  const callTargetIdx = activeCall
    ? activeCall.mode === 'farmer_prep'
      ? 1
      : activeCall.mode === 'dispatch'
        ? 3
        : doneIdx + 1
    : order.status === 'QA_VERIFIED'
      ? 3
      : -1;

  const subtext = (idx: number): string => {
    if (idx === 0) return order.listing.location;
    if (idx === 1) return order.farmerDropoffWindow ? `Drop-off ${order.farmerDropoffWindow}` : 'Awaiting farmer call';
    if (idx === 2) return doneIdx >= 2 ? 'Passed @ Jos Hub' : 'Pending hub QA';
    if (idx === 3) {
      if (order.driver) return `${order.driver.name} · ${order.driverPickupWindow ?? 'Locked'}`;
      return order.destinationPark;
    }
    return '';
  };

  return (
    <div aria-label="Order route progress" className={compact ? 'py-1' : 'py-2'}>
      <ol className="grid grid-cols-4 gap-2 relative">
        {STEPS.map((step, idx) => {
          const isComplete = idx <= doneIdx;
          const isCurrent = idx === doneIdx;
          const isPulsing = idx === callTargetIdx;

          return (
            <li key={step.key} className="relative flex flex-col items-start min-w-0">
              {/* Connector line to next node */}
              {idx < STEPS.length - 1 && (
                <div
                  aria-hidden="true"
                  className={`absolute top-3 left-6 right-[-0.5rem] h-[2px] transition-colors duration-300 ${
                    idx < doneIdx
                      ? 'bg-canopy'
                      : idx === doneIdx && (isPulsing || callTargetIdx === idx + 1)
                        ? 'bg-amber/80'
                        : 'bg-rule'
                  }`}
                />
              )}

              <div className="relative z-10 flex items-center gap-2">
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-bold tabular-nums transition-all duration-300 ${
                    isPulsing
                      ? 'border-amber bg-amber text-canopy-deep vc-pulse-amber'
                      : isComplete
                        ? 'border-canopy bg-canopy text-cream'
                        : 'border-rule bg-paper text-muted'
                  }`}
                >
                  {isComplete && !isPulsing ? (
                    <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path
                        d="M3.5 8.5L6.5 11.5L12.5 4.5"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  ) : (
                    idx + 1
                  )}
                </span>

                {isPulsing && (
                  <span className="hidden sm:inline-flex items-center rounded-full bg-amber-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-deep">
                    {activeCall ? 'Call live' : 'Dispatching'}
                  </span>
                )}
              </div>

              <div className="mt-2 pr-1 min-w-0 w-full">
                <p
                  className={`text-xs font-semibold leading-tight truncate ${
                    isCurrent || isPulsing ? 'text-canopy-deep' : isComplete ? 'text-ink' : 'text-muted'
                  }`}
                >
                  {step.label}
                </p>
                {!compact && (
                  <p className="mt-0.5 text-[11px] leading-snug text-muted truncate" title={subtext(idx)}>
                    {subtext(idx)}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

