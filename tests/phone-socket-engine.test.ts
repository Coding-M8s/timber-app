import type { CommitFilesResult, CommitHistoryRequest, CommitHistoryResult } from "../src/shared/commit-history";
import { UPLOAD_PART_BYTES } from "../src/shared/phone/uploads";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { afterEach, describe, expect, test } from "bun:test";
import type { ServerWebSocket } from "bun";
import nacl from "tweetnacl";
import { type Connection, NOT_CONNECTED, type SocketEngine, createSocketEngine, writeUnknown } from "../src/phone/socket-engine";
import type { ChangedFileTextResult, FileChangesResult, FileDiffResult } from "../src/shared/file-changes";
import { PHONE_CLOSE, parseRequest } from "../src/shared/phone/protocol";
import {
	type Channel, type HelloInner, createChannel, makeRefusal, makeWelcome, openHello, readHelloFrame,
} from "../src/shared/phone/secure-channel";
import { ManualClock } from "./support/manual-clock";

/*
 * The page's Engine over the WebSocket, against a small server in this file that plays the desktop with the shared
 * secure-channel functions. Bun's WebSocket stands in for the phone browser's. The real bridge is tested against the
 * page's Engine in tests/phone-bridge.test.ts.
 *
 * Every engine here runs on a hand-moved clock (tests/support/manual-clock.ts), so no real limit can pass while a
 * test waits on a real socket and real crypto, however loaded the machine is. Time moves only when a test says so.
 * The stand-in desktop holds an answer until it is told to let it go, so a call is known to be waiting.
 */

type Outcome = "pair" | "refused" | "refused-revoked" | "stale" | "bare-4401" | "silent";

interface Fake {
	origin: string;
	/** What the desktop saw in the hello it opened. */
	hellos: HelloInner[];
	sockets: ServerWebSocket<State>[];
	/** How many frames the desktop has taken in, of any socket. */
	frames: number;
	/** While true, an answer to a request is kept until `release`. */
	holding: boolean;
	held: (() => void)[];
	/** Send the answers kept so far. */
	release(): void;
	stop(): void;
}

interface State {
	channel: Channel | null;
}

const servers: Fake[] = [];
afterEach(() => {
	for (const server of servers.splice(0)) server.stop();
});

const desktop = nacl.box.keyPair();
const phone = nacl.box.keyPair();
const repositories = [{ path: "/work/sample", name: "sample", worktrees: [] }];
const sessions = [{ id: "s1", name: "Terminal 1" }];
const listed: FileChangesResult = { outcome: "read", files: [], more: false, compared: "uncommitted", base: { usable: false, reason: "none" }, hasCommit: true, operation: null, detached: false };
const diffed: FileDiffResult = { outcome: "read", file: null, diff: { kind: "binary" } };
const historyRead: CommitHistoryResult = { outcome: "read", commits: [{ hash: "a".repeat(40), parents: [], author: "Ada", at: 1000, subject: "One", refs: [] }], more: true, tips: ["a".repeat(40)] };
const commitFilesRead: CommitFilesResult = { outcome: "read", message: "One", files: [], more: false };
const texted: ChangedFileTextResult = { outcome: "read", text: "one\ntwo\n" };
/** What the fake desktop answers each method with. */
const subscribed = { outcome: "subscribed", data: "hello", seq: 4, cols: 120, rows: 40 };
const answers: Record<string, unknown> = {
	listRepositories: repositories, listTerminals: sessions, readFileChanges: listed, readFileDiff: diffed, readChangedFile: texted,
	readCommitHistory: historyRead, readCommitFiles: commitFilesRead, readCommitFileDiff: diffed,
	readTerminal: { data: "hello", seq: 4, cols: 120, rows: 40 }, subscribeTerminal: subscribed, unsubscribeTerminal: null, widenTerminal: null, writeTerminal: null, answerShown: null, seeTerminal: null,
	readPullSetting: { ask: true, skip: [] },
	readShowIgnoredFiles: true,
	listChops: { outcome: "not-listed", message: "none" }, readChopOptions: null, runChop: { outcome: "no-chop", message: "none" },
	listWorktreeFolder: { outcome: "listed", folder: "", entries: [], more: 0 },
	listWorktreeFiles: { outcome: "listed", files: [], complete: true },
	readWorktreeFile: { outcome: "missing", path: "a.txt", message: "none" },
	readImageFile: { outcome: "missing", path: "a.png", message: "none" },
	searchWorktreeText: { outcome: "found", matches: [], cut: null },
	stageFiles: { outcome: "written", command: "git add -- a.txt" },
	unstageFiles: { outcome: "written", command: "git restore --staged -- a.txt" },
	commitStaged: { outcome: "committed", command: "git commit -F -", commit: "abc123", short: "abc" },
	runSyncAction: { outcome: "done", action: "pull", moved: true, fetchFailure: null },
	readPullRequests: { ok: true, worktrees: [] },
	readPullRequestComments: { ok: true, outcome: "none", branch: "feat/login" },
	readIssue: { ok: true, outcome: "none" },
	readIssueDetails: { ok: false, unsupported: true, message: "none" },
	fetchStatuses: [{ repository: "/work/sample", fetching: false, lastFetched: 5, failure: null }],
	listRepositoryGroups: { groups: [], membership: {} },
	fetchNow: { outcome: "not-listed", message: "none" },
	readIssueTrackers: { ok: true, defaultTracker: "github", available: ["github"], githubRepository: "o/r", githubProject: null },
	listIssues: { ok: true, outcome: "found", issues: [], truncated: false, sprint: null },
	searchIssues: { ok: true, outcome: "found", issues: [], truncated: false },
	listBranches: [{ selector: "origin/foo", kind: "remote" }],
	openWorktree: { outcome: "cancelled" },
	closeTerminal: null,
	readMoveSupport: { ok: true, support: "any-direction" },
	readIssueStatuses: { ok: true, outcome: "found", statuses: [] },
	updateIssue: { outcome: "failed", reason: "failed", message: "none", detail: null },
	reorderRepositories: { outcome: "saved" }, reorderWorktrees: { outcome: "saved" }, placeRepository: { outcome: "overridden" }, moveRepositoryGroup: { outcome: "inside-itself" },
	listHostFolders: { outcome: "listed", path: "/home/a", parent: null, folders: [{ name: "app", repository: true }], more: 0 },
	addRepositoryFolder: { outcome: "missing", message: "none" },
	removeRepository: { outcome: "removed" },
	readBotOverview: { state: "listed", bots: [] }, setBotEnabled: { ok: true },
	previewDone: { outcome: "failed", failure: { command: null, diagnostic: "none", output: null } },
	applyDone: { outcome: "removed", review: null },
	discardFiles: { outcome: "written", command: "git restore -- a.txt" },
	readPush: { key: "K1", enabled: true, subscribed: false, held: ["s9"] }, setPush: null,
	readPermissions: { conflicts: false, edit: true, repositories: false, removal: true },
	startFileSave: { id: "f1" }, fileSavePart: null, finishFileSave: { outcome: "saved", path: "a.ts" },
	startUpload: { id: "u1" }, uploadPart: null, dropUpload: null, sendUploads: { outcome: "pasted" },
	watchWorktree: null,
	setHeaderColor: { outcome: "saved", tags: { worktrees: {}, repositories: {}, groups: {} } },
};
const methodsAsked: string[] = [];
/** The params of each request the fake desktop was asked. */
const asked: unknown[] = [];

/** The fake desktop's answer to a hello: open it, record it, and answer as `outcome` says, signing with `signWith`. */
function answerHello(socket: ServerWebSocket<State>, text: string, outcome: Outcome, signWith: nacl.BoxKeyPair, hellos: HelloInner[]): void {
	if (outcome === "silent") return;
	const frame = readHelloFrame(text);
	const inner = frame === null ? null : openHello(frame, desktop.secretKey);
	if (frame === null || inner === null) {
		socket.close(PHONE_CLOSE.stale);
		return;
	}
	hellos.push(inner);
	if (outcome === "bare-4401") {
		socket.close(PHONE_CLOSE.refused);
		return;
	}
	if (outcome === "refused" || outcome === "refused-revoked") {
		socket.send(makeRefusal({ phoneKey: frame.phoneKey, desktopSecret: signWith.secretKey, echo: inner.session, revoked: outcome === "refused-revoked" }));
		socket.close(PHONE_CLOSE.refused);
		return;
	}
	const welcome = makeWelcome({ phoneKey: frame.phoneKey, desktopSecret: signWith.secretKey, echo: inner.session, build: "b1", stale: outcome === "stale" });
	socket.send(welcome.frame);
	if (outcome === "stale") {
		socket.close(PHONE_CLOSE.stale);
		return;
	}
	socket.data.channel = createChannel(welcome.session, inner.session, "desktop");
}

/** Whether a session payload is the phone's ready message. */
function isReady(payload: unknown): boolean {
	return typeof payload === "object" && payload !== null && "t" in payload && payload.t === "ready";
}

