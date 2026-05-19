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
