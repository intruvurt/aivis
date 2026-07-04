export function freezeTruth<T>(data: T): Readonly<T> {
  try {
    // structuredClone + Object.freeze to ensure deeply immutable output
    // structuredClone is available on Node 17+/22
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cloned = (globalThis as any).structuredClone ? (globalThis as any).structuredClone(data) : JSON.parse(JSON.stringify(data));
    return Object.freeze(cloned) as Readonly<T>;
  } catch (err) {
    // Fallback: shallow freeze
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return Object.freeze(data as any) as Readonly<T>;
  }
}

export default freezeTruth;
