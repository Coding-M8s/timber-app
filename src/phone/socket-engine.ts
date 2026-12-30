import { type CommandStyle, setCommandStyle } from "../shared/command-style";
import { readLandingColors } from "../shared/landing-colors";
import type { CrewQuestion } from "../shared/crew";
import type nacl from "tweetnacl";
import { messageOf } from "../shared/error-message";
import { readPlanLimitsShown } from "../shared/plan-limits-shown";
import { PHONE_METHODS, type PhoneEngine, type PhoneEngineMethod, type PhoneEventName, type PhoneEvents, type PhoneMethod, type PhoneMethodEntry, type PhoneSocketMethod, type PhoneSocketResult } from "../shared/phone/methods";
import type { EngineRequestName } from "../shared/rpc";
import { PHONE_CLOSE, PHONE_SOCKET_PATH, parseServerMessage } from "../shared/phone/protocol";
import { type Clock, realClock } from "../shared/clock";
import { checkCode, commitmentHolds, makeCheckNonce } from "../shared/phone/check";
import { readSidebarState } from "../shared/sidebar-state";
import { PHONE_PERMISSIONS, type PhonePermission, type PhonePermissions } from "../shared/phone/settings";
import { UPLOAD_PART_BYTES } from "../shared/phone/uploads";
import { createReadTurns } from "./read-turns";
import { type Channel, type SessionKeys, b64, createChannel, fromB64, makeHello, openWelcome } from "../shared/phone/secure-channel";

/**
 * The phone page's Engine: the desktop's own handlers, called over the
 * bridge's WebSocket inside the encrypted channel (see docs/phone.md). Its
 * requests derive from PHONE_METHODS, each waiting as its entry says.
 * The events the desktop passes on are heard through the Engine's own
 * `onTerminalChanged` and `onRepositoryChanged`. Screens take a
 * `PhoneEngine` and never see the socket. Request ids are a
 * counter, so nothing here needs crypto.randomUUID or crypto.subtle, which a
 * phone's plain http page lacks. Its reads take turns (./read-turns.ts),
 * so a screen only asks.
 *
 * Only an answer the pinned desktop key opens, or an encrypted frame, tells
 * the phone it was refused or removed. A bare close never does.
 */

export type Connection =
	| { state: "connecting" }
	| { state: "connected" }
	/** The desktop is of another build: the page reloads to get its page. */
	| { state: "stale"; build: string }
	/** The desktop's own answer refused this phone; `revoked` when it was removed, else the code was used or is old. */
	| { state: "refused"; revoked: boolean }
	/** The desktop said in an encrypted frame that this phone was removed. */
	| { state: "revoked" }
	/** The socket never opened, the desktop did not answer in time, what it said did not open with its key, or it closed before saying anything (with `code`). */
	| { state: "unreachable"; cause: "unopened" | "unanswered" | "unreadable" | "closed"; code?: number }
	/** The desktop has too many sockets waiting to say hello. */
	| { state: "busy" }
	/**
	 * The connection ended; `replaced` when the same phone paired again elsewhere. `cause` says how: the socket closed
	 * (with `code`), the desktop was silent too long, or a frame did not open. Absent when there was no connection yet.
	 */
	| { state: "lost"; replaced: boolean; cause?: "closed" | "silent" | "unreadable"; code?: number };

export interface SocketEngine extends PhoneEngine {
	/** Open the socket and pair or reconnect. Answers how that went; never throws. */
	connect(): Promise<Connection>;
	connection(): Connection;
	/** Called on every change of the connection. Answers a function that stops it. */
	onChange(listener: (connection: Connection) => void): () => void;
	close(): void;
}

/** How a phone with no code asks to be allowed (issue 1224). */
export interface Asking {
	/**
	 * The pairing under way showed its check for this desktop before, so a connection lost right after Allow connects
	 * again: only then is a welcome with no check taken.
	 */
	shownBefore: boolean;
	/** The check both sides show: told once the desktop's part is shown to be the one it committed to. */
	onCheck: (check: string) => void;
}

/** How long an ask waits for the person: a little longer than the desktop does (`ASK_LIFE_MS`), so the desktop answers first. */
export const ASK_WAIT_MS = 135_000;

