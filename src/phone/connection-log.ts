import type { Connection } from "./socket-engine";

/**
 * The phone's connection log (issue 824): what happened to the connection, when, and why, kept on this phone only. A
 * line holds the id of a reason from `REASONS` below, never text, so nothing the desktop, the browser, or a pairing
 * link said can get into it: no key, no code, no address, no name. The sentences are put in when it is shown or copied.
 */

export type LogEvent = "connect" | "lost" | "refused" | "revoked" | "retry";

/** Every reason a line can give, with its event and its sentence. "retry" is a try to connect that did not get through. */
export const REASONS = {
	connected: { event: "connect", text: "Connected to Timber." },
	closed: { event: "lost", text: "The connection closed. The desktop went to sleep, Timber closed, or the network dropped." },
	closedAway: { event: "lost", text: "The connection closed while the phone was locked or the page was in the back." },
	silent: { event: "lost", text: "The desktop sent nothing for too long, as when the Wi-Fi or Tailscale drops." },
	noProbe: { event: "lost", text: "The desktop did not answer when the page came back to the front." },
	garbled: { event: "lost", text: "The desktop sent something this phone could not decrypt." },
	replaced: { event: "lost", text: "Timber was opened in another tab on this phone." },
	badCode: { event: "refused", text: "The desktop did not pair this phone: a no, or a code that was wrong, used, or too old." },
	noOffer: { event: "refused", text: "The desktop was not connecting a phone." },
	unknown: { event: "refused", text: "The desktop no longer knows this phone. Pair it again." },
	stale: { event: "refused", text: "This page was of another version than Timber on the desktop." },
	removed: { event: "revoked", text: "This phone was removed on the desktop." },
	offline: { event: "retry", text: "The phone said it had no network." },
	noSocket: { event: "retry", text: "Nothing answered at the desktop's address. Check the Wi-Fi or Tailscale, and that Let phones connect is on." },
	noAnswer: { event: "retry", text: "The desktop's address took the connection, but Timber did not answer in time." },
	wrongKey: { event: "retry", text: "The answer did not open with the key from pairing, so it was not from the paired desktop, or it was damaged." },
	closedEarly: { event: "retry", text: "The desktop closed the connection before it said whether it knows this phone." },
	busy: { event: "retry", text: "Timber was busy with other connections." },
} as const satisfies Record<string, { event: LogEvent; text: string }>;

export type ReasonId = keyof typeof REASONS;

/** Why, and the number the socket closed with where that says more. */
export interface LogReason {
	reason: ReasonId;
	code?: number | undefined;
}

export interface LogLine extends LogReason {
	/** When it happened first and last, in milliseconds, and how many times in a row. */
	at: number;
	until: number;
	times: number;
}

/** How many lines are kept: the newest. */
export const LOG_LINES = 100;

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
/** A time `Date` can hold, so a damaged one cannot break showing the log. */
const isTime = (value: unknown): value is number => isCount(value) && value <= 8.64e15;
const isCode = (value: unknown): value is number => isCount(value) && value >= 1000 && value <= 4999;

/** A reason of the table's own, never one of the object's inherited names such as "toString". */
const isReason = (value: unknown): value is ReasonId => typeof value === "string" && Object.hasOwn(REASONS, value);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** The line in a saved value, with only the fields a line has, or null when it is not one this page made. */
function readLine(value: unknown): LogLine | null {
	if (!isRecord(value)) return null;
	const { at, until, times, reason, code } = value;
	const timed = isTime(at) && isTime(until) && isCount(times) && times > 0;
	if (!timed || !isReason(reason)) return null;
	return { at, until, times, reason, ...(isCode(code) ? { code } : {}) };
}

/** The lines a saved value holds, oldest first. What is not a line this page made is left out. */
export function readLog(text: string | null): readonly LogLine[] {
	if (text === null) return [];
	try {
		const value: unknown = JSON.parse(text);
		return Array.isArray(value) ? value.map(readLine).filter(line => line !== null).slice(-LOG_LINES) : [];
	} catch {
		return [];
	}
}

/**
 * The lines with this one after them, at most `LOG_LINES`. The same again as the newest line counts on it instead: an
 * unreachable desktop is tried every 15 seconds, which would push out the line that says how it was lost.
 */
export function withLine(lines: readonly LogLine[], { reason, code }: LogReason, now: number): readonly LogLine[] {
	const last = lines.at(-1);
	if (last !== undefined && last.reason === reason && last.code === code) return [...lines.slice(0, -1), { ...last, until: now, times: last.times + 1 }];
	const line = readLine({ at: now, until: now, times: 1, reason, code });
	return line === null ? lines : [...lines, line].slice(-LOG_LINES);
}

/** What the page knows beside the connection itself. */
export interface LogFacts {
	/** The connection came from Pair on Confirm. */
	pairing: boolean;
	/** What the browser says of the network. */
	online: boolean;
	/** The page is in front, and has been for `IN_FRONT_MS`. */
	visible: boolean;
}

