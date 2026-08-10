import { Check, RefreshCw } from 'lucide-react';

export type SyncButtonState = 'idle' | 'syncing' | 'synced';

export interface SyncButtonProps {
  state: SyncButtonState;
  /** Botão é só ícone: o nome acessível vem daqui, um por estado. */
  label: string;
  syncingLabel: string;
  syncedLabel: string;
  disabled?: boolean;
  onClick: () => void;
}

export default function SyncButton({
  state,
  label,
  syncingLabel,
  syncedLabel,
  disabled = false,
  onClick,
}: SyncButtonProps) {
  const accessibleLabel =
    state === 'syncing'
      ? syncingLabel
      : state === 'synced'
        ? syncedLabel
        : label;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || state === 'syncing'}
      aria-label={accessibleLabel}
      aria-busy={state === 'syncing'}
      title={accessibleLabel}
      className="inline-flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-accent text-accent-fg transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
    >
      {state === 'synced' ? (
        <Check className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
      ) : (
        <RefreshCw
          className={`h-5 w-5 ${state === 'syncing' ? 'animate-spin' : ''}`}
          strokeWidth={2}
          aria-hidden="true"
        />
      )}
    </button>
  );
}