export interface SocketEngineOptions {
	/** The desktop's http or https origin, such as `http://192.168.1.20:7420`; https connects over wss. */
	origin: string;
	/** The desktop's long-term public key, pinned from the offer. */
	desktopKey: Uint8Array;
	/** This phone's long-term keys. */
	phoneKeys: nacl.BoxKeyPair;
	deviceId: string;
	/** The device token (the offer's token while pairing). */
	token: string;
	/** What the desktop calls this phone. */
	name: string;
	/** The build of this page. */
	build: string;
	/** Set to ask to be allowed. The first `connect` of this engine asks; `ready` counts only once its check was told. */
	ask?: Asking;
	/** How long an `answer` request (see `wait` in PHONE_METHODS), or the desktop's answers while connecting, may take. */
	timeoutMs?: number;
	/** How long a `read` request may wait, as long as the window gives the Changes reads. */
	readTimeoutMs?: number;
	/** How long a `write` request may wait: hooks, signing, and a push can take long, and the window gives them no limit. Longer than the desktop's own limits, so the desktop answers first. An entry's own `waitMs` replaces any of the three. */
	writeTimeoutMs?: number;
	/** This phone shows a session (issue 827), told at once and even when not connected, so the page closes that session's notifications here too. */
	onSeen?: (session: string) => void;
	/**
	 * How long the desktop may send no frame at all before the socket counts as dead (issue 867). A dropped Wi-Fi sends
	 * no close, so without this the page would say Live for minutes. The desktop beats every 20 seconds
	 * (`BEAT_MS` in src/bun/phone-bridge.ts). Counted once a first beat was heard, or this long after connecting.
	 */
	silenceMs?: number;
	/** How often the silence is looked at. */
	watchdogCheckMs?: number;
	/** The time the engine reads and the timers it sets; the real one unless a test moves it by hand. */
	clock?: Clock;
}

/** The longest the desktop may be silent: two beats and a half. */
export const SILENCE_MS = 50_000;

export const NOT_CONNECTED = "Not connected to Timber.";

/** A request that got no answer in time, told apart from an error the desktop answered. */
class TimedOut extends Error {}

/** What a request says that got no answer in time. */
export const NO_ANSWER_IN_TIME = "Timber did not answer in time.";

/** A request sent before the connection was lost, so it got no answer. */
class Lost extends Error {}

/**
 * The longest a write waits: a Pull's fetch and merge may each take the
 * desktop's ten minutes (`FETCH_MILLISECONDS`, `COMMIT_MILLISECONDS`), and a
 * little more, so the phone never gives up on a write the desktop still runs.
 */
export const WRITE_TIMEOUT_MS = 25 * 60_000;

/** What a write says when it was sent and no answer came: it may have run on the desktop. */
export const writeUnknown = (cause: string) => `Timber did not say how it ended, so it may still have run on the desktop: ${cause}`;

/** Whether an error's message is that of a write that was sent and got no answer. */
export const isWriteUnknown = (message: string): boolean => message.startsWith(writeUnknown(""));

/** The table, each entry seen through the shape all share, so the few that set `waitMs` or `args` read as the rest do. */
const METHODS: Record<PhoneMethod, PhoneMethodEntry> = PHONE_METHODS;

interface Waiting {
	done: (value: unknown) => void;
	failed: (error: Error) => void;
	timer: unknown;
}

