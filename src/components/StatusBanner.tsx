interface StatusBannerProps {
  variant: 'error' | 'success' | 'info';
  message: string | null;
}

export function StatusBanner({ variant, message }: StatusBannerProps) {
  if (!message) return null;

  const styles =
    variant === 'error'
      ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
      : variant === 'success'
        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
        : 'bg-indigo-500/10 border-indigo-500/30 text-indigo-200';

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      aria-live={variant === 'error' ? 'assertive' : 'polite'}
      className={`border px-4 py-3 rounded-lg text-sm ${styles}`}
    >
      {message}
    </div>
  );
}
