import { useState } from 'react';
import { ClipboardPaste } from 'lucide-react';

interface TextareaWithPasteProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Classes applied to the outer wrapper div (e.g. flex-1, w-full for layout) */
  wrapperClassName?: string;
  /** Show paste button (default true) */
  showPasteButton?: boolean;
}

/**
 * A textarea with an inline clipboard paste button positioned inside the
 * top-right corner. Drop-in replacement for `<textarea>`.
 *
 * Pass layout classes (flex-1, w-full) via `wrapperClassName`.
 * All other props (className, value, onChange, etc.) go to the textarea element.
 */
export function TextareaWithPaste({
  wrapperClassName,
  className,
  onChange,
  showPasteButton = true,
  ...props
}: TextareaWithPasteProps) {
  const [pasted, setPasted] = useState(false);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (onChange) {
        const fakeEvent = {
          target: { value: text },
        } as React.ChangeEvent<HTMLTextAreaElement>;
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
      <textarea
        {...props}
        onChange={onChange}
        className={className}
      />
    );
  }

  return (
    <div className={`relative ${wrapperClassName ?? ''}`}>
      <textarea
        {...props}
        onChange={onChange}
        className={`${className ?? ''} pr-10`}
      />
      <button
        type="button"
        onClick={handlePaste}
        title="Paste from clipboard"
        aria-label="Paste from clipboard"
        className="absolute right-3 top-3 text-white/25 hover:text-white/60 transition-colors"
      >
        <ClipboardPaste
          className={`w-3.5 h-3.5 transition-colors ${pasted ? 'text-emerald-400' : ''}`}
        />
      </button>
    </div>
  );
}