/** The fake desktop's answer to a frame of the session: ready, or a request its handlers answer, at once or when `fake` lets it go. */
function answerSession(socket: ServerWebSocket<State>, text: string, channel: Channel, fake: Fake): void {
	const payload = channel.open(text);
	if (payload === null) {
		socket.close(PHONE_CLOSE.badMessage);
		return;
	}
	if (isReady(payload)) {
		socket.send(channel.seal({ t: "ready" }));
		return;
	}
	const request = parseRequest(JSON.stringify(payload));
	if (request === null) {
		socket.close(PHONE_CLOSE.badMessage);
		return;
	}
	asked.push(request.params);
	methodsAsked.push(request.method);
	const sealed = channel.seal(answerTo(request));
	const send = () => void socket.send(sealed);
	if (fake.holding) fake.held.push(send);
	else send();
}

/** What the stand-in desktop answers a request: loadRepository echoes its path, the others their answer, else an error. */
function answerTo(request: { id: number; method: string; params: unknown }): unknown {
	if (request.method === "loadRepository") return { id: request.id, result: { asked: request.params } };
	return Object.hasOwn(answers, request.method) ? { id: request.id, result: answers[request.method] } : { id: request.id, error: "No such method." };
}

/** A desktop that opens the hello with its secret key and answers as `outcome` says, signing with `signWith`; with `holding`, it keeps each answer to a request until `release`. */
function fakeDesktop(outcome: Outcome, signWith: nacl.BoxKeyPair = desktop, holding = false): Fake {
	const hellos: HelloInner[] = [];
	const sockets: ServerWebSocket<State>[] = [];
	const fake: Fake = {
		origin: "", hellos, sockets, frames: 0, holding, held: [],
		release: () => { for (const send of fake.held.splice(0)) send(); },
		stop: () => undefined,
	};
	const bun = Bun.serve<State>({
		hostname: "127.0.0.1",
		port: 0,
		fetch: (request, server) => server.upgrade(request, { data: { channel: null } }) ? undefined : new Response("no", { status: 400 }),
		websocket: {
			open(socket) {
				sockets.push(socket);
			},
			message(socket, raw) {
				const text = String(raw);
				const state = socket.data;
				fake.frames += 1;
				if (state.channel === null) answerHello(socket, text, outcome, signWith, hellos);
				else answerSession(socket, text, state.channel, fake);
			},
		},
	});
	fake.origin = `http://127.0.0.1:${bun.port}`;
	fake.stop = () => bun.stop(true);
	servers.push(fake);
	return fake;
}

const clocks = new WeakMap<SocketEngine, ManualClock>();
/** An engine on a clock of its own that stands still until a test moves it. */
function engineFor(origin: string, extra: Partial<Parameters<typeof createSocketEngine>[0]> = {}): SocketEngine {
	const clock = new ManualClock();
	const engine = createSocketEngine({ origin, desktopKey: desktop.publicKey, phoneKeys: phone, deviceId: "dev1", token: "tok1", name: "iPhone", build: "b1", timeoutMs: 500, clock, ...extra });
	clocks.set(engine, extra.clock instanceof ManualClock ? extra.clock : clock);
	return engine;
}
const clockOf = (engine: SocketEngine): ManualClock => clocks.get(engine)!;

/** Wait until the condition holds. It has no limit of its own: a condition that never comes is ended by the test's own timeout. */
async function until(check: () => boolean): Promise<void> {
	while (!check()) await Bun.sleep(1);
}

/** Let what is ready to run, promise callbacks and socket events, run. */
const flush = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

/** A promise and, apart from it, whether it has settled yet. */
function watch<T>(promise: Promise<T>) {
	const seen = { state: "pending" as "pending" | "resolved" | "rejected" };
	void promise.then(() => { seen.state = "resolved"; }, () => { seen.state = "rejected"; });
	return { seen, promise };
}

/**
 * A call the desktop answers only at the last moment: it is given exactly `limitMs`, it is still waiting one
 * millisecond before that, and it gets its answer. The desktop must hold its answers.
 */
async function answeredAtLastMoment<T>(engine: SocketEngine, fake: Fake, limitMs: number, start: () => Promise<T>): Promise<T> {
	const clock = clockOf(engine);
	const call = watch(start());
	expect(clock.waits()).toEqual([limitMs]);
	await until(() => fake.held.length === 1);
	clock.advance(limitMs - 1);
	await flush();
	expect(call.seen.state).toBe("pending");
	fake.release();
	return call.promise;
}

/**
 * A call the desktop does not answer in time: it is given exactly `limitMs`, it is still waiting one millisecond
 * before that, and it fails at it with `message`. The desktop's late answer is then let go and finds nobody waiting.
 */
async function failsAtLimit(engine: SocketEngine, fake: Fake, limitMs: number, message: string, start: () => Promise<unknown>): Promise<void> {
	const clock = clockOf(engine);
	const call = watch(start());
	expect(clock.waits()).toEqual([limitMs]);
	await until(() => fake.held.length === 1);
	clock.advance(limitMs - 1);
	await flush();
	expect(call.seen.state).toBe("pending");
	clock.advance(1);
	await expect(call.promise).rejects.toThrow(message);
	fake.release();
}

