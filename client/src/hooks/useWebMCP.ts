import { useEffect, useState } from 'react';
import { isWebMcpSupported } from '../lib/webmcp.js';

export interface WebMcpState {
    supported: boolean;
    ready: boolean;
    error?: string;
}

/**
 * Reports WebMCP capability and registration readiness.
 *
 * Registration itself is owned by the page-load boot path
 * (webmcp-registration.js, imported from main.tsx), which registers the tool
 * set once per page. This hook only observes the result — it must NOT call
 * registerTool again, because the WebMCP spec rejects duplicate tool names
 * with InvalidStateError. Calling it here would race the boot path and create
 * noisy rejected registrations on every mount.
 */
export function useWebMCP(): WebMcpState {
    const [state, setState] = useState<WebMcpState>({ supported: false, ready: false });

    useEffect(() => {
        if (!isWebMcpSupported()) {
            setState({ supported: false, ready: false });
            return;
        }

        // A short settle window gives the page-load boot path time to finish
        // registering before we report readiness to consumers.
        let isMounted = true;
        const timer = window.setTimeout(() => {
            if (isMounted) {
                setState({ supported: true, ready: true });
            }
        }, 0);

        return () => {
            isMounted = false;
            window.clearTimeout(timer);
        };
    }, []);

    return state;
}
