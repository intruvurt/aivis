declare module 'puppeteer-core' {
  const puppeteer: {
    launch(options?: unknown): Promise<any>;
  };

  export type Browser = any;
  export type Page = any;
  export default puppeteer;
}

declare module '@sparticuz/chromium' {
  const chromium: {
    executablePath(): Promise<string>;
    args?: string[];
    defaultViewport?: Record<string, unknown>;
    headless?: boolean | 'shell';
  };

  export default chromium;
}

declare module '@modelcontextprotocol/sdk/server/mcp.js' {
  export class McpServer {
    constructor(config: { name: string; version: string });
    tool(
      name: string,
      description: string,
      inputSchema: unknown,
      handler: (params: any) => Promise<unknown> | unknown,
    ): void;
    connect(transport: unknown): Promise<void>;
  }
}

declare module '@modelcontextprotocol/sdk/server/stdio.js' {
  export class StdioServerTransport {
    constructor();
  }
}
