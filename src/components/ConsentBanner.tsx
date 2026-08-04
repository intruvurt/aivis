import { useEffect, useRef } from "react";

export default function ConsentBanner() {
  const bannerRef = useRef<HTMLDivElement>(null);
  const focusableRef = useRef<HTMLButtonElement[]>([]);

  useEffect(() => {
    if (localStorage.getItem("aivis_consent")) {
      return;
    }
    const bannerEl = bannerRef.current;
    if (!bannerEl) return;
    bannerEl.hidden = false;
    focusableRef.current[0]?.focus();

    const focusableEls = bannerEl.querySelectorAll("button");
    focusableRef.current = Array.from(focusableEls).map(
      (el) => el as HTMLButtonElement,
    );
  }, []);

  const close = (decision: "accepted" | "rejected") => {
    localStorage.setItem("aivis_consent", decision);
    if (bannerRef.current) {
      bannerRef.current.hidden = true;
    }
    // Here you can add calls to gtag or other analytics consent modes
  };

  return (
    <div
      id="consent-banner"
      role="dialog"
      aria-modal="true"
      aria-labelledby="consent-title"
      aria-describedby="consent-desc"
      ref={bannerRef}
      hidden
      style={{
        position: "fixed",
        top: 0,
        inset: 0,
        backgroundColor: "rgba(0, 0, 0, 0.75)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 9999,
      }}
    >
      <div
        className="consent-content"
        style={{
          background: "#111",
          padding: "2rem",
          borderRadius: "8px",
          width: "90%",
          maxWidth: "400px",
        }}
      >
        <h2 id="consent-title">Storage &amp; Analytics Preferences</h2>
        <p id="consent-desc">
          We use local storage for theme preference and analytics (PostHog,
          Clarity, GA) only after you accept. Necessary cookies are always on.
        </p>
        <div
          className="consent-actions"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "0.5rem",
            marginTop: "1rem",
          }}
        >
          <button
            type="button"
            onClick={() => close("accepted")}
            style={{
              padding: "0.75rem",
              backgroundColor: "#22d3ee",
              color: "#000",
              border: "none",
              borderRadius: "4px",
              cursor: "pointer",
            }}
          >
            Accept
          </button>
          <button
            type="button"
            onClick={() => close("rejected")}
            style={{
              padding: "0.75rem",
              backgroundColor: "#555",
              color: "#fff",
              border: "none",
              borderRadius: "4px",
              cursor: "pointer",
            }}
          >
            Reject non-essential
          </button>
          <button
            type="button"
            aria-label="Close"
            onClick={() => close("rejected")}
            style={{
              marginTop: "1rem",
              padding: "0.75rem",
              background: "none",
              border: "2px solid #999",
              borderRadius: "4px",
              cursor: "pointer",
              alignSelf: "flex-start",
            }}
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  );
}
// Focus trap and ESC handling would be added globally or via wrapper, omitted for brevity.
import { useEffect, useRef } from "react";

export default function ConsentBanner() {
  const bannerRef = useRef<HTMLDivElement>(null);
  const focusableRef = useRef<HTMLButtonElement[]>([]);

  useEffect(() => {
    if (localStorage.getItem("aivis_consent")) {
      return;
    }
    const bannerEl = bannerRef.current;
    if (!bannerEl) return;
    bannerEl.hidden = false;
    focusableRef.current[0]?.focus();

    const focusableEls = bannerEl.querySelectorAll("button");
    focusableRef.current = Array.from(focusableEls).map(
      (el) => el as HTMLButtonElement,
    );
  }, []);

  const close = (decision: "accepted" | "rejected") => {
    localStorage.setItem("aivis_consent", decision);
    if (bannerRef.current) {
      bannerRef.current.hidden = true;
    }
    // Here you can add calls to gtag or other analytics consent modes
  };

  return (
    <div
      id="consent-banner"
      role="dialog"
      aria-modal="true"
      aria-labelledby="consent-title"
      aria-describedby="consent-desc"
      ref={bannerRef}
      hidden
      style={{
        position: "fixed",
        top: 0,
        inset: 0,
        backgroundColor: "rgba(0, 0, 0, 0.75)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 9999,
      }}
    >
      <div
        className="consent-content"
        style={{
          background: "#111",
          padding: "2rem",
          borderRadius: "8px",
          width: "90%",
          maxWidth: "400px",
        }}
      >
        <h2 id="consent-title">Storage &amp; Analytics Preferences</h2>
        <p id="consent-desc">
          We use local storage for theme preference and analytics (PostHog,
          Clarity, GA) only after you accept. Necessary cookies are always on.
        </p>
        <div
          className="consent-actions"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "0.5rem",
            marginTop: "1rem",
          }}
        >
          <button
            type="button"
            onClick={() => close("accepted")}
            style={{
              padding: "0.75rem",
              backgroundColor: "#22d3ee",
              color: "#000",
              border: "none",
              borderRadius: "4px",
              cursor: "pointer",
            }}
          >
            Accept
          </button>
          <button
            type="button"
            onClick={() => close("rejected")}
            style={{
              padding: "0.75rem",
              backgroundColor: "#555",
              color: "#fff",
              border: "none",
              borderRadius: "4px",
              cursor: "pointer",
            }}
          >
            Reject non-essential
          </button>
          <button
            type="button"
            aria-label="Close"
            onClick={() => close("rejected")}
            style={{
              marginTop: "1rem",
              padding: "0.75rem",
              background: "none",
              border: "2px solid #999",
              borderRadius: "4px",
              cursor: "pointer",
              alignSelf: "flex-start",
            }}
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  );
}

// Focus trap and ESC handling would be added globally or via wrapper, omitted for brevity.
