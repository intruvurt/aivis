export { };

declare global {
    interface Navigator {
        modelContext?: ModelContext;
    }

    interface ModelContext {
        registerTool(tool: WebMcpToolDefinition): void;
    }

    interface WebMcpToolDefinition {
        name: string;
        description: string;
        inputSchema: Record<string, unknown>;
        handler: (params: unknown) => Promise<unknown>;
    }
}
