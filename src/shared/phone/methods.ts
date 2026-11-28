import type { Engine } from "../engine";

/**
 * Everything a phone may ask the desktop, as data. The bridge refuses any
 * other method, and refuses to start with a handler that is not here or that
 * writes. Each later phone issue adds its calls here and a handler in
 * src/bun/index.ts. Until secure pairing (#451) none of them may write.
 */
export const PHONE_METHODS = {
	hello: { writes: false },
	listRepositories: { writes: false },
	listTerminals: { writes: false },
} as const satisfies Record<string, { writes: boolean }>;

export type PhoneMethod = keyof typeof PHONE_METHODS;

/** The methods that are the desktop's own Engine calls: all but hello. */
export type PhoneEngineMethod = Exclude<PhoneMethod, "hello">;

/** What the phone page may call of the desktop's Engine. Its screens take this, never the socket. */
export type PhoneEngine = Pick<Engine, PhoneEngineMethod>;

/** Whether `name` is on the allowlist. Only its own keys count, never what every object has. */
export function isPhoneMethod(name: string): name is PhoneMethod {
	return Object.hasOwn(PHONE_METHODS, name);
}
