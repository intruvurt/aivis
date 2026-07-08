import { useEffect, useState } from 'react';
import { initializeAivisWebMCPRegistration, isWebMcpSupported } from '../lib/webmcp.js';

export interface WebMcpState {
    supported: boolean;
    ready: boolean;
    error?: string;
}

export function useWebMCP(): WebMcpState {
    const [state, setState] = useState<WebMcpState>({ supported: false, ready: false });

    useEffect(() => {
        if (!isWebMcpSupported()) {
            setState({ supported: false, ready: false });
            return;
        }

        let isMounted = true;

        void initializeAivisWebMCPRegistration()
            .then(() => {
                if (isMounted) {
                    setState({ supported: true, ready: true });
                }
            })
            .catch((err) => {
                if (isMounted) {
                    setState({ supported: true, ready: false, error: String(err?.message || err) });
                    console.warn('[useWebMCP] registration failed:', err);
                }
            });

        return () => {
            isMounted = false;
        };
    }, []);

    return state;
}