export function createSocketEngine(options: SocketEngineOptions): SocketEngine {
	const { origin, desktopKey, phoneKeys, deviceId, token, name, build, timeoutMs = 15_000, readTimeoutMs = 60_000, writeTimeoutMs = WRITE_TIMEOUT_MS, silenceMs = SILENCE_MS, watchdogCheckMs = 5_000, clock = realClock } = options;
	const socketUrl = `${origin.replace(/^http/, "ws")}${PHONE_SOCKET_PATH}`;
	let connection: Connection = { state: "lost", replaced: false };
	let socket: WebSocket | null = null;
	let channel: Channel | null = null;
	let lastId = 0;
	const waiting = new Map<number, Waiting>();
	const turns = createReadTurns(clock);
	const listeners = new Set<(connection: Connection) => void>();
	let asks = options.ask;
	const typingLost = new Set<(id: string) => void>();
	const heard = new Map<PhoneEventName, Set<(data: unknown) => void>>();
	for (const name of PHONE_EVENT_NAMES) heard.set(name, new Set());
	function listen<Name extends PhoneEventName>(event: Name, listener: (data: PhoneEvents[Name]) => void): () => void {
		const all = heard.get(event)!;
		const call = listener as (data: unknown) => void;
		all.add(call);
		return () => void all.delete(call);
	}
	/** An event from the desktop, passed on only while connected. Malformed data is dropped. */
	function hear(event: string, data: unknown): void {
		if (connection.state !== "connected" || !Object.hasOwn(EVENT_READERS, event)) return;
		const name = event as PhoneEventName;
		const read = (EVENT_READERS[name] as (data: unknown) => PhoneEvents[typeof name] | null)(data);
		if (read !== null) for (const listener of [...(heard.get(name) ?? [])]) listener(read);
	}

	function change(next: Connection): void {
		connection = next;
		for (const listener of listeners) listener(next);
	}

	function failAll(): void {
		// First, so that no read is sent as the ones before it fail.
		turns.fail(NOT_CONNECTED);
		for (const [id, entry] of waiting) {
			clock.clear(entry.timer);
			entry.failed(new Lost(NOT_CONNECTED));
			waiting.delete(id);
		}
	}

	function send(on: WebSocket, sealed: Channel, method: string, params?: unknown, waitMs = timeoutMs): Promise<unknown> {
		lastId += 1;
		const id = lastId;
		return new Promise((done, failed) => {
			const timer = clock.set(() => {
				waiting.delete(id);
				failed(new TimedOut(NO_ANSWER_IN_TIME));
			}, waitMs);
			waiting.set(id, { done, failed, timer });
			on.send(sealed.seal({ id, method, params }));
		});
	}

	const waits: Record<PhoneMethodEntry["wait"], number> = { answer: timeoutMs, read: readTimeoutMs, write: writeTimeoutMs };

	/**
	 * Ask the desktop, waiting as the method's entry in PHONE_METHODS says, from when the request is sent. A read the
	 * bridge counts (an engine call that writes nothing) takes its turn first; every other request is sent at once. A
	 * `write` that was sent and got no answer says it may still have run, since the desktop runs on without the phone.
	 */
	function request(method: PhoneMethod, params?: unknown): Promise<unknown> {
		if (connection.state !== "connected" || socket === null || channel === null) return Promise.reject(new Error(NOT_CONNECTED));
		const { kind, writes, wait, waitMs = waits[wait] } = METHODS[method];
		const on = socket;
		const sealed = channel;
		const ask = () => send(on, sealed, method, params, waitMs);
		const sent = kind === "engine" && !writes ? turns.read(ask) : ask();
		if (wait !== "write") return sent;
		return sent.catch((error: unknown) => {
			throw error instanceof TimedOut || error instanceof Lost ? new Error(writeUnknown(error.message)) : error;
		});
	}

	/** Ask one of the bridge's own calls, read as the result the phone's interfaces declare for it, which the bridge answers with (issue 1081). */
	const ask = <Method extends PhoneSocketMethod>(method: Method, params?: unknown): Promise<PhoneSocketResult<Method>> => request(method, params) as Promise<PhoneSocketResult<Method>>;

	/** Every Engine request of the table, each sending its arguments as one request: the one argument as it is, or a record of the entry's `args`, with the `attempt` after them where the entry takes one and one was given. */
	const requests = Object.fromEntries(Object.entries(METHODS).filter(([, entry]) => entry.kind === "engine").map(([method, { args, attempts }]) => [
		method,
		(...given: unknown[]) => {
			if (args === undefined) return request(method as PhoneMethod, given[0]);
			const names = attempts === true && given.length > args.length ? [...args, "attempt"] : args;
			return request(method as PhoneMethod, Object.fromEntries(names.map((name, at) => [name, given[at]])));
		},
	])) as Pick<PhoneEngine, Extract<PhoneEngineMethod, EngineRequestName>>;

	function connect(): Promise<Connection> {
		socket?.close();
		failAll();
		change({ state: "connecting" });
		const opening = new WebSocket(socketUrl);
		socket = opening;
		channel = null;
		// Only the first connection asks: a later one is a paired phone's.
		const asking = asks;
		asks = undefined;
		const hello = makeHello({ desktopKey, phoneKeys, deviceId, token, name, build, ...(asking && { ask: true }) });
		/** The desktop's commitment while its part of the check is awaited, and whether `ready` may count. */
		let committed: Uint8Array | null = null;
		let mayPair = asking === undefined || asking.shownBefore;
		const phoneNonce = makeCheckNonce();
		const session: SessionKeys = hello.session;
		let opened = false;
		let settled = false;
		let own: Channel | null = null;
		let commands: CommandStyle = "posix";
		let timer: unknown;
		// The desktop's silence (issue 867): when any frame last came, and whether a beat was ever heard.
		let lastHeard = clock.now();
		let connectedAt = 0;
		let beaten = false;
		let watchdog: unknown;
		return new Promise(resolve => {
			// `own`: this socket was the engine's until a moment ago, as it is when its close is what settles the connection.
			const settle = (next: Connection, own = false) => {
				clock.clear(timer);
				if (socket === opening || own) change(next);
				if (!settled) {
					settled = true;
					resolve(next);
				}
			};
			// The desktop must answer hello, and then the ready frame, in time.
			const awaitDesktop = (waitMs = timeoutMs) => {
				clock.clear(timer);
				timer = clock.set(() => {
					if (settled) return;
					settle({ state: "unreachable", cause: "unanswered" });
					opening.close();
				}, waitMs);
			};
			const giveUp = (cause: "silent" | "unreadable") => {
				if (!settled) settle({ state: "unreachable", cause: cause === "silent" ? "unanswered" : cause });
				else if (socket === opening && connection.state === "connected") {
					socket = null;
					channel = null;
					failAll();
					change({ state: "lost", replaced: false, cause });
				}
				opening.close();
			};
			// The first answer: only what the pinned desktop key opens counts.
			const onWelcome = (text: string) => {
				if (settled) return;
				const read = openWelcome(text, desktopKey, phoneKeys.secretKey, session);
				if (read === null) return giveUp("unreadable");
				if (read.t === "refused") {
					settle({ state: "refused", revoked: read.revoked });
					return opening.close();
				}
				if (read.stale) {
					settle({ state: "stale", build: read.build });
					return opening.close();
				}
				commands = read.commands;
				own = createChannel(session, read.session, "phone");
				channel = own;
				if (asking !== undefined && read.commit !== undefined) {
					committed = read.commit;
					mayPair = false;
					opening.send(own.seal({ t: "nonce", nonce: b64(phoneNonce) }));
				} else if (mayPair) opening.send(own.seal({ t: "ready" }));
				// A welcome with no check, to a phone that was not shown one: it may not be the computer it was meant for.
				else return refused();
				awaitDesktop();
			};
			const refused = () => {
				settle({ state: "refused", revoked: false });
				opening.close();
			};
			/** The desktop's part of the check, taken only when it is the one committed to. */
			const onReveal = (text: unknown) => {
				const desktopNonce = typeof text === "string" ? fromB64(text) : null;
				if (committed === null || desktopNonce === null || !commitmentHolds(committed, phoneKeys.publicKey, desktopNonce)) return giveUp("unreadable");
				committed = null;
				mayPair = true;
				asking!.onCheck(checkCode({ desktopKey, phoneKey: phoneKeys.publicKey, phoneNonce, desktopNonce }));
				awaitDesktop(ASK_WAIT_MS);
			};
			/** The desktop counts this phone as paired: taken only once it may, see `mayPair`. */
			const onReady = () => {
				if (settled) return;
				if (!mayPair) return refused();
				// Before the page asks for anything: the desktop compares some commands with what it showed.
				if (socket === opening) setCommandStyle(commands);
				settle({ state: "connected" });
				connectedAt = clock.now();
				watchdog = clock.every(() => {
					const now = clock.now();
					// Without beats (an older desktop) the silence counts only once it could have been told.
					if ((beaten || now - connectedAt >= silenceMs) && now - lastHeard >= silenceMs) giveUp("silent");
				}, watchdogCheckMs);
			};
			/** What an encrypted control frame says about this phone and the desktop. */
			const onControl = (kind: unknown, nonce: unknown) => {
				switch (kind) {
					case "reveal":
						if (!settled) onReveal(nonce);
						break;
					case "ready":
						onReady();
						break;
					case "beat":
						beaten = true;
						break;
					case "revoked":
						settle({ state: "revoked" });
						socket = null;
						channel = null;
						failAll();
						opening.close();
						break;
					case "refused":
						refused();
						break;
				}
			};
			/** The desktop's answer to a request, or an event it passed on. */
			const onAnswer = (payload: unknown) => {
				const message = parseServerMessage(JSON.stringify(payload));
				if (message === null) return;
				if (!("id" in message)) return hear(message.event, message.data);
				const entry = waiting.get(message.id);
				if (!entry) return;
				waiting.delete(message.id);
				clock.clear(entry.timer);
				if ("error" in message) entry.failed(new Error(message.error));
				else entry.done(message.result);
			};
			const onFrame = (current: Channel, text: string) => {
				const payload = current.open(text);
				if (payload === null) return giveUp("unreadable");
				if (typeof payload === "object" && payload !== null && "t" in payload) return onControl(payload.t, (payload as { nonce?: unknown }).nonce);
				onAnswer(payload);
			};
			opening.addEventListener("message", event => {
				if (socket !== opening) return;
				lastHeard = clock.now();
				const text = String(event.data);
				if (own === null) onWelcome(text);
				else onFrame(own, text);
			});
			opening.addEventListener("open", () => {
				opened = true;
				opening.send(hello.frame);
				awaitDesktop();
			});
			opening.addEventListener("close", event => {
				clock.stop(watchdog);
				// Whether this socket was the engine's: a connection that did not open must still say so, or it would stay "connecting" for ever (issue 867: nothing would try again).
				const mine = socket === opening;
				if (mine) {
					socket = null;
					channel = null;
					failAll();
				}
				const replaced = event.code === PHONE_CLOSE.replaced;
				if (!settled) {
					if (!opened) return settle({ state: "unreachable", cause: "unopened" }, mine);
					if (event.code === PHONE_CLOSE.busy) return settle({ state: "busy" }, mine);
					// Before any answer, a stale close is an old page that does not speak this protocol.
					if (event.code === PHONE_CLOSE.stale) return settle({ state: "stale", build: "" }, mine);
					return settle(replaced ? { state: "lost", replaced: true } : { state: "unreachable", cause: "closed", code: event.code }, mine);
				}
				if (connection.state === "connected" && socket === null) change({ state: "lost", replaced, cause: "closed", code: event.code });
			});
		});
	}

	return {
		connect,
		connection: () => connection,
		onChange(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		close() {
			const open = socket;
			socket = null;
			channel = null;
			open?.close();
			failAll();
		},
		// The loop also built `writeTerminal`, a call that answers nothing; the hand-written one below replaces it.
		...requests,
		onTerminalChanged: listener => listen("terminalChanged", listener),
		onRepositoryChanged: listener => listen("repositoryChanged", ({ path }) => listener(path)),
		// One that is lost leaves the row's mark, and the Review tab sends it again once connected (issue 1520).
		reviewSeen: seen => void request("reviewSeen", seen).catch(() => undefined),
		onReviewChanged: listener => listen("reviewChanged", listener),
		// Typing is never queued: while not connected it goes nowhere, and the Terminal screen turns its keys off.
		writeTerminal: (id, data) => void request("writeTerminal", { id, data }).catch((error: unknown) => {
			console.warn(`Typing did not reach Timber: ${messageOf(error)}`);
			for (const listener of typingLost) listener(id);
		}),
		onTypingLost(listener) {
			typingLost.add(listener);
			return () => void typingLost.delete(listener);
		},
		subscribeTerminal: id => ask("subscribeTerminal", id),
		unsubscribeTerminal: id => void request("unsubscribeTerminal", id).catch(() => undefined),
		readHiddenInput: id => ask("readHiddenInput", id),
		seeTerminal: id => {
			try {
				options.onSeen?.(id);
			} catch {
				// A page that cannot close its own notifications does not keep the desktop from hearing.
			}
			void request("seeTerminal", id).catch(() => undefined);
		},
		onTerminalOutput: listener => listen("terminalOutput", listener),
		onTerminalSize: listener => listen("terminalSize", listener),
		onShownAsked: listener => listen("shownAsked", listener),
		answerShown: (ask, shown) => void request("answerShown", { ask, shown }).catch(() => undefined),
		// Issue 823: saving an edited file. Its parts change nothing on the desktop's disk, so only the last request, a
		// write that writes the file, says it may still have run when it hears nothing.
		async saveWorktreeFile({ text, ...file }) {
			const bytes = new TextEncoder().encode(text);
			const { id } = await ask("startFileSave", { ...file, size: bytes.length });
			for (let offset = 0; offset < bytes.length; offset += UPLOAD_PART_BYTES) {
				await request("fileSavePart", { id, offset, data: b64(bytes.subarray(offset, offset + UPLOAD_PART_BYTES)) });
			}
			return await ask("finishFileSave", id);
		},
		// Read as the event is, so an answer without a permission cannot allow it: anything malformed allows nothing.
		readPermissions: async () => permissionsOf(await request("readPermissions")) ?? nothingAllowed(),
		onPermissionsChanged: listener => listen("permissionsChanged", listener),
		onFetchChanged: listener => listen("fetchChanged", listener),
		onSidebarChanged: listener => listen("sidebarChanged", listener),
		onPullRequestsChanged: listener => listen("pullRequestsChanged", ({ repository }) => listener(repository)),
		onBotsChanged: listener => listen("botsChanged", ({ repository }) => listener(repository)),
		onAgentsChanged: listener => listen("agentsChanged", () => listener()),
		onChopsChanged: listener => listen("chopsChanged", ({ repository }) => listener(repository)),
		onChopOptionsChanged: listener => listen("chopOptionsChanged", () => listener()),
		onSleepingSessionsChanged: listener => listen("sleepingSessionsChanged", () => listener()),
		onSleepingChanged: listener => listen("sleepingChanged", ({ worktrees }) => listener(worktrees)),
		onOrchestrationChanged: listener => listen("orchestrationChanged", ({ shown }) => listener(shown)),
		onLandingLookChanged: listener => listen("landingLookChanged", listener),
		onLandingChanged: listener => listen("landingChanged", listener),
		onPlanLimitsChanged: listener => listen("planLimitsChanged", listener),
		onDispatchesTold: listener => listen("dispatchesTold", listener),
		onCrewQuestionsChanged: listener => listen("crewQuestionsChanged", listener),
		onCrewPlanChanged: listener => listen("crewPlanChanged", listener),
		onFollowUpsChanged: listener => listen("followUpsChanged", listener),
		onPushChanged: listener => listen("pushChanged", ({ enabled }) => listener(enabled)),
		onWorktreeEdited: listener => listen("worktreeEdited", listener),
		watchWorktree: place => request("watchWorktree", place).then(() => undefined),
		readPush: () => ask("readPush"),
		setPush: subscription => ask("setPush", subscription),
		onNoticeCleared: listener => listen("noticeCleared", ({ session }) => listener(session)),
		// Issue 866: a file's parts are plain calls, so a lost connection says so at once and the page may start the file again.
		startUpload: upload => ask("startUpload", upload),
		uploadPart: part => request("uploadPart", part).then(() => undefined),
		dropUpload: id => request("dropUpload", id).then(() => undefined),
		// Typing a message with files is a write, but it only types: it waits a short while, not a Pull's, and says it may have gone when it hears nothing.
		sendUploads: uploads => ask("sendUploads", uploads),
		sendProblemReport: report => ask("sendProblemReport", report),
		newAppCode: () => ask("newAppCode"),
		readIssueAttempt: attempt => ask("readIssueAttempt", attempt),
		startRemovals: removals => ask("startRemovals", removals),
		readRemovals: () => ask("readRemovals"),
		dismissRemovals: id => request("dismissRemovals", id).then(() => undefined),
		onRemovalsChanged: listener => listen("removalsChanged", listener),
		// Issue 829: a recording in parts, then its words. One given up, by the person or by a lost answer, is dropped on the desktop too.
		async dictateClip(clip, signal) {
			const { id } = await ask("startClip", { size: clip.length });
			const drop = () => void request("dropClip", id).catch(() => undefined);
			signal.addEventListener("abort", drop, { once: true });
			try {
				for (let offset = 0; offset < clip.length && !signal.aborted; offset += UPLOAD_PART_BYTES) {
					await request("clipPart", { id, offset, data: b64(clip.subarray(offset, offset + UPLOAD_PART_BYTES)) });
				}
				if (!signal.aborted) return await ask("finishClip", id);
				drop();
				return { outcome: "cancelled" };
			} catch (error) {
				if (signal.aborted) return { outcome: "cancelled" };
				drop();
				throw error;
			} finally {
				signal.removeEventListener("abort", drop);
			}
		},
	};
}

/** A removal that waits or runs (issue 1346). */
function isRemovalRow(value: unknown): boolean {
	const row = value as { repository?: unknown; path?: unknown; status?: unknown } | null;
	return typeof row?.repository === "string" && typeof row.path === "string" && (row.status === "waiting" || row.status === "removing");
}

/** How one press of Remove ended. */
function isEndedRemovals(value: unknown): boolean {
	const end = value as Partial<Record<"id" | "repository" | "name" | "removed" | "failures", unknown>> | null;
	if (typeof end?.id !== "string" || typeof end.repository !== "string" || typeof end.name !== "string" || !isCount(end.removed) || !Array.isArray(end.failures)) return false;
	return end.failures.every(failure => {
		const { label, problem } = (failure ?? {}) as { label?: unknown; problem?: unknown };
		return typeof label === "string" && typeof problem === "string";
	});
}

/** The removals as the desktop tells them: what waits or runs, and this phone's ends. Anything else is null. */
function readPhoneRemovals(data: unknown): PhoneEvents["removalsChanged"] | null {
	const state = data as { active?: unknown; ended?: unknown } | null;
	return Array.isArray(state?.active) && state.active.every(isRemovalRow) && Array.isArray(state.ended) && state.ended.every(isEndedRemovals) ? data as PhoneEvents["removalsChanged"] : null;
}

/** An event that only names a repository. Anything else is null. */
function readRepositoryNamed(data: unknown): { repository: string } | null {
	const repository = (data as { repository?: unknown } | null)?.repository;
	return typeof repository === "string" && repository !== "" ? { repository } : null;
}

/** An event that says only that something changed: an object, whatever it holds. Anything else is null. */
const readNothing = (data: unknown): Record<string, never> | null => (typeof data === "object" && data !== null && !Array.isArray(data) ? {} : null);

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** Where Dispatch stands as the desktop sends it (issue 1093): a repository, its lists, and its two counts. Anything else is null. */
function readDispatchState(data: unknown): PhoneEvents["dispatchesTold"] | null {
	const state = data as Partial<Record<keyof PhoneEvents["dispatchesTold"], unknown>> | null;
	if (typeof state?.repository !== "string" || state.repository === "" || !isCount(state.limit) || !isCount(state.taken)) return null;
	return [state.starting, state.failures, state.workers, state.queue, state.notOffered, state.crews ?? [], state.notStarted ?? []].every(Array.isArray) ? data as PhoneEvents["dispatchesTold"] : null;
}

/** One crew question as the desktop sends it: who asked, its words, and whether its command waits. */
function isCrewQuestion(value: unknown): boolean {
	const question = value as Partial<Record<keyof CrewQuestion, unknown>> | null;
	if (typeof question !== "object" || question === null) return false;
	const texts = [question.session, question.id, question.repository, question.worktree, question.name, question.text];
	return texts.every(each => typeof each === "string") && typeof question.askedAt === "number" && (question.waiting === null || typeof question.waiting === "boolean");
}

/** The crew questions that wait (issue 1236): the whole list. Anything else is null. */
const readCrewQuestionList = (data: unknown): PhoneEvents["crewQuestionsChanged"] | null =>
	Array.isArray(data) && data.every(isCrewQuestion) ? data as PhoneEvents["crewQuestionsChanged"] : null;

/** A repository's plan as it stands (issue 1243): the whole view. Anything else is null. */
function readCrewPlanView(data: unknown): PhoneEvents["crewPlanChanged"] | null {
	const view = data as Partial<Record<keyof PhoneEvents["crewPlanChanged"], unknown>> | null;
	const isPlan = (plan: unknown) => plan === null || Array.isArray((plan as { rows?: unknown } | undefined)?.rows);
	const whole = typeof view?.repository === "string" && typeof view.paused === "boolean" && typeof view.deciding === "boolean" && Array.isArray(view.asks) && isPlan(view.proposed) && isPlan(view.approved);
	return whole ? data as PhoneEvents["crewPlanChanged"] : null;
}

/** A repository's waiting messages (issue 1529): the whole list. Anything else is null. */
function readFollowUpList(data: unknown): PhoneEvents["followUpsChanged"] | null {
	const list = data as Partial<Record<keyof PhoneEvents["followUpsChanged"], unknown>> | null;
	return typeof list?.repository === "string" && Array.isArray(list.followUps) && Array.isArray(list.checks) ? data as PhoneEvents["followUpsChanged"] : null;
}

/** A part of output as the desktop sends it: an id, a seq, the text, and perhaps reset. Anything else is null. */
function readTerminalOutput(data: unknown): PhoneEvents["terminalOutput"] | null {
	const part = data as { id?: unknown; seq?: unknown; data?: unknown; reset?: unknown } | null;
	if (typeof part?.id !== "string" || !isCount(part.seq) || typeof part.data !== "string") return null;
	return part.reset === true ? { id: part.id, seq: part.seq, data: part.data, reset: true } : { id: part.id, seq: part.seq, data: part.data };
}

/** A terminal's size as the desktop sends it: an id and whole columns and rows. Anything else is null. */
function readTerminalSize(data: unknown): PhoneEvents["terminalSize"] | null {
	const size = data as { id?: unknown; cols?: unknown; rows?: unknown; taken?: unknown } | null;
	if (typeof size?.id !== "string" || !isCount(size.cols) || !isCount(size.rows) || size.cols === 0 || size.rows === 0) return null;
	return { id: size.id, cols: size.cols, rows: size.rows, ...(size.taken === true ? { taken: true as const } : {}) };
}

/** The desktop asking whether this phone shows a session: a counter and the session's id. Anything else is null. */
function readShownAsked(data: unknown): PhoneEvents["shownAsked"] | null {
	const asked = data as { ask?: unknown; id?: unknown } | null;
	if (!isCount(asked?.ask) || typeof asked.id !== "string") return null;
	return { ask: asked.ask, id: asked.id };
}

/** What the desktop lets phones do, as it sends it: every permission, each true or false. Anything else is null. */
function permissionsOf(data: unknown): PhonePermissions | null {
	const sent = data as Partial<Record<PhonePermission, unknown>> | null;
	if (sent === null || typeof sent !== "object" || !PHONE_PERMISSIONS.every(name => typeof sent[name] === "boolean")) return null;
	return Object.fromEntries(PHONE_PERMISSIONS.map(name => [name, sent[name]])) as PhonePermissions;
}

/** Every permission off. */
const nothingAllowed = (): PhonePermissions => Object.fromEntries(PHONE_PERMISSIONS.map(name => [name, false])) as PhonePermissions;

/** How each event the desktop passes on is read: what it carries, or null for anything malformed, which is dropped. */
export const EVENT_READERS: { [Name in PhoneEventName]-?: (data: unknown) => PhoneEvents[Name] | null } = {
	terminalChanged: data => readTerminalChange(data),
	repositoryChanged: data => {
		const path = (data as { path?: unknown } | null)?.path;
		return typeof path === "string" ? { path } : null;
	},
	terminalOutput: data => readTerminalOutput(data),
	terminalSize: data => readTerminalSize(data),
	fetchChanged: data => readRepositoryFetch(data),
	shownAsked: data => readShownAsked(data),
	noticeCleared: data => {
		const session = (data as { session?: unknown } | null)?.session;
		return typeof session === "string" && session !== "" ? { session } : null;
	},
	sidebarChanged: data => readSidebarState(data),
	pullRequestsChanged: data => readRepositoryNamed(data),
	chopsChanged: data => readRepositoryNamed(data),
	reviewChanged: data => readReviewChange(data),
	botsChanged: data => readRepositoryNamed(data),
	agentsChanged: data => readNothing(data),
	chopOptionsChanged: data => readNothing(data),
	sleepingSessionsChanged: data => readNothing(data),
	sleepingChanged: data => {
		const worktrees = (data as { worktrees?: unknown } | null)?.worktrees;
		return Array.isArray(worktrees) && worktrees.every(each => typeof each === "string") ? { worktrees } : null;
	},
	orchestrationChanged: data => {
		const shown = (data as { shown?: unknown } | null)?.shown;
		return typeof shown === "boolean" ? { shown } : null;
	},
	landingLookChanged: data => {
		const { shown, colors } = (data ?? {}) as { shown?: unknown; colors?: unknown };
		const picked = readLandingColors(colors);
		return typeof shown === "boolean" && picked !== undefined ? { shown, colors: picked } : null;
	},
	landingChanged: data => readLandingNews(data),
	dispatchesTold: data => readDispatchState(data),
	planLimitsChanged: data => readPlanLimitsShown(data),
	crewQuestionsChanged: data => readCrewQuestionList(data),
	crewPlanChanged: data => readCrewPlanView(data),
	followUpsChanged: data => readFollowUpList(data),
	pushChanged: data => {
		const enabled = (data as { enabled?: unknown } | null)?.enabled;
		return typeof enabled === "boolean" ? { enabled } : null;
	},
	permissionsChanged: data => permissionsOf(data),
	removalsChanged: data => readPhoneRemovals(data),
	worktreeEdited: data => {
		const place = data as { repository?: unknown; worktree?: unknown } | null;
		return typeof place?.repository === "string" && place.repository !== "" && typeof place.worktree === "string" && place.worktree !== "" ? { repository: place.repository, worktree: place.worktree } : null;
	},
};

const PHONE_EVENT_NAMES = Object.keys(EVENT_READERS) as PhoneEventName[];

/** A review change as the desktop sends it (issue 1520): the worktree, and the person's login or null. */
function readReviewChange(data: unknown): PhoneEvents["reviewChanged"] | null {
	const change = data as Partial<Record<keyof PhoneEvents["reviewChanged"], unknown>> | null;
	const whole = typeof change?.repository === "string" && typeof change.worktree === "string" && (change.login === null || typeof change.login === "string");
	return whole ? data as PhoneEvents["reviewChanged"] : null;
}

/** A fetch failure as the desktop sends it: one of the three kinds, what Git said, and when. */
function isFetchFailure(value: unknown): boolean {
	const failure = value as { kind?: unknown; message?: unknown; at?: unknown } | null;
	return typeof failure === "object" && failure !== null && FAILURE_KINDS.includes(failure.kind as string) && typeof failure.message === "string" && typeof failure.at === "number";
}

/** A fetch status as the desktop sends it: the repository, whether it fetches, when it last worked, and why the last failed or null. Anything else is null. */
function readRepositoryFetch(data: unknown): PhoneEvents["fetchChanged"] | null {
	const fetch = data as { repository?: unknown; fetching?: unknown; lastFetched?: unknown; failure?: unknown } | null;
	if (typeof fetch?.repository !== "string" || typeof fetch.fetching !== "boolean") return null;
	if (fetch.lastFetched !== null && typeof fetch.lastFetched !== "number") return null;
	return fetch.failure === null || isFetchFailure(fetch.failure) ? data as PhoneEvents["fetchChanged"] : null;
}

const FAILURE_KINDS: readonly string[] = ["offline", "authentication", "failed"];

/** A repository's landing as the desktop sends it: the repository, and the landing or null. Anything else is null. */
function readLandingNews(data: unknown): PhoneEvents["landingChanged"] | null {
	const news = data as { repository?: unknown; landing?: unknown } | null;
	if (typeof news?.repository !== "string") return null;
	if (news.landing === null) return data as PhoneEvents["landingChanged"];
	const landing = news.landing as { id?: unknown; repository?: unknown; phase?: unknown; steps?: unknown } | undefined;
	const whole = typeof landing?.id === "string" && typeof landing.repository === "string" && typeof landing.phase === "string" && Array.isArray(landing.steps);
	return whole ? data as PhoneEvents["landingChanged"] : null;
}

/** A terminal change as the desktop sends it: an id, and the session or null. Anything else is null. */
function readTerminalChange(data: unknown): PhoneEvents["terminalChanged"] | null {
	const change = data as Partial<PhoneEvents["terminalChanged"]> | null;
	if (typeof change?.id !== "string") return null;
	if (change.session !== null && typeof change.session !== "object") return null;
	return change as PhoneEvents["terminalChanged"];
}
