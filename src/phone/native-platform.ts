import { type NativeInit, type NativePushState, type PageMessage, readNativeInit, readShellMessage } from "../shared/phone/native-bridge";
import { readPushSubscription } from "../shared/phone/push";
import type { PhonePlatform } from "./platform";

/** What the shell gives the page, and what the page gives back, on `window`. */
export interface NativeWindow {
	__timberNative?: unknown;
	__timberNativeReceive?: ((json: string) => void) | undefined;
	ReactNativeWebView?: { postMessage?: unknown } | undefined;
}

declare global {
	// The page's window carries them when a native shell wraps the page.
	interface Window extends NativeWindow {}
}

/** How long a request waits for the shell: enable shows the permission dialog, so it waits longest. */
export const ENABLE_TIMEOUT_MS = 60_000;
export const REQUEST_TIMEOUT_MS = 10_000;

/** Starts a timer and answers the function that cancels it. Injected so tests need no real time. */
export type Schedule = (run: () => void, milliseconds: number) => () => void;

const realSchedule: Schedule = (run, milliseconds) => {
	const handle = setTimeout(run, milliseconds);
	return () => clearTimeout(handle);
};

interface Pending {
	resolve: (value: unknown) => void;
	reject: (error: Error) => void;
	cancel: () => void;
}

/**
 * The page's phone, filled by a native shell (issue 462, see docs/phone.md). Secret and appearance answer from a
 * copy kept here and are saved by the shell as they change. `receive` is for what the shell says; `post` sends
 * the shell JSON text.
 */
export function nativePlatform(init: NativeInit, post: (text: string) => void, schedule: Schedule = realSchedule): { platform: PhonePlatform; receive: (text: string) => void } {
	let secret = init.secret;
	let appearance = init.appearance;
	let push: NativePushState = init.push;
	let openedSession = init.openedSession;
	let nextId = 0;
	const pending = new Map<number, Pending>();
	const listeners = new Set<(session: string) => void>();
	const send = (message: PageMessage) => post(JSON.stringify(message));

	const request = <T>(message: (id: number) => PageMessage, timeout: number, read: (value: unknown) => T): Promise<T> => {
		const id = nextId++;
		return new Promise<T>((resolve, reject) => {
			const settle = (action: () => void) => {
				pending.get(id)?.cancel();
				pending.delete(id);
				action();
			};
			pending.set(id, {
				resolve: value => settle(() => {
					try {
						resolve(read(value));
					} catch (failure) {
						reject(failure instanceof Error ? failure : new Error("The app sent an answer Timber cannot read."));
					}
				}),
				reject: error => settle(() => reject(error)),
				cancel: schedule(() => pending.get(id)?.reject(new Error("The app did not answer. Try again.")), timeout),
			});
			send(message(id));
		});
	};

	const platform: PhonePlatform = {
		secret: {
			get: () => secret,
			set(value) {
				secret = value;
				send({ v: 1, type: "secret.set", value });
			},
			clear() {
				secret = null;
				send({ v: 1, type: "secret.clear" });
			},
		},
		appearance: {
			get: () => appearance,
			set(value) {
				appearance = value;
				send({ v: 1, type: "appearance.set", value });
			},
		},
		notify: (title, body) => send({ v: 1, type: "notify", title, body }),
		vibrate: ms => send({ v: 1, type: "vibrate", ms }),
		push: {
			availability: () => push.availability,
			permission: () => push.permission,
			subscription: () => Promise.resolve(push.held),
			enable: key => request(id => ({ v: 1, type: "push.enable", id, key }), ENABLE_TIMEOUT_MS, readPushSubscription),
			disable: () => request(id => ({ v: 1, type: "push.disable", id }), REQUEST_TIMEOUT_MS, () => undefined),
			takeOpenedSession() {
				if (openedSession !== null) {
					const first = openedSession;
					openedSession = null;
					return Promise.resolve(first);
				}
				return request(id => ({ v: 1, type: "push.takeOpenedSession", id }), REQUEST_TIMEOUT_MS, value => (typeof value === "string" && value !== "" ? value : null));
			},
			onOpenSession(listener) {
				listeners.add(listener);
				return () => void listeners.delete(listener);
			},
		},
	};
	if (init.canScan) platform.scan = () => send({ v: 1, type: "scan" });

	const receive = (json: string) => {
		const message = readShellMessage(json);
		if (message === null) return;
		if (message.type === "reply") {
			const waiting = pending.get(message.id);
			if (message.ok) waiting?.resolve(message.value);
			else waiting?.reject(new Error(message.error));
		} else if (message.type === "openSession") {
			for (const listener of [...listeners]) listener(message.session);
		} else {
			push = { availability: message.availability, permission: message.permission, held: message.held };
		}
	};
	return { platform, receive };
}

/**
 * The native shell's platform when `win` carries a version 1 init and a way to post, installing `__timberNativeReceive`;
 * otherwise `fallback`'s, the browser's (main.tsx passes browserPlatform).
 */
export function choosePlatform(win: NativeWindow, fallback: () => PhonePlatform, schedule?: Schedule): PhonePlatform {
	const init = readNativeInit(win.__timberNative);
	const bridge = win.ReactNativeWebView;
	if (init === null || bridge === undefined || bridge === null || typeof bridge.postMessage !== "function") return fallback();
	const { platform, receive } = nativePlatform(init, json => (bridge.postMessage as (text: string) => void).call(bridge, json), schedule);
	win.__timberNativeReceive = receive;
	return platform;
}
