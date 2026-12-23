import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api';
import type { PhoneAccount } from '../types';

interface Props {
  open: boolean;
  initialPhone?: string | null;
  onClose: () => void;
  onSignedIn: (account: PhoneAccount) => void;
}

export function PhoneLoginModal({ open, initialPhone, onClose, onSignedIn }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const phoneId = useId();

  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      setPhone(initialPhone ?? '');
      setError(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, initialPhone]);

  // Safari fallback for closedby="any"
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
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const account = await api.loginWithPhone(phone.trim());
      dialogRef.current?.close();
      onSignedIn(account);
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
      style={{ ['--sheet-max' as string]: '27rem' }}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      className="vc-sheet border border-canopy/10 bg-white p-0 text-ink shadow-2xl"
    >
      <div aria-hidden="true" className="sm:hidden flex justify-center pt-2.5">
        <span className="h-1 w-10 rounded-full bg-rule" />
      </div>
      <div className="p-5 sm:p-7 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <span className="inline-flex items-center rounded-full bg-canopy-tint px-2.5 py-0.5 text-[11px] font-semibold text-canopy">
              No password needed
            </span>
            <h1 id={titleId} className="text-xl font-extrabold text-ink">
              Sign in with your phone
            </h1>
            <p className="text-xs text-muted leading-relaxed">
              Enter the phone number you used when ordering to view your order history and live delivery tracking.
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close sign in dialog"
            className="rounded-full p-1.5 text-muted transition-colors hover:bg-cream hover:text-ink"
          >
            <svg className="h-5 w-5" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor={phoneId} className="block text-xs font-semibold text-ink">
              Phone Number
            </label>
            <span className="block text-[11px] text-muted mt-0.5">
              Accepts local Nigerian (0803 000 1122) or international (+234 / +1) numbers
            </span>
            <input
              id={phoneId}
              type="tel"
              required
              minLength={7}
              autoFocus
              autoComplete="tel"
              placeholder="0803 000 1122"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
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
            {submitting ? 'Looking up your orders…' : 'Continue with Phone'}
          </button>
        </form>
      </div>
    </dialog>
  );
}

