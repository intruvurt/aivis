export interface RedisClient {
    xadd(key: string, id: string | '*', ...args: any[]): Promise<string>;
    xrange(key: string, start: string, end: string): Promise<Array<[string, string[]]>>;
    hset(key: string, ...args: any[]): Promise<any>;
    hgetall(key: string): Promise<Record<string, string>>;
    del(key: string): Promise<any>;
    expire(key: string, seconds: number): Promise<any>;
    keys(pattern: string): Promise<string[]>;
}
declare const _default: {};
export default _default;
//# sourceMappingURL=redis.d.ts.map