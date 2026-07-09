// Temporary ambient module declarations for react-router-dom
// Purpose: silence TS errors in environments where type packages
// are not yet installed. Replace by installing proper types.

declare module 'react-router-dom' {
    // Minimal broadly-typed exports used across the app.
    export const Link: any;
    export const NavLink: any;
    export const Outlet: any;
    export const BrowserRouter: any;
    export const MemoryRouter: any;
    export const Routes: any;
    export const Route: any;
    export const Navigate: any;
    export function useLocation(): any;
    export function useNavigate(): any;
    export function useParams<T extends Record<string, string | undefined> = Record<string, string | undefined>>(): Readonly<T>;
    export function useSearchParams(): any;
    export function createBrowserRouter(...args: any[]): any;
    export function createRoutesFromElements(...args: any[]): any;
    export function renderMatches(...args: any[]): any;
    const _default: any;
    export default _default;
}
