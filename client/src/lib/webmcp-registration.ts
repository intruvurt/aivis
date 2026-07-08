import { initializeAivisWebMCPRegistration } from './webmcp.js';

function initializeWebMCPRegistration(): void {
    if (typeof document === 'undefined') return;

    const runRegistration = () => {
        void initializeAivisWebMCPRegistration().catch((err) => {
            console.warn('[webmcp-registration] Tool registration failed:', err?.message || err);
        });
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', runRegistration);
    } else {
        runRegistration();
    }
}

initializeWebMCPRegistration();
