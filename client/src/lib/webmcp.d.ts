export { };

declare global {
    interface Document {
        modelContext?: ModelContext;
    }

    interface Navigator {
        modelContext?: ModelContext;
    }

    /**
     * ModelContext per the WebMCP spec (webmachinelearning.github.io/webmcp).
     */
    interface ModelContext {
        registerTool(
            tool: ModelContextTool,
            options?: ModelContextRegisterToolOptions,
        ): Promise<void>;
        getTools(options?: ModelContextGetToolOptions): Promise<RegisteredTool[]>;
        ontoolchange: ((ev: Event) => void) | null;
    }

    /**
     * ModelContextTool dictionary (WebMCP spec §4.2.1).
     */
    interface ModelContextTool {
        name: string;
        title?: string;
        description: string;
        inputSchema?: Record<string, unknown>;
        execute: (input: Record<string, unknown>) => Promise<unknown>;
        annotations?: ToolAnnotations;
    }

    /**
     * ToolAnnotations dictionary (WebMCP spec §4.2.1).
     */
    interface ToolAnnotations {
        readOnlyHint?: boolean;
        untrustedContentHint?: boolean;
    }

    /**
     * ModelContextRegisterToolOptions dictionary (WebMCP spec §4.2.2).
     */
    interface ModelContextRegisterToolOptions {
        signal?: AbortSignal;
        exposedTo?: string[];
    }

    /**
     * ModelContextGetToolOptions dictionary (WebMCP spec §4.2.3).
     */
    interface ModelContextGetToolOptions {
        fromOrigins?: string[];
    }

    /**
     * RegisteredTool dictionary (WebMCP spec §4.2.4).
     */
    interface RegisteredTool {
        name: string;
        title?: string;
        description: string;
        inputSchema?: string;
        window: Window;
        origin: string;
        annotations?: ToolAnnotations;
    }
}
