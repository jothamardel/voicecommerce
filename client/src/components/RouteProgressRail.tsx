import type { ActiveCall, Order } from '../types';

interface Props {
  order: Order;
  activeCall?: ActiveCall;
  compact?: boolean;
  variant?: 'customer' | 'ops';
}

const CUSTOMER_STEPS = [
  { key: 'LISTED', label: 'Order Placed' },
  { key: 'EN_ROUTE_TO_HUB', label: 'Farmer Preparing' },
  { key: 'QA_VERIFIED', label: 'Checked at Jos Hub' },
  { key: 'DRIVER_ASSIGNED', label: 'Driver Dispatched' },
] as const;

const OPS_STEPS = [
  { key: 'LISTED', label: 'Listed' },
  { key: 'EN_ROUTE_TO_HUB', label: 'Farmer Prep @ Hub' },
  { key: 'QA_VERIFIED', label: 'QA Verified' },
  { key: 'DRIVER_ASSIGNED', label: 'Driver Dispatched' },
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

export function RouteProgressRail({ order, activeCall, compact = false, variant = 'customer' }: Props) {
  const steps = variant === 'ops' ? OPS_STEPS : CUSTOMER_STEPS;
  const doneIdx = currentIndex(order.status);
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
    if (idx === 0) return `From ${order.listing.location}`;
    if (idx === 1) {
      return order.farmerDropoffWindow
        ? `Drop-off ${order.farmerDropoffWindow}`
        : variant === 'ops'
          ? 'Awaiting farmer call'
          : 'Confirming with farmer';
    }
    if (idx === 2) return doneIdx >= 2 ? 'Quality passed' : 'Jos Hub inspection';
    if (idx === 3) {
      if (order.driver) return `${order.driver.name} · ${order.driverPickupWindow ?? 'Locked'}`;
      return order.destinationPark;
    }
    return '';
  };

  return (
    <div aria-label="Order delivery progress" className={compact ? 'py-1' : 'py-1.5'}>
      {/* Mobile (< sm): Crisp Vertical 4-Step Timeline (zero truncation, zero horizontal pressure) */}
      <ol className="sm:hidden space-y-0">
        {steps.map((step, idx) => {
          const isComplete = idx <= doneIdx;
          const isCurrent = idx === doneIdx;
          const isPulsing = idx === callTargetIdx;
          const isLast = idx === steps.length - 1;

          return (
            <li key={step.key} className="relative flex items-start gap-3 pb-3.5 last:pb-0">
              {!isLast && (
                <span
                  aria-hidden="true"
                  className={`absolute left-[11px] top-6 bottom-0 w-[2px] rounded-full ${
                    idx < doneIdx
                      ? 'bg-canopy'
                      : idx === doneIdx && (isPulsing || callTargetIdx === idx + 1)
                        ? 'bg-amber'
                        : 'bg-rule'
                  }`}
                />
              )}

              <span
                className={`relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-bold tabular-nums ${
                  isPulsing
                    ? 'border-amber bg-amber text-canopy-deep vc-pulse-amber'
                    : isComplete
                      ? 'border-canopy bg-canopy text-white'
                      : 'border-rule bg-white text-muted'
                }`}
              >
                {isComplete && !isPulsing ? (
                  <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="M3.5 8.5L6.5 11.5L12.5 4.5"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : (
                  idx + 1
                )}
              </span>

              <div className="min-w-0 flex-1 pt-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <p
                    className={`text-xs font-semibold leading-tight ${
                      isCurrent || isPulsing ? 'text-canopy-deep' : isComplete ? 'text-ink' : 'text-muted'
                    }`}
                  >
                    {step.label}
                  </p>
                  {isPulsing && (
                    <span className="inline-flex items-center rounded-full bg-amber-soft px-2 py-0.5 text-[10px] font-semibold text-amber-deep">
                      {activeCall ? 'Call live' : 'Assigning'}
                    </span>
                  )}
                </div>
                {!compact && (
                  <p className="mt-0.5 text-[11px] leading-snug text-muted">{subtext(idx)}</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {/* Desktop / Tablet (sm+): Horizontal 4-Node Hub-and-Spoke Rail */}
      <ol className="hidden sm:grid sm:grid-cols-4 gap-2 relative">
        {steps.map((step, idx) => {
          const isComplete = idx <= doneIdx;
          const isCurrent = idx === doneIdx;
          const isPulsing = idx === callTargetIdx;

          return (
            <li key={step.key} className="relative flex flex-col items-start min-w-0">
              {idx < steps.length - 1 && (
                <div
                  aria-hidden="true"
                  className={`absolute top-3 left-6 right-0 h-[2px] rounded-full transition-colors duration-300 ${
                    idx < doneIdx
                      ? 'bg-canopy'
                      : idx === doneIdx && (isPulsing || callTargetIdx === idx + 1)
                        ? 'bg-amber'
                        : 'bg-rule'
                  }`}
                />
              )}

              <div className="relative z-10 flex items-center gap-1.5">
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-bold tabular-nums transition-all duration-300 ${
                    isPulsing
                      ? 'border-amber bg-amber text-canopy-deep vc-pulse-amber'
                      : isComplete
                        ? 'border-canopy bg-canopy text-white'
                        : 'border-rule bg-white text-muted'
                  }`}
                >
                  {isComplete && !isPulsing ? (
                    <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path
                        d="M3.5 8.5L6.5 11.5L12.5 4.5"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  ) : (
                    idx + 1
                  )}
                </span>

                {isPulsing && (
                  <span className="inline-flex items-center rounded-full bg-amber-soft px-2 py-0.5 text-[10px] font-semibold text-amber-deep">
                    {activeCall ? 'In progress' : 'Assigning'}
                  </span>
                )}
              </div>

              <div className="mt-2 pr-2 min-w-0 w-full">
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