describe("the page's Engine over the secure socket", () => {
	test("pairs, says who it is inside the hello, and answers what the desktop's handlers answer", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		const seen: Connection["state"][] = [];
		engine.onChange(connection => seen.push(connection.state));
		expect(await engine.connect()).toEqual({ state: "connected" });
		expect(await engine.listRepositories()).toEqual(repositories as never);
		expect(await engine.listTerminals()).toEqual(sessions as never);
		expect(seen).toEqual(["connecting", "connected"]);
		expect(fake.hellos).toHaveLength(1);
		expect(fake.hellos[0]).toMatchObject({ token: "tok1", name: "iPhone", build: "b1" });
		engine.close();
	});

	test("the two Changes reads go over the socket and return the handler's answers", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		asked.length = 0;
		const list = { repository: "/r", worktree: "/w", compare: "uncommitted" } as const;
		const file = { area: "unstaged", path: "a.txt", previousPath: null } as const;
		expect(await engine.readFileChanges(list)).toEqual(listed);
		expect(await engine.readFileDiff({ ...list, file })).toEqual(diffed);
		expect(await engine.readChangedFile({ ...list, file })).toEqual(texted);
		expect(asked).toEqual([list, { ...list, file }, { ...list, file }]);
		engine.close();
	});

	test("the commit history reads go over the socket with their requests and return the handler's answers (issue 818)", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		asked.length = 0;
		const place = { repository: "/r", worktree: "/w" };
		const commit = "b".repeat(40);
		const page: CommitHistoryRequest = { ...place, scope: "branch", ref: null, tips: [commit], skip: 50 };
		const file = { kind: "modified", path: "a.txt", previousPath: null } as const;
		expect(await engine.readCommitHistory(page)).toEqual(historyRead);
		expect(await engine.readCommitFiles({ ...place, commit })).toEqual(commitFilesRead);
		expect(await engine.readCommitFileDiff({ ...place, commit, file })).toEqual(diffed);
		expect(asked).toEqual([page, { ...place, commit }, { ...place, commit, file }]);
		engine.close();
	});

	test("what phones may do is read as the event is: an answer without every permission allows nothing (issues 817 and 823)", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		expect(await engine.readPermissions()).toEqual({ conflicts: false, edit: true, repositories: false, removal: true });
		const sent = answers.readPermissions;
		try {
			for (const answer of [{ conflicts: true, edit: true, repositories: true }, { conflicts: true, edit: "yes", repositories: false, removal: false }, null]) {
				answers.readPermissions = answer;
				expect(await engine.readPermissions()).toEqual({ conflicts: false, edit: false, repositories: false, removal: false });
			}
		} finally {
			answers.readPermissions = sent;
		}
		engine.close();
	});

	test("this phone's push state is read, and a subscription or null is sent as a write (issue 460)", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		asked.length = 0;
		methodsAsked.length = 0;
		const subscription = { endpoint: "https://push.example/a", p256dh: "p", auth: "a" };
		expect(await engine.readPush()).toEqual({ key: "K1", enabled: true, subscribed: false, held: ["s9"] });
		await engine.setPush(subscription);
		await engine.setPush(null);
		expect(methodsAsked).toEqual(["readPush", "setPush", "setPush"]);
		expect(asked).toEqual([undefined, subscription, null]);
		engine.close();
	});

	test("the Pull setting and the four writes go over the socket and return the handler's answers", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		asked.length = 0;
		const file = { area: "unstaged", path: "a.txt", previousPath: null } as const;
		const index = { repository: "/r", worktree: "/w", files: [file], shown: ["add", "--", "a.txt"] };
		const commit = { repository: "/r", worktree: "/w", message: "Fix", shown: ["commit", "-F", "-"] };
		const sync = { action: "pull", repository: "/r", worktree: "/w", target: { remote: "origin", upstreamRef: "refs/remotes/origin/main" } } as const;
		expect(await engine.readPullSetting()).toEqual({ ask: true, skip: [] });
		expect(await engine.stageFiles(index)).toEqual({ outcome: "written", command: "git add -- a.txt" });
		expect(await engine.unstageFiles(index)).toMatchObject({ outcome: "written" });
		expect(await engine.commitStaged(commit)).toMatchObject({ outcome: "committed", short: "abc" });
		expect(await engine.runSyncAction(sync)).toMatchObject({ outcome: "done", action: "pull" });
		expect(asked).toEqual([undefined, index, index, commit, sync]);
		engine.close();
	});

	test("the file browser's reads and the text search go over the socket and wait for readTimeoutMs, past timeoutMs, while the ignored setting waits for timeoutMs only", async () => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, { timeoutMs: 100, readTimeoutMs: 2000 });
		expect(await engine.connect()).toEqual({ state: "connected" });
		asked.length = 0;
		const place = { repository: "/r", worktree: "/w" };
		const late = <T>(start: () => Promise<T>) => answeredAtLastMoment(engine, fake, 2000, start);
		expect(await late(() => engine.listWorktreeFolder({ ...place, folder: "src", ignored: false }))).toMatchObject({ outcome: "listed" });
		expect(await late(() => engine.listWorktreeFiles({ ...place, ignored: true }))).toMatchObject({ outcome: "listed", complete: true });
		expect(await late(() => engine.readWorktreeFile({ ...place, path: "a.txt" }))).toMatchObject({ outcome: "missing" });
		expect(await late(() => engine.readImageFile({ ...place, path: "a.png" }))).toMatchObject({ outcome: "missing" });
		expect(await late(() => engine.searchWorktreeText({ ...place, query: "needle", wholeWord: true }))).toEqual({ outcome: "found", matches: [], cut: null });
		expect(asked).toEqual([{ ...place, folder: "src", ignored: false }, { ...place, ignored: true }, { ...place, path: "a.txt" }, { ...place, path: "a.png" }, { ...place, query: "needle", wholeWord: true }]);
		await failsAtLimit(engine, fake, 100, "Timber did not answer in time.", () => engine.readShowIgnoredFiles());
		engine.close();
	});

	test("the pull requests, the fetch statuses, the groups, and Fetch now go over the socket and return the handler's answers", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		asked.length = 0;
		expect(await engine.readPullRequests("/work/sample")).toEqual({ ok: true, worktrees: [] });
		expect(await engine.fetchStatuses()).toEqual([{ repository: "/work/sample", fetching: false, lastFetched: 5, failure: null }]);
		expect(await engine.listRepositoryGroups()).toEqual({ groups: [], membership: {} });
		expect(await engine.fetchNow("/work/sample")).toEqual({ outcome: "not-listed", message: "none" });
		expect(asked).toEqual(["/work/sample", undefined, undefined, "/work/sample"]);
		engine.close();
	});

	test("a header color goes over the socket as one record of the target and the color (issue 912)", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		asked.length = 0;
		expect(await engine.setHeaderColor({ kind: "group", id: "g-1" }, null)).toMatchObject({ outcome: "saved" });
		expect(await engine.setHeaderColor({ kind: "repository", path: "/work/sample" }, "#0a1b2c")).toMatchObject({ outcome: "saved" });
		expect(asked).toEqual([{ target: { kind: "group", id: "g-1" }, color: null }, { target: { kind: "repository", path: "/work/sample" }, color: "#0a1b2c" }]);
		for (const record of asked) expect(PHONE_METHODS.setHeaderColor.params(record).ok).toBe(true);
		engine.close();

		// A tag or a color is a quick save: it waits 15 seconds, not writeTimeoutMs, then says it may still have run.
		const slowDesktop = fakeDesktop("pair", desktop, true);
		const slow = engineFor(slowDesktop.origin, { timeoutMs: 100, writeTimeoutMs: 50_000 });
		await slow.connect();
		await failsAtLimit(slow, slowDesktop, 15_000, writeUnknown("Timber did not answer in time."), () => slow.setHeaderColor({ kind: "group", id: "g-1" }, 1));
		await failsAtLimit(slow, slowDesktop, 15_000, writeUnknown("Timber did not answer in time."), () => slow.setWorktreeTag({ repository: "/r", worktree: "/w", tag: "work" }));
		slow.close();
	});

	test("the moves go over the socket in the shapes the bridge takes, and one with no answer says it may have run (issue 913)", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		asked.length = 0;
		expect(await engine.reorderRepositories(["/b", "/a"])).toEqual({ outcome: "saved" });
		expect(await engine.reorderWorktrees("/a", ["/a/2", "/a/1"])).toEqual({ outcome: "saved" });
		expect(await engine.placeRepository("/a", "g1", ["/b", "/a"])).toEqual({ outcome: "overridden" });
		expect(await engine.moveRepositoryGroup("g1", null, "g2")).toEqual({ outcome: "inside-itself" });
		expect(asked).toEqual([{ order: ["/b", "/a"] }, { repository: "/a", order: ["/a/2", "/a/1"] }, { path: "/a", group: "g1", order: ["/b", "/a"] }, { id: "g1", parent: null, before: "g2" }]);
		for (const [at, method] of (["reorderRepositories", "reorderWorktrees", "placeRepository", "moveRepositoryGroup"] as const).entries()) expect(PHONE_METHODS[method].params(asked[at])).toEqual({ ok: true, value: asked[at] } as never);
		engine.close();
		await expect(engine.reorderRepositories(["/b", "/a"])).rejects.toThrow("Not connected to Timber.");
	});

	test("the folder list is a read, and the add and remove are writes that say they may still have run (issue 914)", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		asked.length = 0;
		expect(await engine.listHostFolders({ path: null })).toMatchObject({ outcome: "listed", folders: [{ name: "app", repository: true }] });
		expect(await engine.addRepositoryFolder({ folder: "/home/a/app" })).toEqual({ outcome: "missing", message: "none" });
		expect(await engine.removeRepository("/home/a/app")).toEqual({ outcome: "removed" });
		expect(asked).toEqual([{ path: null }, { folder: "/home/a/app" }, "/home/a/app"]);
		engine.close();

		const slowDesktop = fakeDesktop("pair", desktop, true);
		const slow = engineFor(slowDesktop.origin, { timeoutMs: 50_000, readTimeoutMs: 50_000, writeTimeoutMs: 100 });
		await slow.connect();
		await failsAtLimit(slow, slowDesktop, 100, writeUnknown("Timber did not answer in time."), () => slow.addRepositoryFolder({ folder: "/home/a/app" }));
		await failsAtLimit(slow, slowDesktop, 100, writeUnknown("Timber did not answer in time."), () => slow.removeRepository("/home/a/app"));
		slow.close();
	});

	test("the pull request comments go over the socket with the repository and worktree asked", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		asked.length = 0;
		const request = { repository: "/work/sample", worktree: "/work/sample-feat" };
		expect(await engine.readPullRequestComments(request)).toEqual({ ok: true, outcome: "none", branch: "feat/login" });
		expect(asked).toEqual([request]);
		engine.close();
	});

	test("the linked issue and its details go over the socket with what was asked", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		asked.length = 0;
		const worktree = { repository: "/work/sample", worktree: "/work/sample-feat" };
		const issue = { repository: "/work/sample", tracker: "linear" as const, key: "ENG-7" };
		expect(await engine.readIssue(worktree)).toEqual({ ok: true, outcome: "none" });
		expect(await engine.readIssueDetails(issue)).toMatchObject({ ok: false, unsupported: true });
		expect(asked).toEqual([worktree, issue]);
		engine.close();
	});

	test("the issue reads wait for readTimeoutMs, past timeoutMs", async () => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, { timeoutMs: 100, readTimeoutMs: 2000, writeTimeoutMs: 2000 });
		expect(await engine.connect()).toEqual({ state: "connected" });
		expect(await answeredAtLastMoment(engine, fake, 2000, () => engine.readIssue({ repository: "/work/sample", worktree: "/work/sample-feat" }))).toMatchObject({ ok: true });
		expect(await answeredAtLastMoment(engine, fake, 2000, () => engine.readIssueDetails({ repository: "/work/sample", tracker: "github", key: "41" }))).toMatchObject({ ok: false });
		engine.close();
	});

	test("the pull request comments wait for readTimeoutMs, past timeoutMs", async () => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, { timeoutMs: 100, readTimeoutMs: 2000, writeTimeoutMs: 2000 });
		expect(await engine.connect()).toEqual({ state: "connected" });
		expect(await answeredAtLastMoment(engine, fake, 2000, () => engine.readPullRequestComments({ repository: "/work/sample", worktree: "/work/sample-feat" }))).toMatchObject({ ok: true });
		engine.close();
	});

	test("the pull requests wait for readTimeoutMs, Fetch now is a write that says it may still have run, and the statuses wait for timeoutMs only", async () => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, { timeoutMs: 100, readTimeoutMs: 2000, writeTimeoutMs: 2000 });
		expect(await engine.connect()).toEqual({ state: "connected" });
		expect(await answeredAtLastMoment(engine, fake, 2000, () => engine.readPullRequests("/work/sample"))).toEqual({ ok: true, worktrees: [] });
		expect(await answeredAtLastMoment(engine, fake, 2000, () => engine.fetchNow("/work/sample"))).toMatchObject({ outcome: "not-listed" });
		await failsAtLimit(engine, fake, 100, "Timber did not answer in time.", () => engine.fetchStatuses());
		engine.close();
		const slowDesktop = fakeDesktop("pair", desktop, true);
		const slow = engineFor(slowDesktop.origin, { writeTimeoutMs: 100 });
		await slow.connect();
		await failsAtLimit(slow, slowDesktop, 100, writeUnknown("Timber did not answer in time."), () => slow.fetchNow("/work/sample"));
		slow.close();
	});

	test("the writes wait for writeTimeoutMs, past timeoutMs and readTimeoutMs, and the Pull setting waits for timeoutMs only", async () => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, { timeoutMs: 100, readTimeoutMs: 150, writeTimeoutMs: 2000 });
		expect(await engine.connect()).toEqual({ state: "connected" });
		const commit = { repository: "/r", worktree: "/w", message: "Fix", shown: ["commit", "-F", "-"] };
		expect(await answeredAtLastMoment(engine, fake, 2000, () => engine.commitStaged(commit))).toMatchObject({ outcome: "committed" });
		await failsAtLimit(engine, fake, 100, "Timber did not answer in time.", () => engine.readPullSetting());
		engine.close();
	});

	test("a write sent and not answered, by time or a lost connection, says it may still have run; one never sent says not connected", async () => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, { writeTimeoutMs: 100 });
		expect(await engine.connect()).toEqual({ state: "connected" });
		const commit = { repository: "/r", worktree: "/w", message: "Fix", shown: ["commit", "-F", "-"] };
		await failsAtLimit(engine, fake, 100, writeUnknown("Timber did not answer in time."), () => engine.commitStaged(commit));
		const lost = engine.commitStaged(commit);
		engine.close();
		await expect(lost).rejects.toThrow(writeUnknown(NOT_CONNECTED));
		await expect(engine.commitStaged(commit)).rejects.toThrow(new Error(NOT_CONNECTED));
	});

	test("closeTerminal sends the id, and waits 15 seconds, not writeTimeoutMs, then says it may still have run (issue 813)", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		expect(await engine.connect()).toEqual({ state: "connected" });
		asked.length = 0;
		await engine.closeTerminal("s1");
		expect(asked).toEqual(["s1"]);
		engine.close();
		const slowDesktop = fakeDesktop("pair", desktop, true);
		const slow = engineFor(slowDesktop.origin, { timeoutMs: 100, writeTimeoutMs: 2000 });
		await slow.connect();
		await failsAtLimit(slow, slowDesktop, 15_000, writeUnknown("Timber did not answer in time."), () => slow.closeTerminal("s1"));
		slow.close();
	});

	test("Done and Discard go over the socket as writes, a preview waiting 60 seconds, the others waiting writeTimeoutMs, and an apply with no answer says it may have run (issue 458)", async () => {
		const request = { repository: "/r", path: "/w", options: { keepBranch: false, keepIgnored: true, base: null, review: "keep" } } as const;
		const apply = { repository: "/r", path: "/w", preview: "p1" };
		const discard = { repository: "/r", worktree: "/w", files: [{ area: "unstaged" as const, path: "a.txt", previousPath: null }], shown: ["restore", "--", "a.txt"] };
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, { timeoutMs: 100, writeTimeoutMs: 2000 });
		expect(await engine.connect()).toEqual({ state: "connected" });
		asked.length = 0;
		const preview = engine.previewDone(request);
		expect(clockOf(engine).waits()).toEqual([60_000]);
		await until(() => fake.held.length === 1);
		fake.release();
		expect(await preview).toMatchObject({ outcome: "failed" });
		expect(await answeredAtLastMoment(engine, fake, 2000, () => engine.applyDone(apply))).toEqual({ outcome: "removed", review: null });
		expect(await answeredAtLastMoment(engine, fake, 2000, () => engine.discardFiles(discard))).toMatchObject({ outcome: "written" });
		expect(asked).toEqual([request, apply, discard]);
		await failsAtLimit(engine, fake, 2000, writeUnknown("Timber did not answer in time."), () => engine.applyDone(apply));
		await failsAtLimit(engine, fake, 2000, writeUnknown("Timber did not answer in time."), () => engine.discardFiles(discard));
		engine.close();
	});

	test("the issue reads and the branch list, and opening a branch as a write that says it may still have run, each send what it carries (issue 821)", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		expect(await engine.connect()).toEqual({ state: "connected" });
		asked.length = 0;
		expect(await engine.readIssueTrackers("/r")).toMatchObject({ ok: true });
		expect(await engine.listIssues({ repository: "/r", tracker: "github", list: "open" })).toMatchObject({ ok: true });
		expect(await engine.searchIssues({ repository: "/r", tracker: "github", text: "x" })).toMatchObject({ ok: true });
		expect(await engine.listBranches("/r")).toEqual([{ selector: "origin/foo", kind: "remote" }]);
		expect(await engine.openWorktree({ repository: "/r", selector: "origin/foo" })).toEqual({ outcome: "cancelled" });
		expect(asked).toEqual(["/r", { repository: "/r", tracker: "github", list: "open" }, { repository: "/r", tracker: "github", text: "x" }, "/r", { repository: "/r", selector: "origin/foo" }]);
		engine.close();
		// Timber asks the tracker, so these reads wait past the other reads' limit, as the Changes reads do.
		const patientDesktop = fakeDesktop("pair", desktop, true);
		const patient = engineFor(patientDesktop.origin, { timeoutMs: 300, readTimeoutMs: 3000 });
		expect(await patient.connect()).toEqual({ state: "connected" });
		const late = <T>(start: () => Promise<T>) => answeredAtLastMoment(patient, patientDesktop, 3000, start);
		expect(await late(() => patient.listIssues({ repository: "/r", tracker: "github", list: "open" }))).toMatchObject({ ok: true });
		expect(await late(() => patient.searchIssues({ repository: "/r", tracker: "github", text: "x" }))).toMatchObject({ ok: true });
		expect(await late(() => patient.readIssueTrackers("/r"))).toMatchObject({ ok: true });
		expect(await late(() => patient.listBranches("/r"))).toHaveLength(1);
		await failsAtLimit(patient, patientDesktop, 300, "Timber did not answer in time.", () => patient.listTerminals());
		patient.close();
		const slowDesktop = fakeDesktop("pair", desktop, true);
		const slow = engineFor(slowDesktop.origin, { writeTimeoutMs: 100 });
		await slow.connect();
		await failsAtLimit(slow, slowDesktop, 100, writeUnknown("Timber did not answer in time."), () => slow.openWorktree({ repository: "/r", selector: "foo" }));
		slow.close();
	});

	test("the chops reads, and running one as a write that says it may still have run, each send what it carries (issue 916)", async () => {
		const engine = engineFor(fakeDesktop("pair").origin);
		expect(await engine.connect()).toEqual({ state: "connected" });
		asked.length = 0;
		const request = { repository: "/r", worktree: "/w", chop: "Test", cols: 80, rows: 24, shown: { kind: "command", text: "bun test", agent: null } } as const;
		await engine.listChops({ repository: "/r" });
		expect(await engine.readChopOptions("/r")).toBeNull();
		expect(await engine.runChop(request)).toMatchObject({ outcome: "no-chop" });
		expect(asked).toEqual([{ repository: "/r" }, "/r", request]);
		engine.close();
		const slowDesktop = fakeDesktop("pair", desktop, true);
		const slow = engineFor(slowDesktop.origin, { writeTimeoutMs: 100 });
		await slow.connect();
		await failsAtLimit(slow, slowDesktop, 100, writeUnknown("Timber did not answer in time."), () => slow.runChop(request));
		slow.close();
	});

	test("where an issue can move, and moving it as a write that says it may still have run, each send one request (issue 919)", async () => {
		const engine = engineFor(fakeDesktop("pair").origin);
		await engine.connect();
		asked.length = 0;
		const issue = { repository: "/r", tracker: "jira" as const, key: "ENG-1" };
		const update = { tracker: "jira" as const, status: "Done", anyDirection: true };
		expect(await engine.readMoveSupport("/r", "jira")).toEqual({ ok: true, support: "any-direction" });
		expect(await engine.readIssueStatuses(issue)).toMatchObject({ ok: true });
		expect(await engine.updateIssue("/r", "ENG-1", update)).toMatchObject({ outcome: "failed" });
		expect(asked).toEqual([{ repository: "/r", tracker: "jira" }, issue, { repository: "/r", key: "ENG-1", update }]);
		// The records the page packs from the arguments (the entries' `args`) are the ones the bridge takes.
		expect(PHONE_METHODS.readMoveSupport.params(asked[0]).ok).toBe(true);
		expect(PHONE_METHODS.updateIssue.params(asked[2]).ok).toBe(true);
		engine.close();
		const slowDesktop = fakeDesktop("pair", desktop, true);
		const slow = engineFor(slowDesktop.origin, { writeTimeoutMs: 100 });
		await slow.connect();
		await failsAtLimit(slow, slowDesktop, 100, writeUnknown("Timber did not answer in time."), () => slow.updateIssue("/r", "ENG-1", update));
		slow.close();
	});

	test("the Changes reads wait for readTimeoutMs, past timeoutMs, and the other reads do not", async () => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, { timeoutMs: 100, readTimeoutMs: 2000 });
		expect(await engine.connect()).toEqual({ state: "connected" });
		const list = { repository: "/r", worktree: "/w", compare: "uncommitted" } as const;
		const late = <T>(start: () => Promise<T>) => answeredAtLastMoment(engine, fake, 2000, start);
		expect(await late(() => engine.readFileChanges(list))).toEqual(listed);
		expect(await late(() => engine.readFileDiff({ ...list, file: { area: "unstaged", path: "a.txt", previousPath: null } }))).toEqual(diffed);
		expect(await late(() => engine.readChangedFile({ ...list, file: { area: "unstaged", path: "a.txt", previousPath: null } }))).toEqual(texted);
		const place = { repository: "/r", worktree: "/w" };
		const commit = "b".repeat(40);
		expect(await late(() => engine.readCommitHistory({ ...place, scope: "branch", ref: null, tips: null, skip: 0 }))).toEqual(historyRead);
		expect(await late(() => engine.readCommitFiles({ ...place, commit }))).toEqual(commitFilesRead);
		expect(await late(() => engine.readCommitFileDiff({ ...place, commit, file: { kind: "modified", path: "a.txt", previousPath: null } }))).toEqual(diffed);
		await failsAtLimit(engine, fake, 100, "Timber did not answer in time.", () => engine.listTerminals());
		engine.close();
	});

	test("a page of another build hears the desktop's build", async () => {
		const fake = fakeDesktop("stale");
		expect(await engineFor(fake.origin).connect()).toEqual({ state: "stale", build: "b1" });
	});

	test("an authenticated refusal of a used or old code is refused, not revoked", async () => {
		const fake = fakeDesktop("refused");
		const engine = engineFor(fake.origin);
		expect(await engine.connect()).toEqual({ state: "refused", revoked: false });
		expect(engine.connection()).toEqual({ state: "refused", revoked: false });
	});

	test("an authenticated refusal of a removed phone says revoked", async () => {
		const fake = fakeDesktop("refused-revoked");
		expect(await engineFor(fake.origin).connect()).toEqual({ state: "refused", revoked: true });
	});

	test("a bare 4401 close never counts as refused", async () => {
		const fake = fakeDesktop("bare-4401");
		const engine = engineFor(fake.origin);
		expect(await engine.connect()).toEqual({ state: "unreachable", cause: "closed", code: PHONE_CLOSE.refused });
	});

	test("an answer signed by another key than the pinned one is not connected", async () => {
		const fake = fakeDesktop("pair", nacl.box.keyPair());
		const engine = engineFor(fake.origin);
		expect(await engine.connect()).toEqual({ state: "unreachable", cause: "unreadable" });
		await expect(engine.listRepositories()).rejects.toThrow("Not connected to Timber.");
	});

	test("a refusal signed by another key is not a refusal", async () => {
		const fake = fakeDesktop("refused", nacl.box.keyPair());
		expect(await engineFor(fake.origin).connect()).toEqual({ state: "unreachable", cause: "unreadable" });
	});

	test("an old page's close with no answer is stale", async () => {
		const old = Bun.serve({
			hostname: "127.0.0.1",
			port: 0,
			fetch: (request, server) => server.upgrade(request) ? undefined : new Response("no", { status: 400 }),
			websocket: { message(socket) { socket.close(PHONE_CLOSE.stale); } },
		});
		try {
			expect(await engineFor(`http://127.0.0.1:${old.port}`).connect()).toEqual({ state: "stale", build: "" });
		} finally {
			old.stop(true);
		}
	});

	test("an encrypted revoked frame mid-session is revoked, and fails what was asked", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		const seen: Connection["state"][] = [];
		engine.onChange(connection => seen.push(connection.state));
		const socket = fake.sockets[0]!;
		socket.send(socket.data.channel!.seal({ t: "revoked" }));
		socket.close(PHONE_CLOSE.revoked);
		await until(() => engine.connection().state === "revoked");
		// The close that follows the frame must change nothing; this wait can only make that check weaker, never fail correct code.
		await Bun.sleep(30);
		expect(engine.connection()).toEqual({ state: "revoked" });
		expect(seen).toEqual(["revoked"]);
		await expect(engine.listRepositories()).rejects.toThrow("Not connected to Timber.");
	});

	test("a close with no revoked frame is lost, not revoked", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		fake.sockets[0]!.close(PHONE_CLOSE.revoked);
		await until(() => engine.connection().state !== "connected");
		expect(engine.connection()).toEqual({ state: "lost", replaced: false, cause: "closed", code: PHONE_CLOSE.revoked });
	});

	test("a phone let go for another one knows why", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		fake.sockets[0]!.close(PHONE_CLOSE.replaced);
		await until(() => engine.connection().state !== "connected");
		expect(engine.connection()).toEqual({ state: "lost", replaced: true, cause: "closed", code: PHONE_CLOSE.replaced });
	});

	test("a frame that does not open closes the socket and loses the connection", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		fake.sockets[0]!.send(JSON.stringify({ n: 1, b: "AAAA" }));
		await until(() => engine.connection().state !== "connected");
		expect(engine.connection()).toEqual({ state: "lost", replaced: false, cause: "unreadable" });
		await expect(engine.listTerminals()).rejects.toThrow("Not connected to Timber.");
	});

	test("a lost desktop fails what was asked, and the engine connects again", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		const asked = engine.listTerminals();
		fake.sockets[0]!.terminate();
		await expect(asked).rejects.toThrow();
		await until(() => engine.connection().state !== "connected");
		expect(engine.connection()).toEqual({ state: "lost", replaced: false, cause: "closed", code: 1006 });
		expect(await engine.connect()).toEqual({ state: "connected" });
		expect(await engine.listTerminals()).toEqual(sessions as never);
		engine.close();
	});

	test("a desktop that is not there is unreachable", async () => {
		const fake = fakeDesktop("pair");
		fake.stop();
		const engine = engineFor(fake.origin);
		const heard: Connection["state"][] = [];
		engine.onChange(change => void heard.push(change.state));
		expect(await engine.connect()).toEqual({ state: "unreachable", cause: "unopened" });
		// The engine itself says so, which the page's own tries again read (issue 867): it never stays "connecting".
		expect(engine.connection()).toEqual({ state: "unreachable", cause: "unopened" });
		expect(heard).toEqual(["connecting", "unreachable"]);
	});

	test("a desktop that never answers hello is unreachable and the socket is closed", async () => {
		const fake = fakeDesktop("silent");
		const engine = engineFor(fake.origin, { timeoutMs: 100 });
		const connecting = watch(engine.connect());
		// The hello reached the desktop, so the engine is waiting for its answer, with the limit it was given.
		await until(() => fake.frames === 1);
		expect(clockOf(engine).waits()).toEqual([100]);
		clockOf(engine).advance(99);
		await flush();
		expect(connecting.seen.state).toBe("pending");
		expect(engine.connection()).toEqual({ state: "connecting" });
		clockOf(engine).advance(1);
		expect(await connecting.promise).toEqual({ state: "unreachable", cause: "unanswered" });
		await until(() => fake.sockets[0]!.readyState === 3);
		expect(fake.sockets[0]!.readyState).toBe(3);
	});

	test("a close with 4429 is busy", async () => {
		const busy = Bun.serve({
			hostname: "127.0.0.1",
			port: 0,
			fetch: (request, server) => server.upgrade(request) ? undefined : new Response("no", { status: 400 }),
			websocket: { message(socket) { socket.close(PHONE_CLOSE.busy); } },
		});
		try {
			expect(await engineFor(`http://127.0.0.1:${busy.port}`).connect()).toEqual({ state: "busy" });
		} finally {
			busy.stop(true);
		}
	});
});

