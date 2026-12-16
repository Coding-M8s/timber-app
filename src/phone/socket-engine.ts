import type nacl from "tweetnacl";
import { messageOf } from "../shared/error-message";
import type { PhoneEngine, PhoneEngineMethod, PhoneEventName, PhoneEvents, PhoneSocketMethod } from "../shared/phone/methods";
import { PHONE_CLOSE, PHONE_SOCKET_PATH, parseServerMessage } from "../shared/phone/protocol";
import { type Clock, realClock } from "../shared/clock";
import { readSidebarState } from "../shared/sidebar-state";
import type { PhoneSaveResult } from "../shared/phone/file-saves";
import { PHONE_PERMISSIONS, type PhonePermission, type PhonePermissions } from "../shared/phone/settings";
import { UPLOAD_PART_BYTES } from "../shared/phone/uploads";
import { type Channel, type SessionKeys, b64, createChannel, makeHello, openWelcome } from "../shared/phone/secure-channel";

/**
 * The phone page's Engine: the desktop's own handlers, called over the
 * bridge's WebSocket inside the encrypted channel (see docs/phone.md).
 * The events the desktop passes on are heard through the Engine's own
 * `onTerminalChanged` and `onRepositoryChanged`. Screens take a
 * `PhoneEngine` and never see the socket. Request ids are a
 * counter, so nothing here needs crypto.randomUUID or crypto.subtle, which a
 * phone's plain http page lacks.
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
	/** How long a request, or the desktop's answers while connecting, may take. */
	timeoutMs?: number;
	/** How long the Changes reads may wait, as long as the window gives them. */
	readTimeoutMs?: number;
	/** How long a write may wait: hooks, signing, and a push can take long, and the window gives them no limit. Longer than the desktop's own limits, so the desktop answers first. */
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
	const listeners = new Set<(connection: Connection) => void>();
	const heard: { [Name in PhoneEventName]: Set<(data: PhoneEvents[Name]) => void> } = {
		terminalChanged: new Set(), repositoryChanged: new Set(), terminalOutput: new Set(), terminalSize: new Set(), fetchChanged: new Set(), shownAsked: new Set(), noticeCleared: new Set(),
		sidebarChanged: new Set(), pullRequestsChanged: new Set(), agentsChanged: new Set(), sleepingChanged: new Set(), pushChanged: new Set(), permissionsChanged: new Set(), worktreeEdited: new Set(), chopsChanged: new Set(), chopOptionsChanged: new Set(), botsChanged: new Set(),
	};
	function listen<Name extends PhoneEventName>(event: Name, listener: (data: PhoneEvents[Name]) => void): () => void {
		(heard[event] as Set<typeof listener>).add(listener);
		return () => void (heard[event] as Set<typeof listener>).delete(listener);
	}
	/** An event from the desktop, passed on only while connected. Malformed data is dropped. */
	function hear(event: string, data: unknown): void {
		if (connection.state !== "connected" || !Object.hasOwn(EVENT_READERS, event)) return;
		const name = event as PhoneEventName;
		const read = (EVENT_READERS[name] as (data: unknown) => PhoneEvents[typeof name] | null)(data);
		if (read !== null) for (const listener of heard[name] as Set<(data: typeof read) => void>) listener(read);
	}

	function change(next: Connection): void {
		connection = next;
		for (const listener of listeners) listener(next);
	}

	function failAll(): void {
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
				failed(new TimedOut("Timber did not answer in time."));
			}, waitMs);
			waiting.set(id, { done, failed, timer });
			on.send(sealed.seal({ id, method, params }));
		});
	}

	function call(method: PhoneEngineMethod | PhoneSocketMethod, params?: unknown, waitMs?: number): Promise<unknown> {
		if (connection.state !== "connected" || socket === null || channel === null) return Promise.reject(new Error(NOT_CONNECTED));
		return send(socket, channel, method, params, waitMs);
	}

	/** A write: one that was sent and got no answer says it may still have run, since the desktop runs on without the phone. */
	function write(method: PhoneEngineMethod | PhoneSocketMethod, params: unknown, waitMs = writeTimeoutMs): Promise<unknown> {
		return call(method, params, waitMs).catch((error: unknown) => {
			throw error instanceof TimedOut || error instanceof Lost ? new Error(writeUnknown(error.message)) : error;
		});
	}

	/** A write that only types or saves a setting: it answers at once or not at all, so it never waits as long as a Pull. */
	const quickWrite = (method: PhoneEngineMethod | PhoneSocketMethod, params: unknown) => write(method, params, Math.min(timeoutMs * 2, writeTimeoutMs));

	function connect(): Promise<Connection> {
		socket?.close();
		failAll();
		change({ state: "connecting" });
		const opening = new WebSocket(socketUrl);
		socket = opening;
		channel = null;
		const hello = makeHello({ desktopKey, phoneKeys, deviceId, token, name, build });
		const session: SessionKeys = hello.session;
		let opened = false;
		let settled = false;
		let own: Channel | null = null;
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
			const awaitDesktop = () => {
				clock.clear(timer);
				timer = clock.set(() => {
					if (settled) return;
					settle({ state: "unreachable", cause: "unanswered" });
					opening.close();
				}, timeoutMs);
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
				own = createChannel(session, read.session, "phone");
				channel = own;
				opening.send(own.seal({ t: "ready" }));
				awaitDesktop();
			};
			/** What an encrypted control frame says about this phone and the desktop. */
			const onControl = (kind: unknown) => {
				switch (kind) {
					case "ready":
						if (!settled) {
							settle({ state: "connected" });
							connectedAt = clock.now();
							watchdog = clock.every(() => {
								const now = clock.now();
								// Without beats (an older desktop) the silence counts only once it could have been told.
								if ((beaten || now - connectedAt >= silenceMs) && now - lastHeard >= silenceMs) giveUp("silent");
							}, watchdogCheckMs);
						}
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
						settle({ state: "refused", revoked: false });
						opening.close();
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
				if (typeof payload === "object" && payload !== null && "t" in payload) return onControl(payload.t);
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
		listRepositories: () => call("listRepositories") as ReturnType<PhoneEngine["listRepositories"]>,
		listTerminals: () => call("listTerminals") as ReturnType<PhoneEngine["listTerminals"]>,
		listSidebarTags: () => call("listSidebarTags") as ReturnType<PhoneEngine["listSidebarTags"]>,
		listTags: () => call("listTags") as ReturnType<PhoneEngine["listTags"]>,
		loadRepository: path => call("loadRepository", path) as ReturnType<PhoneEngine["loadRepository"]>,
		onTerminalChanged: listener => listen("terminalChanged", listener),
		onRepositoryChanged: listener => listen("repositoryChanged", ({ path }) => listener(path)),
		readFileChanges: request => call("readFileChanges", request, readTimeoutMs) as ReturnType<PhoneEngine["readFileChanges"]>,
		readFileDiff: request => call("readFileDiff", request, readTimeoutMs) as ReturnType<PhoneEngine["readFileDiff"]>,
		readChangedFile: request => call("readChangedFile", request, readTimeoutMs) as ReturnType<PhoneEngine["readChangedFile"]>,
		// The commit history (issue 818): another phone's page of the same worktree stops this one, which answers "stopped".
		readCommitHistory: request => call("readCommitHistory", request, readTimeoutMs) as ReturnType<PhoneEngine["readCommitHistory"]>,
		readCommitFiles: request => call("readCommitFiles", request, readTimeoutMs) as ReturnType<PhoneEngine["readCommitFiles"]>,
		readCommitFileDiff: request => call("readCommitFileDiff", request, readTimeoutMs) as ReturnType<PhoneEngine["readCommitFileDiff"]>,
		readTerminal: id => call("readTerminal", id) as ReturnType<PhoneEngine["readTerminal"]>,
		// Typing is never queued: while not connected it goes nowhere, and the Terminal screen turns its keys off.
		writeTerminal: (id, data) => void call("writeTerminal", { id, data }).catch((error: unknown) => console.warn(`Typing did not reach Timber: ${messageOf(error)}`)),
		subscribeTerminal: id => call("subscribeTerminal", id) as ReturnType<PhoneEngine["subscribeTerminal"]>,
		unsubscribeTerminal: id => void call("unsubscribeTerminal", id).catch(() => undefined),
		widenTerminal: (id, cols) => void call("widenTerminal", { id, cols }).catch(() => undefined),
		seeTerminal: id => {
			try {
				options.onSeen?.(id);
			} catch {
				// A page that cannot close its own notifications does not keep the desktop from hearing.
			}
			void call("seeTerminal", id).catch(() => undefined);
		},
		onTerminalOutput: listener => listen("terminalOutput", listener),
		onTerminalSize: listener => listen("terminalSize", listener),
		onShownAsked: listener => listen("shownAsked", listener),
		answerShown: (ask, shown) => void call("answerShown", { ask, shown }).catch(() => undefined),
		readPullSetting: () => call("readPullSetting") as ReturnType<PhoneEngine["readPullSetting"]>,
		readShowIgnoredFiles: () => call("readShowIgnoredFiles") as ReturnType<PhoneEngine["readShowIgnoredFiles"]>,
		// The file browser's reads (issue 822) may wait on Git or a large folder, as a Changes read does.
		listWorktreeFolder: request => call("listWorktreeFolder", request, readTimeoutMs) as ReturnType<PhoneEngine["listWorktreeFolder"]>,
		listWorktreeFiles: request => call("listWorktreeFiles", request, readTimeoutMs) as ReturnType<PhoneEngine["listWorktreeFiles"]>,
		readWorktreeFile: request => call("readWorktreeFile", request, readTimeoutMs) as ReturnType<PhoneEngine["readWorktreeFile"]>,
		readImageFile: request => call("readImageFile", request, readTimeoutMs) as ReturnType<PhoneEngine["readImageFile"]>,
		// The text of the files (issue 915): `git grep` stops itself within 10 seconds; another phone's search stops this one, which answers "stopped".
		searchWorktreeText: request => call("searchWorktreeText", request, readTimeoutMs) as ReturnType<PhoneEngine["searchWorktreeText"]>,
		// Issue 823: whether an open file changed, and saving an edited one. Its parts change nothing on the desktop's disk, so
		// only the last call, which writes the file, says it may still have run when it hears nothing.
		readFileStamp: request => call("readFileStamp", request, readTimeoutMs) as ReturnType<PhoneEngine["readFileStamp"]>,
		async saveWorktreeFile({ text, ...request }) {
			const bytes = new TextEncoder().encode(text);
			const { id } = await call("startFileSave", { ...request, size: bytes.length }) as { id: string };
			for (let offset = 0; offset < bytes.length; offset += UPLOAD_PART_BYTES) {
				await call("fileSavePart", { id, offset, data: b64(bytes.subarray(offset, offset + UPLOAD_PART_BYTES)) });
			}
			return await write("finishFileSave", id, Math.min(readTimeoutMs, writeTimeoutMs)) as PhoneSaveResult;
		},
		stageFiles: request => write("stageFiles", request) as ReturnType<PhoneEngine["stageFiles"]>,
		unstageFiles: request => write("unstageFiles", request) as ReturnType<PhoneEngine["unstageFiles"]>,
		commitStaged: request => write("commitStaged", request) as ReturnType<PhoneEngine["commitStaged"]>,
		resolveConflict: request => write("resolveConflict", request) as ReturnType<PhoneEngine["resolveConflict"]>,
		finishOperation: request => write("finishOperation", request) as ReturnType<PhoneEngine["finishOperation"]>,
		// Read as the event is, so an answer without a permission cannot allow it: anything malformed allows nothing.
		readPermissions: async () => permissionsOf(await call("readPermissions")) ?? nothingAllowed(),
		onPermissionsChanged: listener => listen("permissionsChanged", listener),
		runSyncAction: request => write("runSyncAction", request) as ReturnType<PhoneEngine["runSyncAction"]>,
		listStartableAgents: () => call("listStartableAgents") as ReturnType<PhoneEngine["listStartableAgents"]>,
		listSessionStarts: () => call("listSessionStarts") as ReturnType<PhoneEngine["listSessionStarts"]>,
		readSetupWait: repository => call("readSetupWait", repository) as ReturnType<PhoneEngine["readSetupWait"]>,
		// Issue 918. Timber reads the settings, and may wait for the last look at the repository.
		listWorkflows: repository => call("listWorkflows", repository, readTimeoutMs) as ReturnType<PhoneEngine["listWorkflows"]>,
		readHeadSubject: request => call("readHeadSubject", request, readTimeoutMs) as ReturnType<PhoneEngine["readHeadSubject"]>,
		newWorktree: request => write("newWorktree", request) as ReturnType<PhoneEngine["newWorktree"]>,
		// Issue 821. Timber asks the tracker for the issues, so they wait as long as the Changes reads do.
		readIssueTrackers: repository => call("readIssueTrackers", repository, readTimeoutMs) as ReturnType<PhoneEngine["readIssueTrackers"]>,
		listIssues: request => call("listIssues", request, readTimeoutMs) as ReturnType<PhoneEngine["listIssues"]>,
		searchIssues: request => call("searchIssues", request, readTimeoutMs) as ReturnType<PhoneEngine["searchIssues"]>,
		// Issue 919. The window's calls take their parts one by one; a request carries one thing.
		readMoveSupport: (repository, tracker) => call("readMoveSupport", { repository, tracker }, readTimeoutMs) as ReturnType<PhoneEngine["readMoveSupport"]>,
		readIssueStatuses: request => call("readIssueStatuses", request, readTimeoutMs) as ReturnType<PhoneEngine["readIssueStatuses"]>,
		updateIssue: (repository, key, update) => write("updateIssue", { repository, key, update }) as ReturnType<PhoneEngine["updateIssue"]>,
		listBranches: repository => call("listBranches", repository, readTimeoutMs) as ReturnType<PhoneEngine["listBranches"]>,
		openWorktree: request => write("openWorktree", request) as ReturnType<PhoneEngine["openWorktree"]>,
		// A tag or a color is a quick save, and its sheet cannot be closed while it waits: it waits as a read does, not as long as a commit.
		setWorktreeTag: request => write("setWorktreeTag", request, timeoutMs) as ReturnType<PhoneEngine["setWorktreeTag"]>,
		setHeaderColor: (target, color) => write("setHeaderColor", { target, color }, timeoutMs) as ReturnType<PhoneEngine["setHeaderColor"]>,
		openTerminal: request => write("openTerminal", request) as ReturnType<PhoneEngine["openTerminal"]>,
		// Issue 813: a close takes about 2 seconds, so it waits a short while, not a Pull's; no answer says it may have run.
		closeTerminal: id => write("closeTerminal", id, timeoutMs) as ReturnType<PhoneEngine["closeTerminal"]>,
		rebaseWorktree: request => write("rebaseWorktree", request) as ReturnType<PhoneEngine["rebaseWorktree"]>,
		createPullRequest: request => write("createPullRequest", request) as ReturnType<PhoneEngine["createPullRequest"]>,
		// Issue 458. A preview waits as the window's does (the main process stops a stuck one after 30 seconds). An apply runs scripts before deletion, so it waits as long as a Pull; no answer says it may have run.
		previewDone: request => write("previewDone", request, 60_000) as ReturnType<PhoneEngine["previewDone"]>,
		applyDone: request => write("applyDone", request) as ReturnType<PhoneEngine["applyDone"]>,
		discardFiles: request => write("discardFiles", request) as ReturnType<PhoneEngine["discardFiles"]>,
		listRepositoryGroups: () => call("listRepositoryGroups") as ReturnType<PhoneEngine["listRepositoryGroups"]>,
		// `timber __app-pr` may take as long as a Changes read.
		readPullRequests: path => call("readPullRequests", path, readTimeoutMs) as ReturnType<PhoneEngine["readPullRequests"]>,
		// Timber reads the comments over the network, as it reads the pull requests.
		readPullRequestComments: request => call("readPullRequestComments", request, readTimeoutMs) as ReturnType<PhoneEngine["readPullRequestComments"]>,
		readIssue: request => call("readIssue", request, readTimeoutMs) as ReturnType<PhoneEngine["readIssue"]>,
		readIssueDetails: request => call("readIssueDetails", request, readTimeoutMs) as ReturnType<PhoneEngine["readIssueDetails"]>,
		// Issue 920. Timber reads each attempt with Git, which may take as long as a Changes read. A pick is a write: one with no answer may have run.
		listArenas: repository => call("listArenas", repository, readTimeoutMs) as ReturnType<PhoneEngine["listArenas"]>,
		inspectArena: request => call("inspectArena", request, readTimeoutMs) as ReturnType<PhoneEngine["inspectArena"]>,
		listSleepingAgents: () => call("listSleepingAgents") as ReturnType<PhoneEngine["listSleepingAgents"]>,
		pickArena: request => write("pickArena", request) as ReturnType<PhoneEngine["pickArena"]>,
		fetchStatuses: () => call("fetchStatuses") as ReturnType<PhoneEngine["fetchStatuses"]>,
		// A fetch changes remote-tracking refs and may take as long as a Pull's: it is a write, so one with no answer says it may have run.
		fetchNow: path => write("fetchNow", path) as ReturnType<PhoneEngine["fetchNow"]>,
		// Issue 913. A move only writes the app's settings: it waits a short while, not a Pull's, and says it may have gone when it hears nothing.
		reorderRepositories: order => quickWrite("reorderRepositories", { order }) as ReturnType<PhoneEngine["reorderRepositories"]>,
		reorderWorktrees: (repository, order) => quickWrite("reorderWorktrees", { repository, order }) as ReturnType<PhoneEngine["reorderWorktrees"]>,
		placeRepository: (path, group, order) => quickWrite("placeRepository", { path, group, order }) as ReturnType<PhoneEngine["placeRepository"]>,
		moveRepositoryGroup: (id, parent, before) => quickWrite("moveRepositoryGroup", { id, parent, before }) as ReturnType<PhoneEngine["moveRepositoryGroup"]>,
		// Issue 914: the desktop answers these only with the `repositories` permission.
		listHostFolders: request => call("listHostFolders", request, readTimeoutMs) as ReturnType<PhoneEngine["listHostFolders"]>,
		addRepositoryFolder: request => write("addRepositoryFolder", request) as ReturnType<PhoneEngine["addRepositoryFolder"]>,
		removeRepository: path => write("removeRepository", path) as ReturnType<PhoneEngine["removeRepository"]>,
		onFetchChanged: listener => listen("fetchChanged", listener),
		onSidebarChanged: listener => listen("sidebarChanged", listener),
		onPullRequestsChanged: listener => listen("pullRequestsChanged", ({ repository }) => listener(repository)),
		// Issue 917: the desktop answers the bots from memory; a switch turned on has Timber list them first.
		readBotOverview: repository => call("readBotOverview", repository) as ReturnType<PhoneEngine["readBotOverview"]>,
		setBotEnabled: (repository, name, on) => write("setBotEnabled", { repository, name, on }) as ReturnType<PhoneEngine["setBotEnabled"]>,
		onBotsChanged: listener => listen("botsChanged", ({ repository }) => listener(repository)),
		onAgentsChanged: listener => listen("agentsChanged", () => listener()),
		onChopsChanged: listener => listen("chopsChanged", ({ repository }) => listener(repository)),
		onChopOptionsChanged: listener => listen("chopOptionsChanged", () => listener()),
		listChops: request => call("listChops", request) as ReturnType<PhoneEngine["listChops"]>,
		readChopOptions: repository => call("readChopOptions", repository) as ReturnType<PhoneEngine["readChopOptions"]>,
		runChop: request => write("runChop", request) as ReturnType<PhoneEngine["runChop"]>,
		onSleepingChanged: listener => listen("sleepingChanged", ({ worktrees }) => listener(worktrees)),
		onPushChanged: listener => listen("pushChanged", ({ enabled }) => listener(enabled)),
		onWorktreeEdited: listener => listen("worktreeEdited", listener),
		watchWorktree: place => call("watchWorktree", place).then(() => undefined),
		readPush: () => call("readPush") as ReturnType<PhoneEngine["readPush"]>,
		setPush: subscription => write("setPush", subscription) as ReturnType<PhoneEngine["setPush"]>,
		onNoticeCleared: listener => listen("noticeCleared", ({ session }) => listener(session)),
		// Issue 866: a file's parts are plain calls, so a lost connection says so at once and the page may start the file again.
		startUpload: request => call("startUpload", request) as ReturnType<PhoneEngine["startUpload"]>,
		uploadPart: part => call("uploadPart", part).then(() => undefined),
		dropUpload: id => call("dropUpload", id).then(() => undefined),
		// Typing a message with files is a write, but it only types: it waits a short while, not a Pull's, and says it may have gone when it hears nothing.
		sendUploads: request => quickWrite("sendUploads", request) as ReturnType<PhoneEngine["sendUploads"]>,
		newAppCode: () => call("newAppCode") as ReturnType<PhoneEngine["newAppCode"]>,
	};
}

/** An event that only names a repository. Anything else is null. */
function readRepositoryNamed(data: unknown): { repository: string } | null {
	const repository = (data as { repository?: unknown } | null)?.repository;
	return typeof repository === "string" && repository !== "" ? { repository } : null;
}

/** An event that says only that something changed: an object, whatever it holds. Anything else is null. */
const readNothing = (data: unknown): Record<string, never> | null => (typeof data === "object" && data !== null && !Array.isArray(data) ? {} : null);

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** A part of output as the desktop sends it: an id, a seq, the text, and perhaps reset. Anything else is null. */
function readTerminalOutput(data: unknown): PhoneEvents["terminalOutput"] | null {
	const part = data as { id?: unknown; seq?: unknown; data?: unknown; reset?: unknown } | null;
	if (typeof part?.id !== "string" || !isCount(part.seq) || typeof part.data !== "string") return null;
	return part.reset === true ? { id: part.id, seq: part.seq, data: part.data, reset: true } : { id: part.id, seq: part.seq, data: part.data };
}

/** A terminal's size as the desktop sends it: an id and whole columns and rows. Anything else is null. */
function readTerminalSize(data: unknown): PhoneEvents["terminalSize"] | null {
	const size = data as { id?: unknown; cols?: unknown; rows?: unknown } | null;
	if (typeof size?.id !== "string" || !isCount(size.cols) || !isCount(size.rows) || size.cols === 0 || size.rows === 0) return null;
	return { id: size.id, cols: size.cols, rows: size.rows };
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
const EVENT_READERS: { [Name in PhoneEventName]: (data: unknown) => PhoneEvents[Name] | null } = {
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
	botsChanged: data => readRepositoryNamed(data),
	agentsChanged: data => readNothing(data),
	chopOptionsChanged: data => readNothing(data),
	sleepingChanged: data => {
		const worktrees = (data as { worktrees?: unknown } | null)?.worktrees;
		return Array.isArray(worktrees) && worktrees.every(each => typeof each === "string") ? { worktrees } : null;
	},
	pushChanged: data => {
		const enabled = (data as { enabled?: unknown } | null)?.enabled;
		return typeof enabled === "boolean" ? { enabled } : null;
	},
	permissionsChanged: data => permissionsOf(data),
	worktreeEdited: data => {
		const place = data as { repository?: unknown; worktree?: unknown } | null;
		return typeof place?.repository === "string" && place.repository !== "" && typeof place.worktree === "string" && place.worktree !== "" ? { repository: place.repository, worktree: place.worktree } : null;
	},
};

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

/** A terminal change as the desktop sends it: an id, and the session or null. Anything else is null. */
function readTerminalChange(data: unknown): PhoneEvents["terminalChanged"] | null {
	const change = data as Partial<PhoneEvents["terminalChanged"]> | null;
	if (typeof change?.id !== "string") return null;
	if (change.session !== null && typeof change.session !== "object") return null;
	return change as PhoneEvents["terminalChanged"];
}
