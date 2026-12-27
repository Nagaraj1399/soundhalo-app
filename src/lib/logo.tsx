export function SoundHaloLogo({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <circle
        cx="18"
        cy="18"
        r="15"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeOpacity="0.28"
        className="text-brand-500 dark:text-brand-400"
      />
      <circle
        cx="18"
        cy="18"
        r="10.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeOpacity="0.72"
        className="text-brand-500 dark:text-brand-400"
      />
      <circle
        cx="18"
        cy="18"
        r="4.5"
        fill="currentColor"
        className="text-brand-500 dark:text-brand-400"
      />
      <path
        d="M27.5 10.5C29.4 12.5 30.5 15.1 30.5 18C30.5 20.9 29.4 23.5 27.5 25.5"
        stroke="currentColor"
        className="text-brand-500 dark:text-brand-400"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