/**
 * How long the page must have been in front for a close to count as one while in front. A locked phone freezes the
 * page, so the close of a socket the lock ended arrives only once the page is back.
 */
export const IN_FRONT_MS = 2000;

/** Whether the page is in front, and has been since `cameBackAt` for long enough that a close now is not the lock's. */
export const inFront = (visible: boolean, cameBackAt: number, now: number): boolean => visible && now - cameBackAt >= IN_FRONT_MS;

type Unreachable = Extract<Connection, { state: "unreachable" }>;
type Lost = Extract<Connection, { state: "lost" }>;

const UNREACHABLE_REASONS = { unopened: "noSocket", unanswered: "noAnswer", unreadable: "wrongKey", closed: "closedEarly" } as const satisfies Record<Unreachable["cause"], ReasonId>;

function unreachableReason({ cause, code }: Unreachable, online: boolean): LogReason {
	if (!online && (cause === "unopened" || cause === "unanswered")) return { reason: "offline" };
	return { reason: UNREACHABLE_REASONS[cause], code };
}

/** What the log says when nothing answered at the desktop's address, as of a socket that never opened. */
export const unopenedReason = (online: boolean): LogReason => unreachableReason({ state: "unreachable", cause: "unopened" }, online);

function lostReason({ replaced, cause, code }: Lost, visible: boolean): LogReason {
	if (replaced) return { reason: "replaced" };
	if (cause === "silent") return { reason: "silent" };
	if (cause === "unreadable") return { reason: "garbled" };
	return { reason: visible ? "closed" : "closedAway", code };
}

/** What the log says of a change of the connection, or null for nothing: a try that starts has no line, only how it went. */
export function logReason(connection: Connection, { pairing, online, visible }: LogFacts): LogReason | null {
	switch (connection.state) {
		case "connecting": return null;
		case "connected": return { reason: "connected" };
		case "stale": return { reason: "stale" };
		case "revoked": return { reason: "removed" };
		case "refused": return { reason: connection.revoked ? "removed" : pairing ? "badCode" : "unknown" };
		case "busy": return { reason: "busy" };
		case "unreachable": return unreachableReason(connection, online);
		case "lost": return lostReason(connection, visible);
	}
}

/**
 * What the log says of each change of one engine's connection. A refusal is of the pairing code only while the engine
 * made by Pair has not yet connected: one after that is the desktop no longer knowing the phone.
 */
export function followConnection(pairing: boolean): (connection: Connection, facts: Omit<LogFacts, "pairing">) => LogReason | null {
	let reached = false;
	return (connection, facts) => {
		const reason = logReason(connection, { ...facts, pairing: pairing && !reached });
		if (connection.state === "connected") reached = true;
		return reason;
	};
}

/** A line's reason in words, with the number the socket closed with. */
export const reasonText = ({ reason, code }: LogReason): string => `${REASONS[reason].text}${code === undefined ? "" : ` (Closed with ${code}.)`}`;

/** How the page reaches the desktop: https is the address through Tailscale; plain http may be the Wi-Fi address, a Tailscale one, or this machine. */
export const routeText = (protocol: string): string => (protocol === "https:" ? "Over https, through Tailscale" : "Over plain http");

/** The log as text for a bug report, newest line first as on the screen, with times in UTC. */
export function logText(lines: readonly LogLine[], page: { build: string; protocol: string }): string {
	const time = (at: number) => new Date(at).toISOString();
	const rows = lines.toReversed().map(line => {
		const repeated = line.times === 1 ? "" : ` (${line.times} times, last ${time(line.until)})`;
		return `${time(line.at)} ${REASONS[line.reason].event}: ${reasonText(line)}${repeated}`;
	});
	return ["Timber phone connection log", `Page build: ${page.build}`, `Address: ${routeText(page.protocol)}`, "", ...rows].join("\n");
}

export interface ConnectionLog {
	/** The lines, oldest first: the same array until one is added. */
	lines(): readonly LogLine[];
	/** Add a line and save it, at once: a stale page reloads right after. */
	add(reason: LogReason): void;
	/** Read the saved lines again, which another tab may have added to. */
	refresh(): void;
	/** Hear each change. Answers a function that stops it. */
	subscribe(listener: () => void): () => void;
}

/** The log over where the phone keeps it. With no storage, as in a private tab, it lasts for this visit. */
export function createConnectionLog(store: { get(): string | null; set(value: string): void }, now: () => number = Date.now): ConnectionLog {
	const listeners = new Set<() => void>();
	let lines = readLog(store.get());
	/** What is saved, since another tab adds to it too, or this page's own lines when nothing is. */
	const saved = () => {
		const text = store.get();
		return text === null ? lines : readLog(text);
	};
	const change = (next: readonly LogLine[]) => {
		lines = next;
		for (const listener of listeners) listener();
	};
	return {
		lines: () => lines,
		add(reason) {
			const next = withLine(saved(), reason, now());
			store.set(JSON.stringify(next));
			change(next);
		},
		refresh: () => change(saved()),
		subscribe(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
	};
}