describe("live events (issue 452)", () => {
	/** A connected engine and the desktop's sealed channel to it. */
	async function connected() {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		const socket = fake.sockets[0]!;
		const tell = (payload: unknown) => socket.send(socket.data.channel!.seal(payload));
		return { engine, tell };
	}

	test("are heard through the Engine's own listeners, and a listener stopped hears nothing more", async () => {
		const { engine, tell } = await connected();
		const changes: unknown[] = [];
		const paths: string[] = [];
		const stop = engine.onTerminalChanged(change => changes.push(change));
		engine.onRepositoryChanged(path => paths.push(path));
		tell({ event: "terminalChanged", data: { id: "s1", session: null } });
		tell({ event: "repositoryChanged", data: { path: "/work/sample" } });
		await until(() => paths.length === 1);
		expect(changes).toEqual([{ id: "s1", session: null }]);
		expect(paths).toEqual(["/work/sample"]);
		stop();
		tell({ event: "terminalChanged", data: { id: "s2", session: null } });
		tell({ event: "repositoryChanged", data: { path: "/work/other" } });
		await until(() => paths.length === 2);
		expect(changes).toHaveLength(1);
		engine.close();
	});

	test("a fetch status is heard through onFetchChanged, and one that is not a status is dropped", async () => {
		const { engine, tell } = await connected();
		const heard: unknown[] = [];
		const stop = engine.onFetchChanged(status => heard.push(status));
		const failure = { kind: "offline", message: "no route", at: 9 };
		tell({ event: "fetchChanged", data: { repository: "/work/sample", fetching: false, lastFetched: null, failure: null } });
		tell({ event: "fetchChanged", data: { repository: "/work/sample", fetching: false, lastFetched: 4, failure } });
		tell({ event: "fetchChanged", data: { repository: 7, fetching: false, lastFetched: null, failure: null } });
		tell({ event: "fetchChanged", data: { repository: "/x", fetching: "yes", lastFetched: null, failure: null } });
		tell({ event: "fetchChanged", data: { repository: "/x", fetching: false, lastFetched: "now", failure: null } });
		tell({ event: "fetchChanged", data: { repository: "/x", fetching: false, lastFetched: null, failure: { kind: "boom", message: "m", at: 1 } } });
		tell({ event: "fetchChanged", data: { repository: "/x", fetching: false, lastFetched: null } });
		expect(await engine.listTerminals()).toEqual(sessions as never);
		expect(heard).toEqual([
			{ repository: "/work/sample", fetching: false, lastFetched: null, failure: null },
			{ repository: "/work/sample", fetching: false, lastFetched: 4, failure },
		]);
		stop();
		tell({ event: "fetchChanged", data: { repository: "/y", fetching: true, lastFetched: null, failure: null } });
		expect(await engine.listTerminals()).toEqual(sessions as never);
		expect(heard).toHaveLength(2);
		engine.close();
	});

	test("a cleared notice is heard through onNoticeCleared with its session, and one with no session is dropped (issue 827)", async () => {
		const { engine, tell } = await connected();
		const heard: string[] = [];
		const stop = engine.onNoticeCleared(session => heard.push(session));
		tell({ event: "noticeCleared", data: { session: "s1" } });
		tell({ event: "noticeCleared", data: { session: 7 } });
		tell({ event: "noticeCleared", data: { session: "" } });
		tell({ event: "noticeCleared", data: null });
		expect(await engine.listTerminals()).toEqual(sessions as never);
		expect(heard).toEqual(["s1"]);
		stop();
		tell({ event: "noticeCleared", data: { session: "s2" } });
		expect(await engine.listTerminals()).toEqual(sessions as never);
		expect(heard).toEqual(["s1"]);
		engine.close();
	});

	test("malformed or unknown events are dropped, and answers still arrive", async () => {
		const { engine, tell } = await connected();
		const heard: unknown[] = [];
		engine.onTerminalChanged(change => heard.push(change));
		engine.onRepositoryChanged(path => heard.push(path));
		tell({ event: "terminalChanged", data: { id: 1, session: null } });
		tell({ event: "terminalChanged", data: { id: "s1", session: "running" } });
		tell({ event: "repositoryChanged", data: { path: 7 } });
		tell({ event: "somethingElse", data: {} });
		expect(await engine.listTerminals()).toEqual(sessions as never);
		expect(heard).toEqual([]);
		engine.close();
	});

	test("loadRepository sends its path", async () => {
		const { engine } = await connected();
		expect(await engine.loadRepository("/work/sample")).toEqual({ asked: "/work/sample" } as never);
		engine.close();
	});
});

