type Receiver<TPayload = unknown, TResult = unknown> = (
    payload: TPayload,
) => Promise<TResult> | TResult;

export type MessageDelivery<T = unknown> =
    | {
        ok: true;
        topic: string;
        attempts: number;
        result: T;
    }
    | {
        ok: false;
        topic: string;
        attempts: number;
        reason: "receiving_end_not_found" | "timeout" | "handler_error";
        error: string;
    };

interface SendOptions {
    timeoutMs?: number;
    retries?: number;
}

const receivers = new Map<string, Receiver>();

export function registerReceiver<TPayload = unknown, TResult = unknown>(
    topic: string,
    receiver: Receiver<TPayload, TResult>,
): void {
    receivers.set(topic, receiver as Receiver);
}

export function unregisterReceiver(topic: string): void {
    receivers.delete(topic);
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new Error(`Message handler timed out after ${timeoutMs}ms`));
        }, timeoutMs);

        promise
            .then((value) => {
                clearTimeout(timer);
                resolve(value);
            })
            .catch((error: unknown) => {
                clearTimeout(timer);
                reject(error);
            });
    });
}

export async function sendMessage<TPayload = unknown, TResult = unknown>(
    topic: string,
    payload: TPayload,
    options: SendOptions = {},
): Promise<MessageDelivery<TResult>> {
    const timeoutMs = options.timeoutMs ?? 4000;
    const retries = Math.max(0, options.retries ?? 1);

    for (let attempt = 1; attempt <= retries + 1; attempt += 1) {
        const receiver = receivers.get(topic);

        if (!receiver) {
            if (attempt <= retries) continue;

            return {
                ok: false,
                topic,
                attempts: attempt,
                reason: "receiving_end_not_found",
                error:
                    "Could not establish connection. Receiving end does not exist for requested topic.",
            };
        }

        try {
            const result = await withTimeout(
                Promise.resolve(receiver(payload) as TResult),
                timeoutMs,
            );

            return {
                ok: true,
                topic,
                attempts: attempt,
                result,
            };
        } catch (error: unknown) {
            const message =
                error instanceof Error ? error.message : "Unknown message handling error";

            if (/timed out/i.test(message)) {
                if (attempt <= retries) continue;

                return {
                    ok: false,
                    topic,
                    attempts: attempt,
                    reason: "timeout",
                    error: message,
                };
            }

            if (attempt <= retries) continue;

            return {
                ok: false,
                topic,
                attempts: attempt,
                reason: "handler_error",
                error: message,
            };
        }
    }

    return {
        ok: false,
        topic,
        attempts: retries + 1,
        reason: "handler_error",
        error: "Message delivery failed after retries",
    };
}
