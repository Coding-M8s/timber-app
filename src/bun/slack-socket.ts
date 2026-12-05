import { isDeadTokenCode } from "../shared/slack";
import { SlackError } from "./slack-api";

/**
 * One Slack app's Socket Mode connection (issue 671), in the main process.
 * Slack makes no request to this machine: the app opens a WebSocket to the
 * address `apps.connections.open` gives, and Slack sends its events down it.
 *
 * - Every envelope that has an `envelope_id` is acknowledged at once, before
 *   it is handled; one heard before (Slack sends again what it thinks was
 *   missed) is acknowledged and not handled again.
 * - `disconnect`: Slack is about to close the socket, so a new address is
 *   opened at once (after a connected minute; sooner, it backs off).
 *   `link_disabled` means Socket Mode was turned off for the app: the socket
 *   gives up, and ./slack-bots.ts tries a new one with the next list.
 * - A socket that drops, or an address or socket that cannot be opened, is
 *   tried again after 1s, 2s, 4s, and so on up to 60s, back to 1s after a
 *   connected minute. A token Slack refuses gives up the same way.
 * - Every 15 seconds the socket is pinged. Nothing heard for two of those
 *   (a socket left half dead by a network change), or the clock jumping
 *   ahead (the machine slept), opens a new address at once.
 *
 * The address carries a one-use ticket, so it is never logged; nor is
 * anything Slack sends.
 */

/** What the socket needs of a WebSocket: Bun's, or a test's. */
export interface SlackSocketLike {
	send(data: string): void;
	close(): void;
	ping?(): void;
	addEventListener(type: "message" | "close" | "pong", listener: (event: { data?: unknown }) => void): void;
}

/** Wait, then run; gives back a function that cancels it. */
export type SlackWait = (ms: number, run: () => void) => () => void;

export interface SlackSocketOptions {
	/** `apps.connections.open` with the app-level token: a new address for each connection. */
	open: () => Promise<string>;
	/** Open a WebSocket. Bun's by default. */
	connect?: (url: string) => SlackSocketLike;
	/** An `events_api` envelope's payload, once per envelope. */
	onEvent: (payload: unknown) => void;
	/** Connected (`hello`), or why Slack cannot be reached; `retrying` false when it is given up. */
	onState?: (state: { connected: true } | { connected: false; reason: string; retrying: boolean }) => void;
	wait?: SlackWait;
	now?: () => number;
}

export interface SlackSocket {
	/** Close the socket and try no more. */
	stop(): void;
}

export const SLACK_BACKOFF_FIRST_MS = 1_000;
export const SLACK_BACKOFF_LAST_MS = 60_000;
/** Connected this long, the next drop starts again from the first wait. */
export const SLACK_CONNECTED_RESET_MS = 60_000;
export const SLACK_TICK_MS = 15_000;
/** A tick this late means the machine slept in between. */
export const SLACK_SLEPT_MS = 45_000;
/** Nothing heard for this long, a socket is taken for dead. */
export const SLACK_SILENT_MS = 2 * SLACK_TICK_MS;
/** Envelope IDs remembered, newest kept. */
const ENVELOPES_KEPT = 1000;

