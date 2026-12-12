import { type PushSubscriptionData, readPushSubscription } from "./push";

/**
 * What the phone page and a native shell (an Expo app around a web view, issue 462, see docs/phone.md) say to each
 * other. The shell sets `window.__timberNative` (a NativeInit) before the page's scripts run, hears PageMessages
 * as JSON text through `window.ReactNativeWebView.postMessage`, and answers by calling `window.__timberNativeReceive`
 * with a ShellMessage as JSON text. Pure: no DOM and no node imports, so the shell imports it too.
 */

export const NATIVE_BRIDGE_VERSION = 1;

export const MAX_SECRET = 8 * 1024;
export const MAX_APPEARANCE = 256;
export const MAX_TEXT = 4 * 1024;
export const MAX_VIBRATE_MS = 5000;
const MAX_KEY = 256;
const MAX_ERROR = 2 * 1024;

export type NativeOs = "android" | "ios";

export type NativeAvailability = { ok: true } | { ok: false; reason: string };

export interface NativeHeld {
	data: PushSubscriptionData;
	/** The desktop's key the subscription was made with, base64url. */
	key: string;
}

/** The phone's push state, as the shell knows it. */
export interface NativePushState {
	availability: NativeAvailability;
	/** "granted", "denied", "default", or "unsupported". */
	permission: string;
	held: NativeHeld | null;
}

/** What the shell injects as `window.__timberNative`. */
export interface NativeInit {
	v: 1;
	os: NativeOs;
	secret: string | null;
	appearance: string | null;
	push: NativePushState;
	/** The session a tapped notification opened the app for, or null. */
	openedSession: string | null;
	/** Whether the shell can scan a QR code. */
	canScan: boolean;
}

/** Page to shell. */
export type PageMessage =
	| { v: 1; type: "secret.set"; value: string }
	| { v: 1; type: "secret.clear" }
	| { v: 1; type: "appearance.set"; value: string }
	| { v: 1; type: "notify"; title: string; body: string }
	| { v: 1; type: "vibrate"; ms: number }
	| { v: 1; type: "scan" }
	| { v: 1; type: "push.enable"; id: number; key: string }
	| { v: 1; type: "push.disable"; id: number }
	| { v: 1; type: "push.subscription"; id: number }
	| { v: 1; type: "push.takeOpenedSession"; id: number };

/** Shell to page. */
export type ShellMessage =
	| { v: 1; type: "reply"; id: number; ok: true; value: unknown }
	| { v: 1; type: "reply"; id: number; ok: false; error: string }
	| { v: 1; type: "openSession"; session: string }
	| ({ v: 1; type: "push" } & NativePushState);

type Obj = Record<string, unknown>;

const objectOf = (value: unknown): Obj | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Obj) : null);
const text = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max;
const nullableText = (value: unknown, max: number): value is string | null => value === null || text(value, max);
const idOf = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function parse(json: unknown): Obj | null {
	if (typeof json !== "string") return null;
	try {
		const parsed = objectOf(JSON.parse(json));
		return parsed !== null && parsed.v === NATIVE_BRIDGE_VERSION ? parsed : null;
	} catch {
		return null;
	}
}

function readHeld(value: unknown): NativeHeld | null | undefined {
	if (value === null) return null;
	const held = objectOf(value);
	if (held === null || !text(held.key, MAX_KEY)) return undefined;
	try {
		return { data: readPushSubscription(held.data), key: held.key };
	} catch {
		return undefined;
	}
}

/** The push state in `value`, or null when any part is malformed. */
export function readNativePushState(value: unknown): NativePushState | null {
	const push = objectOf(value);
	if (push === null || !text(push.permission, 32)) return null;
	const availability = objectOf(push.availability);
	if (availability === null) return null;
	let checked: NativeAvailability;
	if (availability.ok === true) checked = { ok: true };
	else if (availability.ok === false && text(availability.reason, MAX_TEXT)) checked = { ok: false, reason: availability.reason };
	else return null;
	const held = readHeld(push.held);
	return held === undefined ? null : { availability: checked, permission: push.permission, held };
}

/** What the shell injected, or null when it is not a version 1 NativeInit. */
export function readNativeInit(value: unknown): NativeInit | null {
	const init = objectOf(value);
	if (init === null || init.v !== NATIVE_BRIDGE_VERSION) return null;
	if (init.os !== "android" && init.os !== "ios") return null;
	if (!nullableText(init.secret, MAX_SECRET) || !nullableText(init.appearance, MAX_APPEARANCE) || !nullableText(init.openedSession, MAX_KEY)) return null;
	if (typeof init.canScan !== "boolean") return null;
	const push = readNativePushState(init.push);
	if (push === null) return null;
	return { v: 1, os: init.os, secret: init.secret, appearance: init.appearance, push, openedSession: init.openedSession, canScan: init.canScan };
}

const withValue = (type: "secret.set" | "appearance.set", max: number) => (message: Obj): PageMessage | null =>
	text(message.value, max) ? { v: 1, type, value: message.value } : null;

const withId = (type: "push.disable" | "push.subscription" | "push.takeOpenedSession") => (message: Obj): PageMessage | null =>
	idOf(message.id) ? { v: 1, type, id: message.id } : null;

const vibrateMs = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= MAX_VIBRATE_MS;

const pageReaders: Record<string, (message: Obj) => PageMessage | null> = {
	"secret.set": withValue("secret.set", MAX_SECRET),
	"appearance.set": withValue("appearance.set", MAX_APPEARANCE),
	"secret.clear": () => ({ v: 1, type: "secret.clear" }),
	scan: () => ({ v: 1, type: "scan" }),
	notify: (message) =>
		text(message.title, MAX_TEXT) && text(message.body, MAX_TEXT) ? { v: 1, type: "notify", title: message.title, body: message.body } : null,
	vibrate: (message) => (vibrateMs(message.ms) ? { v: 1, type: "vibrate", ms: message.ms } : null),
	"push.enable": (message) =>
		idOf(message.id) && text(message.key, MAX_KEY) ? { v: 1, type: "push.enable", id: message.id, key: message.key } : null,
	"push.disable": withId("push.disable"),
	"push.subscription": withId("push.subscription"),
	"push.takeOpenedSession": withId("push.takeOpenedSession"),
};

/** A message from the page, as the shell reads it, or null when malformed. */
export function readPageMessage(json: unknown): PageMessage | null {
	const message = parse(json);
	if (message === null || typeof message.type !== "string" || !Object.hasOwn(pageReaders, message.type)) return null;
	return pageReaders[message.type]?.(message) ?? null;
}

/** A message from the shell, as the page reads it, or null when malformed. */
export function readShellMessage(json: unknown): ShellMessage | null {
	const message = parse(json);
	if (message === null) return null;
	switch (message.type) {
		case "reply":
			if (!idOf(message.id)) return null;
			if (message.ok === true) return { v: 1, type: "reply", id: message.id, ok: true, value: message.value };
			return message.ok === false && text(message.error, MAX_ERROR) ? { v: 1, type: "reply", id: message.id, ok: false, error: message.error } : null;
		case "openSession":
			return text(message.session, MAX_KEY) && message.session !== "" ? { v: 1, type: "openSession", session: message.session } : null;
		case "push": {
			const state = readNativePushState(message);
			return state === null ? null : { v: 1, type: "push", ...state };
		}
		default:
			return null;
	}
}
