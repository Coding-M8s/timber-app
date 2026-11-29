import type { Engine } from "../engine";
import type { TerminalChange } from "../terminal";

/**
 * Everything a phone may ask the desktop, as data. The bridge refuses any
 * other method, and refuses to start with a handler that is not here or that
 * writes. Each later phone issue adds its calls here and a handler in
 * src/bun/index.ts. Until secure pairing (#451) none of them may write.
 *
 * `params` reads what a request carries: the one argument of the Engine call,
 * or undefined for a call that takes none. A request whose params it does not
 * take is answered with an error, and its handler is never called.
 */
const none = (): { ok: true; value: undefined } => ({ ok: true, value: undefined });
const path = (params: unknown): { ok: true; value: string } | { ok: false } =>
	typeof params === "string" && params !== "" ? { ok: true, value: params } : { ok: false };

export const PHONE_METHODS = {
	// Hello is its own sealed frame before any request (src/shared/phone/offer.ts); as a request it is always refused.
	hello: { writes: false, params: (): { ok: false } => ({ ok: false }) },
	listRepositories: { writes: false, params: none },
	listTerminals: { writes: false, params: none },
	listSidebarTags: { writes: false, params: none },
	listTags: { writes: false, params: none },
	loadRepository: { writes: false, params: path },
} as const satisfies Record<string, { writes: boolean; params: (params: unknown) => { ok: true; value: unknown } | { ok: false } }>;

export type PhoneMethod = keyof typeof PHONE_METHODS;

/** The methods that are the desktop's own Engine calls: all but hello. */
export type PhoneEngineMethod = Exclude<PhoneMethod, "hello">;

/**
 * The events the bridge passes on to a paired phone, by name, with what each
 * carries: the window's own `terminalChanged` and `repositoryChanged`.
 */
export interface PhoneEvents {
	terminalChanged: TerminalChange;
	repositoryChanged: { path: string };
}

export type PhoneEventName = keyof PhoneEvents;

/** The Engine's listeners for those events, which the phone page answers too. */
export type PhoneEngineListener = "onTerminalChanged" | "onRepositoryChanged";

/** What the phone page may call of the desktop's Engine. Its screens take this, never the socket. */
export type PhoneEngine = Pick<Engine, PhoneEngineMethod | PhoneEngineListener>;

/** Whether `name` is on the allowlist. Only its own keys count, never what every object has. */
export function isPhoneMethod(name: string): name is PhoneMethod {
	return Object.hasOwn(PHONE_METHODS, name);
}