const defaultWait: SlackWait = (ms, run) => {
	const timer = setTimeout(run, ms);
	return () => clearTimeout(timer);
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function parse(data: unknown): Record<string, unknown> | null {
	if (typeof data !== "string") return null;
	try {
		const value: unknown = JSON.parse(data);
		return isRecord(value) ? value : null;
	} catch {
		return null;
	}
}

const LINK_DISABLED = "Socket Mode is turned off for this Slack app. Turn it on in the app's settings, then reconnect.";

export function createSlackSocket(options: SlackSocketOptions): SlackSocket {
	const connect = options.connect ?? (url => new WebSocket(url) as unknown as SlackSocketLike);
	const wait = options.wait ?? defaultWait;
	const now = options.now ?? Date.now;
	const report = options.onState ?? (() => {});
	const seen = new Set<string>();
	let socket: SlackSocketLike | null = null;
	let stopped = false;
	/** Waits so far in a row. */
	let attempt = 0;
	/** When the current socket said `hello`, or null before. */
	let helloAt: number | null = null;
	let heardAt = now();
	let tickedAt = now();
	let cancelRetry: (() => void) | null = null;
	let cancelTick: (() => void) | null = null;

	function remember(envelope: string): boolean {
		if (seen.has(envelope)) return false;
		seen.add(envelope);
		if (seen.size > ENVELOPES_KEPT) seen.delete(seen.values().next().value as string);
		return true;
	}

	/** Forget the current socket, so its late events count for nothing, and close it. */
	function drop(): void {
		const old = socket;
		socket = null;
		helloAt = null;
		old?.close();
	}

	function retryLater(): void {
		if (stopped || cancelRetry !== null) return;
		const delay = Math.min(SLACK_BACKOFF_FIRST_MS * 2 ** attempt, SLACK_BACKOFF_LAST_MS);
		attempt += 1;
		cancelRetry = wait(delay, () => {
			cancelRetry = null;
			void open();
		});
	}

	function giveUp(reason: string): void {
		stop();
		report({ connected: false, reason, retrying: false });
	}

	/** The socket closed or went quiet: back off, from the start again after a connected minute. */
	function dropped(): void {
		if (helloAt !== null && now() - helloAt >= SLACK_CONNECTED_RESET_MS) attempt = 0;
		drop();
		retryLater();
	}

	/** Slack is about to close the socket. */
	function disconnecting(reason: unknown): void {
		if (reason === "link_disabled") giveUp(LINK_DISABLED);
		// Only a socket connected a minute opens again at once, so a Slack that says hello and then goodbye is not asked in a loop.
		else if (helloAt === null || now() - helloAt < SLACK_CONNECTED_RESET_MS) dropped();
		else {
			drop();
			void open();
		}
	}

	/** Acknowledge an envelope; false when the socket is closing, and Slack sends it again on the next one. */
	function acknowledged(from: SlackSocketLike, id: string | null): boolean {
		if (id === null) return true;
		try {
			from.send(JSON.stringify({ envelope_id: id }));
			return true;
		} catch {
			return false;
		}
	}

	function heard(from: SlackSocketLike, data: unknown): void {
		if (from !== socket) return;
		heardAt = now();
		const envelope = parse(data);
		if (envelope === null) return;
		const id = typeof envelope.envelope_id === "string" ? envelope.envelope_id : null;
		if (!acknowledged(from, id)) return;
		if (envelope.type === "hello") {
			helloAt = now();
			report({ connected: true });
		} else if (envelope.type === "disconnect") disconnecting(envelope.reason);
		else if (envelope.type === "events_api" && id !== null && remember(id)) options.onEvent(envelope.payload);
	}

	/** Slack could not be reached: try again later, or never for a token it refuses. */
	function failed(error: unknown, fallback: string): void {
		if (stopped) return;
		if (error instanceof SlackError && isDeadTokenCode(error.code)) {
			giveUp(`Slack refused the app-level token: ${error.code}. Connect Slack again.`);
			return;
		}
		report({ connected: false, reason: error instanceof Error ? error.message : fallback, retrying: true });
		retryLater();
	}

	async function open(): Promise<void> {
		if (stopped) return;
		let next: SlackSocketLike;
		try {
			const url = await options.open();
			if (stopped) return;
			drop();
			next = connect(url);
		} catch (error) {
			failed(error, "Slack could not be reached.");
			return;
		}
		socket = next;
		heardAt = now();
		next.addEventListener("message", event => heard(next, event.data));
		next.addEventListener("pong", () => {
			if (next === socket) heardAt = now();
		});
		next.addEventListener("close", () => {
			if (next === socket) dropped();
		});
	}

	/** A new address at once: after sleep, or a socket gone quiet. */
	function freshStart(): void {
		cancelRetry?.();
		cancelRetry = null;
		attempt = 0;
		drop();
		void open();
	}

	function tick(): void {
		cancelTick = wait(SLACK_TICK_MS, tick);
		const at = now();
		const slept = at - tickedAt > SLACK_SLEPT_MS;
		tickedAt = at;
		if (slept || (socket !== null && at - heardAt > SLACK_SILENT_MS)) {
			freshStart();
			return;
		}
		try {
			socket?.ping?.();
		} catch {
			// A socket that cannot be pinged closes by itself.
		}
	}

	function stop(): void {
		stopped = true;
		cancelRetry?.();
		cancelTick?.();
		cancelRetry = null;
		cancelTick = null;
		drop();
	}

	cancelTick = wait(SLACK_TICK_MS, tick);
	void open();
	return { stop };
}
