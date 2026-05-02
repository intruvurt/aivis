interface SpinnerProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

/** Lightweight SVG spinner – replaces the 1.8 MB aivis-progress-spinner.png */
export default function Spinner({ className, size = 'md' }: SpinnerProps) {
  const sizeClass =
    className || (size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-8 w-8' : 'h-5 w-5');

  return (
    <svg
      className={`animate-spin ${sizeClass}`}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Loading"
    >
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z" />
    </svg>
  );
}
