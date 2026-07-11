import { EventEmitter } from 'events';

type RedisOptions = Record<string, any>;

class RedisMock extends EventEmitter {
    private store: Map<string, string> = new Map();
    private closed = false;

    constructor(_urlOrOpts?: string | RedisOptions, _opts?: RedisOptions) {
        super();
        // Emulate async ready/connect lifecycle
        setImmediate(() => this.emit('connect'));
        setImmediate(() => this.emit('ready'));
    }

    async quit(): Promise<void> {
        this.closed = true;
        this.emit('end');
        return;
    }

    async disconnect(): Promise<void> {
        this.closed = true;
        this.emit('end');
        return;
    }

    // Minimal key-value operations used in tests
    async get(key: string): Promise<string | null> {
        return this.store.has(key) ? (this.store.get(key) as string) : null;
    }

    async set(key: string, value: string): Promise<'OK'> {
        this.store.set(key, value);
        return 'OK';
    }

    async del(key: string): Promise<number> {
        return this.store.delete(key) ? 1 : 0;
    }

    async incr(_key: string): Promise<number> {
        // naive increment: not persisted across restarts in mock
        return 1;
    }

    async hset(key: string, field: string, value: string): Promise<number> {
        const objKey = `__hash__:${key}`;
        const raw = JSON.parse(this.store.get(objKey) || '{}');
        raw[field] = value;
        this.store.set(objKey, JSON.stringify(raw));
        return 1;
    }

    async hgetall(key: string): Promise<Record<string, string>> {
        const objKey = `__hash__:${key}`;
        const raw = JSON.parse(this.store.get(objKey) || '{}');
        return raw;
    }

    async config(cmd: string, arg?: string): Promise<any> {
        // For eviction check used by the code, return an array-like result
        if (cmd === 'GET' && arg === 'maxmemory-policy') return ['maxmemory-policy', 'noeviction'];
        return null;
    }

    // Streams / pubsub minimal stubs
    async publish(_channel: string, _message: string): Promise<number> { return 0; }
    async subscribe(_channel: string): Promise<void> { return; }
    async xadd(_stream: string, _id: string, ..._args: any[]): Promise<string> { return '*'; }
    async xread(_opts: any): Promise<any> { return null; }

    // Provide a no-op eval to avoid runtime errors
    async eval(_script: string, _numKeys: number, ..._args: any[]): Promise<any> { return null; }
}

export default RedisMock;
