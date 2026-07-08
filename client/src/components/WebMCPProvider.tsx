import React, { createContext, useContext, useMemo } from 'react';
import { useWebMCP } from '../hooks/useWebMCP.js';

interface WebMcpContextValue {
  supported: boolean;
  ready: boolean;
  error?: string;
}

const WebMcpContext = createContext<WebMcpContextValue>({ supported: false, ready: false });

export function WebMcpProvider({ children }: { children: React.ReactNode }) {
  const state = useWebMCP();
  const value = useMemo(() => state, [state.supported, state.ready, state.error]);

  return <WebMcpContext.Provider value={value}>{children}</WebMcpContext.Provider>;
}

export function useWebMcpContext(): WebMcpContextValue {
  return useContext(WebMcpContext);
}
