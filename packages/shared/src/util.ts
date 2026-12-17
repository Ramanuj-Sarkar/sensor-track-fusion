/** Exhaustiveness helper: a `switch` that misses a union member fails to compile here. */
export function assertNever(value: never, context = 'value'): never {
  throw new Error(`Unhandled ${context}: ${JSON.stringify(value)}`);
}
