declare module 'react-helmet-async' {
  import type { ReactNode } from 'react';

  interface HelmetProps {
    children?: ReactNode;
    defaultTitle?: string;
    titleTemplate?: string;
    onChangeClientState?: (newState: unknown) => void;
    base?: Record<string, unknown>;
    bodyAttributes?: Record<string, unknown>;
    htmlAttributes?: Record<string, unknown>;
    link?: Array<Record<string, string>>;
    meta?: Array<Record<string, string>>;
    noscript?: Array<Record<string, string>>;
    script?: Array<Record<string, string>>;
    style?: Array<Record<string, string>>;
    title?: string;
    prioritizeSeoTags?: boolean;
  }

  export function Helmet(props: HelmetProps): JSX.Element;

  interface HelmetProviderProps {
    children: ReactNode;
    context?: Record<string, unknown>;
  }
  export function HelmetProvider(props: HelmetProviderProps): JSX.Element;
}