describe("terminals (issue 450)", () => {
	async function connected() {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		const socket = fake.sockets[0]!;
		const tell = (payload: unknown) => socket.send(socket.data.channel!.seal(payload));
		return { engine, tell, fake };
	}

	test("reading, subscribing, unsubscribing, and typing go over the socket with what they carry", async () => {
		const { engine } = await connected();
		asked.length = 0;
		methodsAsked.length = 0;
		expect(await engine.readTerminal("s1")).toEqual({ data: "hello", seq: 4, cols: 120, rows: 40 });
		expect(await engine.subscribeTerminal("s1")).toEqual(subscribed as never);
		engine.writeTerminal("s1", "ls\r");
		engine.unsubscribeTerminal("s1");
		await until(() => methodsAsked.length === 4);
		expect(methodsAsked).toEqual(["readTerminal", "subscribeTerminal", "writeTerminal", "unsubscribeTerminal"]);
		expect(asked).toEqual(["s1", "s1", { id: "s1", data: "ls\r" }, "s1"]);
		engine.close();
	});

	test("lending columns goes over the socket with the id and the width, null gives them back, and a refusal is not an error here", async () => {
		const { engine } = await connected();
		asked.length = 0;
		methodsAsked.length = 0;
		engine.widenTerminal("s1", 140);
		engine.widenTerminal("s1", null);
		await until(() => methodsAsked.length === 2);
		expect(methodsAsked).toEqual(["widenTerminal", "widenTerminal"]);
		expect(asked).toEqual([{ id: "s1", cols: 140 }, { id: "s1", cols: null }]);
		engine.close();
	});

	test("seeing a session asks seeTerminal with the id, and never rejects when the desktop cannot be reached (issue 827)", async () => {
		const { engine } = await connected();
		asked.length = 0;
		methodsAsked.length = 0;
		engine.seeTerminal("s1");
		await until(() => methodsAsked.length === 1);
		expect(methodsAsked).toEqual(["seeTerminal"]);
		expect(asked).toEqual(["s1"]);
		engine.close();
		expect(() => engine.seeTerminal("s1")).not.toThrow();
		// A failure it did not swallow would be an unhandled rejection by now.
		await flush();
	});

	test("a file's calls go over the socket with what they carry, and the answers come back as the contract says", async () => {
		const { engine } = await connected();
		asked.length = 0;
		methodsAsked.length = 0;
		expect(await engine.startUpload({ name: "a.png", size: 5 })).toEqual({ id: "u1" });
		expect(await engine.uploadPart({ id: "u1", offset: 0, data: "AAAAAAA=" })).toBeUndefined();
		expect(await engine.dropUpload("u1")).toBeUndefined();
		expect(await engine.sendUploads({ session: "s1", text: "look", ids: ["u1"] })).toEqual({ outcome: "pasted" });
		expect(methodsAsked).toEqual(["startUpload", "uploadPart", "dropUpload", "sendUploads"]);
		expect(asked).toEqual([{ name: "a.png", size: 5 }, { id: "u1", offset: 0, data: "AAAAAAA=" }, "u1", { session: "s1", text: "look", ids: ["u1"] }]);
		engine.close();
	});

	test("a part is a plain call: not connected says so at once, and a lost one says it was never answered, not that it may have run", async () => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, { timeoutMs: 100, writeTimeoutMs: 2000 });
		await expect(engine.uploadPart({ id: "u1", offset: 0, data: "AA==" })).rejects.toThrow(new Error(NOT_CONNECTED));
		await engine.connect();
		await failsAtLimit(engine, fake, 100, "Timber did not answer in time.", () => engine.uploadPart({ id: "u1", offset: 0, data: "AA==" }));
		const lost = engine.startUpload({ name: "a", size: 1 });
		engine.close();
		await expect(lost).rejects.toThrow(new Error(NOT_CONNECTED));
	});

	test("sending files is a write with a short wait: with no answer it says it may have gone, and it is never sent again by itself", async () => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, { timeoutMs: 100, writeTimeoutMs: 5000 });
		await engine.connect();
		methodsAsked.length = 0;
		// A write with a short wait: 30 seconds, whatever writeTimeoutMs is.
		await failsAtLimit(engine, fake, 30_000, writeUnknown("Timber did not answer in time."), () => engine.sendUploads({ session: "s1", text: "", ids: ["u1"] }));
		// Time passes on, and nothing sends it again.
		clockOf(engine).advance(4000);
		await flush();
		expect(methodsAsked).toEqual(["sendUploads"]);
		const lost = engine.sendUploads({ session: "s1", text: "", ids: ["u1"] });
		engine.close();
		await expect(lost).rejects.toThrow(writeUnknown(NOT_CONNECTED));
		await expect(engine.sendUploads({ session: "s1", text: "", ids: ["u1"] })).rejects.toThrow(new Error(NOT_CONNECTED));
	});

	test("a saved file goes over in parts of at most UPLOAD_PART_BYTES, with the size in bytes and the base, and an empty one in none (issue 823)", async () => {
		const { engine } = await connected();
		asked.length = 0;
		methodsAsked.length = 0;
		const place = { repository: "/r", worktree: "/w", path: "a.ts", base: "digest" };
		const text = "é".repeat(UPLOAD_PART_BYTES);
		expect(await engine.saveWorktreeFile({ ...place, text })).toEqual({ outcome: "saved", path: "a.ts" });
		expect(methodsAsked).toEqual(["startFileSave", "fileSavePart", "fileSavePart", "finishFileSave"]);
		expect(asked[0]).toEqual({ ...place, size: UPLOAD_PART_BYTES * 2 });
		const parts = asked.slice(1, 3) as { id: string; offset: number; data: string }[];
		expect(parts.map(({ id, offset }) => [id, offset])).toEqual([["f1", 0], ["f1", UPLOAD_PART_BYTES]]);
		expect(Buffer.concat(parts.map(({ data }) => Buffer.from(data, "base64"))).toString()).toBe(text);
		methodsAsked.length = 0;
		await engine.saveWorktreeFile({ ...place, text: "" });
		expect(methodsAsked).toEqual(["startFileSave", "finishFileSave"]);
		engine.close();
	});

	test("typing while not connected goes nowhere and is never sent later", async () => {
		const { engine, fake } = await connected();
		engine.close();
		methodsAsked.length = 0;
		engine.writeTerminal("s1", "y\r");
		await engine.connect();
		expect(await engine.listTerminals()).toEqual(sessions as never);
		expect(methodsAsked).toEqual(["listTerminals"]);
		expect(fake.sockets.length).toBe(2);
		engine.close();
	});

	test("output parts and size changes are heard, and malformed ones dropped", async () => {
		const { engine, tell } = await connected();
		const parts: unknown[] = [];
		const sizes: unknown[] = [];
		engine.onTerminalOutput(part => parts.push(part));
		engine.onTerminalSize(size => sizes.push(size));
		const askedShown: unknown[] = [];
		engine.onShownAsked(each => askedShown.push(each));
		tell({ event: "shownAsked", data: { ask: 3, id: "s1" } });
		tell({ event: "shownAsked", data: { ask: -1, id: "s1" } });
		tell({ event: "shownAsked", data: { ask: 1.5, id: "s1" } });
		tell({ event: "shownAsked", data: { ask: 2, id: 7 } });
		tell({ event: "terminalOutput", data: { id: "s1", seq: 5, data: "x" } });
		tell({ event: "terminalOutput", data: { id: "s1", seq: 6, data: "all", reset: true } });
		tell({ event: "terminalOutput", data: { id: "s1", seq: -1, data: "x" } });
		tell({ event: "terminalOutput", data: { id: "s1", seq: 1.5, data: "x" } });
		tell({ event: "terminalOutput", data: { id: 1, seq: 7, data: "x" } });
		tell({ event: "terminalOutput", data: { id: "s1", seq: 7, data: 3 } });
		tell({ event: "terminalSize", data: { id: "s1", cols: 100, rows: 30 } });
		tell({ event: "terminalSize", data: { id: "s1", cols: 0, rows: 30 } });
		tell({ event: "terminalSize", data: { id: "s1", cols: "100", rows: 30 } });
		expect(await engine.listTerminals()).toEqual(sessions as never);
		expect(parts).toEqual([{ id: "s1", seq: 5, data: "x" }, { id: "s1", seq: 6, data: "all", reset: true }]);
		expect(sizes).toEqual([{ id: "s1", cols: 100, rows: 30 }]);
		expect(askedShown).toEqual([{ ask: 3, id: "s1" }]);
		engine.close();
	});

	test("answering whether it shows a session sends the counter and the answer, and swallows a failure", async () => {
		const { engine } = await connected();
		asked.length = 0;
		methodsAsked.length = 0;
		engine.answerShown(3, true);
		await until(() => methodsAsked.length === 1);
		expect(methodsAsked).toEqual(["answerShown"]);
		expect(asked).toEqual([{ ask: 3, shown: true }]);
		engine.close();
		expect(() => engine.answerShown(4, false)).not.toThrow();
		// A failure it did not swallow would be an unhandled rejection by now.
		await flush();
	});
});

