import { useState } from 'react';
import { ClipboardPaste } from 'lucide-react';

interface TextInputWithPasteProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** Classes applied to the outer wrapper div (e.g. flex-1, w-full for layout) */
  wrapperClassName?: string;
  /** Show paste button (default true) */
  showPasteButton?: boolean;
}

/**
 * A text input with an inline clipboard paste button positioned inside the
 * right edge. Drop-in replacement for `<input type="text">`.
 *
 * Pass layout classes (flex-1, w-full) via `wrapperClassName`.
 * All other props (className, value, onChange, etc.) go to the input element.
 */
export function TextInputWithPaste({
  wrapperClassName,
  className,
  onChange,
  showPasteButton = true,
  ...props
}: TextInputWithPasteProps) {
  const [pasted, setPasted] = useState(false);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (onChange) {
        const fakeEvent = {
          target: { value: text },
        } as React.ChangeEvent<HTMLInputElement>;
        onChange(fakeEvent);
      }
      setPasted(true);
      setTimeout(() => setPasted(false), 1200);
    } catch {
      // clipboard access denied or unavailable, fail silently
    }
  };

  if (!showPasteButton) {
    return (
      <input
        type="text"
        {...props}
        onChange={onChange}
        className={className}
      />
    );
  }

  return (
    <div className={`relative ${wrapperClassName ?? ''}`}>
      <input
        type="text"
        {...props}
        onChange={onChange}
        className={`${className ?? ''} pr-10`}
      />
      <button
        type="button"
        onClick={handlePaste}
        title="Paste from clipboard"
        aria-label="Paste from clipboard"
        className="absolute right-3 top-1/2 -translate-y-1/2 text-white/25 hover:text-white/60 transition-colors"
      >
        <ClipboardPaste
          className={`w-3.5 h-3.5 transition-colors ${pasted ? 'text-emerald-400' : ''}`}
        />
      </button>
    </div>
  );
}
