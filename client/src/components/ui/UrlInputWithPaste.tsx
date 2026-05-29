import { useState } from 'react';
import { ClipboardPaste } from 'lucide-react';

interface UrlInputWithPasteProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** Classes applied to the outer wrapper div (e.g. flex-1, w-full for layout) */
  wrapperClassName?: string;
}

/**
 * A URL input with an inline clipboard paste button positioned inside the
 * right edge. Drop-in replacement for `<input type="url">`.
 *
 * Pass layout classes (flex-1, w-full) via `wrapperClassName`.
 * All other props (className, value, onChange, etc.) go to the input element.
 */
export function UrlInputWithPaste({
  wrapperClassName,
  className,
  onChange,
  ...props
}: UrlInputWithPasteProps) {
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
      // clipboard access denied or unavailable — fail silently
    }
  };

  return (
    <div className={`relative ${wrapperClassName ?? ''}`}>
      {/* type="text" (not "url") so bare domains like "aivis.biz" are not
          rejected by native HTML5 validation before the app normalizes the
          scheme. inputMode="url" keeps the URL keyboard on mobile. Callers can
          still override any of these via props. */}
      <input
        type="text"
        inputMode="url"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        {...props}
        onChange={onChange}
        className={`${className ?? ''} pr-10`}
      />
      <button
        type="button"
        onClick={handlePaste}
        title="Paste from clipboard"
        aria-label="Paste URL from clipboard"
        className="absolute right-3 top-1/2 -translate-y-1/2 text-white/25 hover:text-white/60 transition-colors"
      >
        <ClipboardPaste
          className={`w-3.5 h-3.5 transition-colors ${pasted ? 'text-emerald-400' : ''}`}
        />
      </button>
    </div>
  );
}