describe("the events of issue 867 and the watchdog", () => {
	async function liveConnected(extra: Partial<Parameters<typeof createSocketEngine>[0]> = {}) {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin, extra);
		await engine.connect();
		const socket = fake.sockets[0]!;
		const tell = (payload: unknown) => socket.send(socket.data.channel!.seal(payload));
		return { engine, tell, fake };
	}
	const state = { repositories: ["/r"], worktreeOrders: {}, groups: { groups: [], membership: {} }, sidebarTags: { worktrees: {}, repositories: {}, groups: {}, arenas: {} }, tags: [{ id: "work", name: "Work", color: 1 }] };

	test("sidebarChanged is heard with its state, and a state that is malformed is dropped", async () => {
		const { engine, tell } = await liveConnected();
		const heard: unknown[] = [];
		const stop = engine.onSidebarChanged(each => heard.push(each));
		tell({ event: "sidebarChanged", data: state });
		tell({ event: "sidebarChanged", data: { ...state, repositories: [1] } });
		tell({ event: "sidebarChanged", data: null });
		await engine.listTerminals();
		expect(heard).toEqual([state]);
		stop();
		tell({ event: "sidebarChanged", data: state });
		await engine.listTerminals();
		expect(heard).toHaveLength(1);
		engine.close();
	});

	test("permissionsChanged is heard with every permission, edit included (issue 823), and a malformed one is dropped (issue 817)", async () => {
		const { engine, tell } = await liveConnected();
		const heard: unknown[] = [];
		engine.onPermissionsChanged(permissions => heard.push(permissions));
		tell({ event: "permissionsChanged", data: { conflicts: true, edit: false, repositories: true, removal: false, other: true } });
		tell({ event: "permissionsChanged", data: { conflicts: false, edit: true, repositories: false, removal: true } });
		for (const data of [{ conflicts: "yes", edit: true, repositories: true, removal: true }, { conflicts: true, edit: true, repositories: true }, { conflicts: true, edit: true, repositories: true, removal: 1 }, {}, null]) tell({ event: "permissionsChanged", data });
		await engine.listTerminals();
		expect(heard).toEqual([{ conflicts: true, edit: false, repositories: true, removal: false }, { conflicts: false, edit: true, repositories: false, removal: true }]);
		engine.close();
	});

	test("chopsChanged names its repository, chopOptionsChanged says only that, and a malformed one is dropped (issue 916)", async () => {
		const { engine, tell } = await liveConnected();
		const heard: string[] = [];
		engine.onChopsChanged(repository => heard.push(repository));
		engine.onChopOptionsChanged(() => heard.push("options"));
		for (const data of [{ repository: "/r" }, { repository: "" }, { repository: 3 }, null]) tell({ event: "chopsChanged", data });
		for (const data of [{}, "x", null, []]) tell({ event: "chopOptionsChanged", data });
		await engine.listTerminals();
		expect(heard).toEqual(["/r", "options"]);
		engine.close();
	});

	test("a bot's switch goes as one request, and botsChanged names its repository (issue 917)", async () => {
		const { engine, tell } = await liveConnected();
		const heard: string[] = [];
		engine.onBotsChanged(repository => heard.push(repository));
		expect(await engine.readBotOverview("/r")).toEqual({ state: "listed", bots: [] });
		expect(asked.at(-1)).toBe("/r");
		expect(await engine.setBotEnabled("/r", "bug-fixer", true)).toEqual({ ok: true });
		expect(asked.at(-1)).toEqual({ repository: "/r", name: "bug-fixer", on: true });
		expect(PHONE_METHODS.setBotEnabled.params(asked.at(-1)).ok).toBe(true);
		tell({ event: "botsChanged", data: { repository: "/r" } });
		tell({ event: "botsChanged", data: { repository: "" } });
		tell({ event: "botsChanged", data: null });
		await engine.listTerminals();
		expect(heard).toEqual(["/r"]);
		engine.close();
	});

	test("pullRequestsChanged, agentsChanged, and pushChanged are heard, and a malformed one is dropped", async () => {
		const { engine, tell } = await liveConnected();
		const pulls: string[] = [];
		const agents: number[] = [];
		const pushes: boolean[] = [];
		engine.onPullRequestsChanged(repository => pulls.push(repository));
		engine.onAgentsChanged(() => agents.push(1));
		engine.onPushChanged(enabled => pushes.push(enabled));
		tell({ event: "pullRequestsChanged", data: { repository: "/r" } });
		tell({ event: "pullRequestsChanged", data: { repository: "" } });
		tell({ event: "pullRequestsChanged", data: { repository: 3 } });
		tell({ event: "agentsChanged", data: {} });
		tell({ event: "agentsChanged", data: "x" });
		tell({ event: "pushChanged", data: { enabled: false } });
		tell({ event: "pushChanged", data: { enabled: "yes" } });
		tell({ event: "pushChanged", data: null });
		await engine.listTerminals();
		expect(pulls).toEqual(["/r"]);
		expect(agents).toEqual([1]);
		expect(pushes).toEqual([false]);
		engine.close();
	});

	test("worktreeEdited is heard with its place, and a malformed one is dropped", async () => {
		const { engine, tell } = await liveConnected();
		const heard: unknown[] = [];
		const stop = engine.onWorktreeEdited(place => heard.push(place));
		tell({ event: "worktreeEdited", data: { repository: "/r", worktree: "/w", extra: 1 } });
		tell({ event: "worktreeEdited", data: { repository: "/r" } });
		tell({ event: "worktreeEdited", data: { repository: "", worktree: "/w" } });
		await engine.listTerminals();
		expect(heard).toEqual([{ repository: "/r", worktree: "/w" }]);
		stop();
		engine.close();
	});

	test("watchWorktree sends the place, or null, and answers when the desktop did", async () => {
		const { engine } = await liveConnected();
		asked.length = 0;
		methodsAsked.length = 0;
		await engine.watchWorktree({ repository: "/r", worktree: "/w" });
		await engine.watchWorktree(null);
		expect(methodsAsked).toEqual(["watchWorktree", "watchWorktree"]);
		expect(asked).toEqual([{ repository: "/r", worktree: "/w" }, null]);
		engine.close();
		await expect(engine.watchWorktree(null)).rejects.toThrow(NOT_CONNECTED);
	});

	/** Tell the engine a frame, and wait until it has been heard: an event after it is passed on only once the frame before it was taken in. */
	async function heardAfter(engine: SocketEngine, tell: (payload: unknown) => void, payload: unknown): Promise<void> {
		let heard = false;
		const stop = engine.onRepositoryChanged(() => { heard = true; });
		tell(payload);
		tell({ event: "repositoryChanged", data: { path: "/p" } });
		await until(() => heard);
		stop();
	}

	test("after a beat, a silence longer than the limit makes the connection lost, not replaced, and closes the socket", async () => {
		const { engine, tell, fake } = await liveConnected({ silenceMs: 100, watchdogCheckMs: 20 });
		const clock = clockOf(engine);
		const seen: Connection[] = [];
		engine.onChange(connection => seen.push(connection));
		await heardAfter(engine, tell, { t: "beat" });
		// One check before the limit: still connected.
		clock.advance(99);
		expect(engine.connection()).toEqual({ state: "connected" });
		// The check at the limit.
		clock.advance(1);
		expect(engine.connection()).toEqual({ state: "lost", replaced: false, cause: "silent" });
		expect(seen).toEqual([{ state: "lost", replaced: false, cause: "silent" }]);
		await until(() => fake.sockets[0]!.readyState !== 1);
		expect(fake.sockets[0]!.readyState).not.toBe(1);
		engine.close();
	});

	test("every frame counts as life, and beats keep the connection", async () => {
		const { engine, tell } = await liveConnected({ silenceMs: 100, watchdogCheckMs: 20 });
		const clock = clockOf(engine);
		for (let round = 0; round < 12; round++) {
			await heardAfter(engine, tell, { t: "beat" });
			clock.advance(60);
		}
		expect(engine.connection()).toEqual({ state: "connected" });
		engine.close();
	});

	test("with no beat ever heard, the watchdog starts once the silence limit passed since connecting", async () => {
		const { engine } = await liveConnected({ silenceMs: 100, watchdogCheckMs: 20 });
		const clock = clockOf(engine);
		clock.advance(99);
		expect(engine.connection()).toEqual({ state: "connected" });
		clock.advance(1);
		expect(engine.connection()).toEqual({ state: "lost", replaced: false, cause: "silent" });
		engine.close();
	});
});

describe("how long each request waits, and what it says when no answer comes (issue 1035)", () => {
	/** The page's three waits, set apart from their defaults and from every wait of its own, so each tells which it got. */
	const options = { timeoutMs: 100, readTimeoutMs: 200, writeTimeoutMs: 300, silenceMs: Number.POSITIVE_INFINITY };
	const classWait = { answer: options.timeoutMs, read: options.readTimeoutMs, write: options.writeTimeoutMs };
	const late = "Timber did not answer in time.";
	type Says = "unknown" | "plain" | "quiet";
	/**
	 * Every request the page sent when the table came (issue 1035), pinned by hand: the class of wait it takes from the
	 * page's options, or the wait of its own in milliseconds, and whether a request that got no answer says it may
	 * still have run (`unknown`), says only that it was not answered (`plain`), or says nothing, since the page does
	 * not wait for it (`quiet`). A change of any of them is a change of this list. A method added later is checked
	 * against its own entry instead, so a new request needs no line here.
	 */
	const PINNED: Record<string, [keyof typeof classWait | number, Says]> = {
		listRepositories: ["answer", "plain"], listTerminals: ["answer", "plain"], listSidebarTags: ["answer", "plain"], listTags: ["answer", "plain"],
		loadRepository: ["answer", "plain"], readTerminal: ["answer", "plain"], readPullSetting: ["answer", "plain"], readShowIgnoredFiles: ["answer", "plain"],
		listStartableAgents: ["answer", "plain"], listSessionStarts: ["answer", "plain"], readSetupWait: ["answer", "plain"], listRepositoryGroups: ["answer", "plain"],
		listSleepingAgents: ["answer", "plain"], fetchStatuses: ["answer", "plain"], readBotOverview: ["answer", "plain"], listChops: ["answer", "plain"],
		readChopOptions: ["answer", "plain"], subscribeTerminal: ["answer", "plain"], readPermissions: ["answer", "plain"], readPush: ["answer", "plain"],
		watchWorktree: ["answer", "plain"], startUpload: ["answer", "plain"], uploadPart: ["answer", "plain"], dropUpload: ["answer", "plain"], newAppCode: ["answer", "plain"],
		writeTerminal: ["answer", "quiet"], unsubscribeTerminal: ["answer", "quiet"], widenTerminal: ["answer", "quiet"], seeTerminal: ["answer", "quiet"], answerShown: ["answer", "quiet"],
		readFileChanges: ["read", "plain"], readFileDiff: ["read", "plain"], readChangedFile: ["read", "plain"], readCommitHistory: ["read", "plain"],
		readCommitFiles: ["read", "plain"], readCommitFileDiff: ["read", "plain"], listWorktreeFolder: ["read", "plain"], listWorktreeFiles: ["read", "plain"],
		readWorktreeFile: ["read", "plain"], readImageFile: ["read", "plain"], searchWorktreeText: ["read", "plain"], readFileStamp: ["read", "plain"],
		listWorkflows: ["read", "plain"], readHeadSubject: ["read", "plain"], readIssueTrackers: ["read", "plain"], listIssues: ["read", "plain"],
		searchIssues: ["read", "plain"], readMoveSupport: ["read", "plain"], readIssueStatuses: ["read", "plain"], listBranches: ["read", "plain"],
		readPullRequests: ["read", "plain"], readPullRequestComments: ["read", "plain"], readIssue: ["read", "plain"], readIssueDetails: ["read", "plain"],
		listArenas: ["read", "plain"], inspectArena: ["read", "plain"], listHostFolders: ["read", "plain"],
		stageFiles: ["write", "unknown"], unstageFiles: ["write", "unknown"], commitStaged: ["write", "unknown"], resolveConflict: ["write", "unknown"],
		finishOperation: ["write", "unknown"], runSyncAction: ["write", "unknown"], newWorktree: ["write", "unknown"], updateIssue: ["write", "unknown"],
		openWorktree: ["write", "unknown"], openTerminal: ["write", "unknown"], rebaseWorktree: ["write", "unknown"], createPullRequest: ["write", "unknown"],
		applyDone: ["write", "unknown"], discardFiles: ["write", "unknown"], pickArena: ["write", "unknown"], fetchNow: ["write", "unknown"],
		addRepositoryFolder: ["write", "unknown"], removeRepository: ["write", "unknown"], setBotEnabled: ["write", "unknown"], runChop: ["write", "unknown"],
		setPush: ["write", "unknown"],
		setWorktreeTag: [15_000, "unknown"], setHeaderColor: [15_000, "unknown"], closeTerminal: [15_000, "unknown"], previewDone: [60_000, "unknown"],
		reorderRepositories: [30_000, "unknown"], reorderWorktrees: [30_000, "unknown"], placeRepository: [30_000, "unknown"], moveRepositoryGroup: [30_000, "unknown"],
		sendUploads: [30_000, "unknown"],
	};
	/** Saving a file is three requests behind one call of the page's Engine, pinned in their own test below. */
	const SAVE = ["startFileSave", "fileSavePart", "finishFileSave"];

	/** What a request of the table is expected to do: as pinned, or else as its own entry says, as a request the page waits on. */
	function expected(method: keyof typeof PHONE_METHODS): [number, Says] {
		const entry: { wait: keyof typeof classWait; waitMs?: number } = PHONE_METHODS[method];
		const [wait, says] = PINNED[method] ?? [entry.waitMs ?? entry.wait, entry.wait === "write" ? "unknown" : "plain"];
		return [typeof wait === "number" ? wait : classWait[wait], says];
	}

	test("every pinned request is still in the table", () => {
		expect(Object.keys(PINNED).filter(method => !Object.hasOwn(PHONE_METHODS, method))).toEqual([]);
	});

	test("each request of the table waits as pinned or as its entry says, and says so when no answer comes", async () => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, options);
		const clock = clockOf(engine);
		expect(await engine.connect()).toEqual({ state: "connected" });
		for (const method of (Object.keys(PHONE_METHODS) as (keyof typeof PHONE_METHODS)[]).filter(each => each !== "hello" && !SAVE.includes(each))) {
			const [wait, says] = expected(method);
			methodsAsked.length = 0;
			const started = (engine as unknown as Record<string, (...args: unknown[]) => unknown>)[method]!("a", "b", "c");
			const call = says === "quiet" ? null : watch(started as Promise<unknown>);
			expect({ method, waits: clock.waits() }).toEqual({ method, waits: [wait] });
			await until(() => fake.held.length === 1);
			expect(methodsAsked).toEqual([method]);
			clock.advance(wait - 1);
			await flush();
			if (call !== null) expect({ method, state: call.seen.state }).toEqual({ method, state: "pending" });
			clock.advance(1);
			if (call !== null) {
				const error = await call.promise.then(() => null, (failed: unknown) => failed as Error);
				expect({ method, message: error?.message }).toEqual({ method, message: says === "unknown" ? writeUnknown(late) : late });
			}
			expect(clock.waits()).toEqual([]);
			fake.release();
		}
		engine.close();
	});

	test("a save's start and parts are plain calls of the short wait, and its finish a write of 60 seconds of its own", async () => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, options);
		const clock = clockOf(engine);
		await engine.connect();
		methodsAsked.length = 0;
		const save = watch(engine.saveWorktreeFile({ repository: "/r", worktree: "/w", path: "a.ts", stamp: null, text: "x" } as never));
		for (const part of ["startFileSave", "fileSavePart"]) {
			await until(() => fake.held.length === 1);
			expect({ part, waits: clock.waits() }).toEqual({ part, waits: [options.timeoutMs] });
			fake.release();
		}
		await until(() => fake.held.length === 1);
		expect(methodsAsked).toEqual(SAVE);
		expect(clock.waits()).toEqual([60_000]);
		clock.advance(60_000);
		await expect(save.promise).rejects.toThrow(new Error(writeUnknown(late)));
		fake.release();
		engine.close();
	});
});
