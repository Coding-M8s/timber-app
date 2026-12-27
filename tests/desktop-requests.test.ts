import { describe, expect, test } from "bun:test";
import type { Engine } from "../src/shared/engine";
import type { EngineEventName, EngineEventSubscriptionName, EngineEventSubscriptions, EngineEventWire, PhoneEngineEventName } from "../src/shared/engine-events";
import type { PhoneBroadcast, PhoneEngineListener, PhoneEvents } from "../src/shared/phone/methods";
import type { AppRPC, BunHandlers, EngineRequestName, WireArguments } from "../src/shared/rpc";
import { engineRequests, type OwnParts, REQUEST_TIME_LIMITS, type SendRequest, withoutTrailingUndefined } from "../src/mainview/engine/desktop-requests";
import { createMockEngine } from "../src/mainview/engine/mock";
import { UNANSWERED_READS, withUnansweredReads } from "../src/mainview/engine/unanswered-reads";

/** True only when the two types are the same. */
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/**
 * The `Engine` methods that are not requests: the event subscriptions, which derive from the `EngineEvents` map, and
 * what the desktop engine still writes out by hand, `onQuitRequested` and the messages it sends.
 */
type KeptByHand =
	| keyof EngineEventSubscriptions | "onQuitRequested" | "onPickAsked"
	| "attend" | "windowReady" | "forcePushSeen" | "statusSeen" | "reviewSeen" | "stopWorktreeTextSearch" | "watchWorktreeFolders" | "watchShownFiles"
	| "reportUnsavedFiles" | "reportRemovals" | "drawnTerminal" | "writeTerminal" | "resizeTerminal";

// Checked by `bun run typecheck` and `bun run typecheck:desktop`: each is `true` only while the bridge holds every `Engine` request.
const schemaHoldsEveryRequest: Same<keyof AppRPC["bun"]["requests"], EngineRequestName> = true;
const handlersCoverEveryRequest: Same<keyof BunHandlers["requests"], EngineRequestName> = true;
const onlySubscriptionsAndMessagesKeptByHand: Same<Exclude<keyof Engine, EngineRequestName>, KeptByHand> = true;
const windowHearsEveryEvent: Same<keyof AppRPC["webview"]["messages"], EngineEventName> = true;
const eventsKeepTheirWire: Same<AppRPC["webview"]["messages"]["repositoryChanged"], { path: string }> = true;
// Every phone event of the map is one the bridge broadcasts to phones, and every broadcast the window hears too is in the map for phones.
const phoneAudienceMatchesTheBroadcasts: Same<PhoneEngineEventName, Extract<PhoneBroadcast, EngineEventName>> = true;
const phoneEventsKeepMapWires: Same<Pick<PhoneEvents, PhoneEngineEventName>, { [Name in PhoneEngineEventName]: EngineEventWire<Name> }> = true;
const phoneEngineListenersMatchTheMap: Same<PhoneEngineListener, EngineEventSubscriptionName<PhoneEngineEventName | "terminalOutput">> = true;
const requestsTakeTheArguments: Same<AppRPC["bun"]["requests"]["reorderWorktrees"]["params"], [repository: string, order: string[]]> = true;
const statusSeenIsAMessageTheEngineSends: Same<AppRPC["bun"]["messages"]["statusSeen"], Parameters<Engine["statusSeen"]>[0]> = true;
const handlersTakeNullForALeftOutArgument: Same<WireArguments<[name: string, repository?: string]>, [name: string, repository?: string | null]> = true;

describe("the bridge's types", () => {
	test("derive every request from Engine", () => {
		expect([schemaHoldsEveryRequest, handlersCoverEveryRequest, onlySubscriptionsAndMessagesKeptByHand, requestsTakeTheArguments, handlersTakeNullForALeftOutArgument, statusSeenIsAMessageTheEngineSends]).toEqual([true, true, true, true, true, true]);
	});

	test("derive every event from the EngineEvents map", () => {
		expect([windowHearsEveryEvent, eventsKeepTheirWire, phoneAudienceMatchesTheBroadcasts, phoneEventsKeepMapWires, phoneEngineListenersMatchTheMap]).toEqual([true, true, true, true, true]);
	});
});

/** A send that records each call and answers its name. */
function recordingSend() {
	const calls: { name: string; args: unknown[]; options: { maxRequestTime: number } | undefined }[] = [];
	const send: SendRequest = async (name, args, options) => {
		calls.push({ name, args, options });
		return name;
	};
	return { calls, send };
}

/** No parts made by hand: these tests call only requests. */
const NONE = {} as OwnParts;

describe("the desktop engine's requests", () => {
	test("send their arguments in order, with the time limit from the table", async () => {
		const { calls, send } = recordingSend();
		const engine = engineRequests(() => NONE, send, { checkBot: 90_000, newWorktree: Infinity });
		await engine.checkBot("/repo", "triage", ["a", "b"]);
		await engine.newWorktree({ repository: "/repo" } as Parameters<Engine["newWorktree"]>[0]);
		await engine.listRepositories();
		await engine.reorderWorktrees("/repo", ["b", "a"]);
		expect(calls).toEqual([
			{ name: "checkBot", args: ["/repo", "triage", ["a", "b"]], options: { maxRequestTime: 90_000 } },
			{ name: "newWorktree", args: [{ repository: "/repo" }], options: { maxRequestTime: Infinity } },
			{ name: "listRepositories", args: [], options: undefined },
			{ name: "reorderWorktrees", args: ["/repo", ["b", "a"]], options: undefined },
		]);
	});

	test("leave out the undefined arguments at the end, and keep one in the middle", async () => {
		const { calls, send } = recordingSend();
		const engine = engineRequests(() => NONE, send, {});
		await engine.createRepositoryGroup("Clients", undefined, "parent");
		await engine.createRepositoryGroup("Clients", undefined, undefined);
		await engine.takeBot("/repo", "triage", "ISSUE-1", undefined);
		expect(calls.map(call => call.args)).toEqual([["Clients", undefined, "parent"], ["Clients"], ["/repo", "triage", "ISSUE-1"]]);
		// What the bridge's JSON makes of them on the way to the main process.
		expect(calls.map(call => JSON.parse(JSON.stringify(call.args)))).toEqual([["Clients", null, "parent"], ["Clients"], ["/repo", "triage", "ISSUE-1"]]);
		expect(withoutTrailingUndefined([undefined, 1, undefined, undefined])).toEqual([undefined, 1]);
	});

	test("use the default limit table, with the limits the window waited before", async () => {
		const { calls, send } = recordingSend();
		const engine = engineRequests(() => NONE, send);
		await engine.commitStaged({} as Parameters<Engine["commitStaged"]>[0]);
		await engine.appInfo();
		expect(calls.map(call => call.options)).toEqual([{ maxRequestTime: 15 * 60_000 }, undefined]);
		expect(REQUEST_TIME_LIMITS.addRepository).toBe(Infinity);
	});

	test("answer from the parts made by hand first, which may call the plain request", async () => {
		const { calls, send } = recordingSend();
		const engine = engineRequests(requests => ({
			...NONE,
			agentWorktreeParents: repository => requests.agentWorktreeParents(repository).then(() => ({ wrapped: "yes" })),
		}), send, { agentWorktreeParents: 60_000 });
		expect(await engine.agentWorktreeParents("/repo")).toEqual({ wrapped: "yes" });
		expect(calls).toEqual([{ name: "agentWorktreeParents", args: ["/repo"], options: { maxRequestTime: 60_000 } }]);
	});

	test("are not taken for a promise, and keep the same function between reads", async () => {
		const { calls, send } = recordingSend();
		const engine = engineRequests(() => NONE, send, {});
		expect((engine as unknown as { then?: unknown }).then).toBeUndefined();
		expect((engine as unknown as Record<symbol, unknown>)[Symbol.iterator]).toBeUndefined();
		// An object's own names are not requests either.
		expect(String(engine)).toBe("[object Object]");
		expect(JSON.stringify(engine)).toBe("{}");
		const awaited = await Promise.resolve(engine);
		expect(awaited).toBe(engine);
		expect(engine.listTags).toBe(engine.listTags);
		expect(calls).toEqual([]);
	});
});

/** A send that never hears back: the bridge closed, or the time limit ran out. */
const unanswered: SendRequest = async () => { throw new Error("bridge closed"); };

describe("a read the engine does not hear back about", () => {
	const engine = engineRequests(() => NONE, unanswered, {});

	test("answers its own ok: false failure, in the store's words", async () => {
		expect(await engine.listWorkflows("/repo")).toEqual({ ok: false, message: "The app did not hear back about the workflows: bridge closed" });
		expect(await engine.listIssues({ repository: "/repo", list: "open", tracker: "github" })).toEqual({ ok: false, unsupported: false, message: "The app did not hear back about the issue list: bridge closed" });
	});

	test("answers its own outcome: \"failed\" failure, with the words its arguments give", async () => {
		expect(await engine.slackMembers("/repo", "triage")).toEqual({ outcome: "failed", message: "The app did not hear the people of triage's Slack workspace: bridge closed. Try again." });
		expect(await engine.readTimberSettings({ repository: "/repo", scope: "repository" })).toEqual({ outcome: "failed", failure: { command: null, diagnostic: "The app did not hear back: bridge closed", output: null } });
	});

	test("words a folder, or the worktree for its root, and a diff by its file", async () => {
		const folder = { repository: "/repo", worktree: "/repo/feature", ignored: false };
		expect(await engine.listWorktreeFolder({ ...folder, folder: "" })).toEqual({ outcome: "failed", message: "The app did not hear back about the files in /repo/feature: bridge closed" });
		expect(await engine.listWorktreeFolder({ ...folder, folder: "src" })).toEqual({ outcome: "failed", message: "The app did not hear back about the files in src: bridge closed" });
		const file = { path: "src/a.ts" } as Parameters<Engine["readFileDiff"]>[0]["file"];
		expect(await engine.readFileDiff({ repository: "/repo", worktree: "/repo/feature", compare: "uncommitted", file })).toEqual({ outcome: "failed", message: "The app did not hear back about the changes of src/a.ts: bridge closed" });
	});

	test("answers its failure when the send throws before it returns a promise", async () => {
		const broken = engineRequests(() => NONE, () => { throw new Error("no such request"); }, {});
		expect(await broken.listChops({ repository: "/repo" })).toEqual({ outcome: "failed", message: "The app did not hear back about the chops: no such request" });
	});

	test("answers its own state: \"failed\" failure", async () => {
		expect(await engine.listArenaModels({ repository: "/repo", tool: "codex" })).toEqual({ state: "failed", message: "The app did not hear the codex models: bridge closed" });
		expect(await engine.listBots("/repo")).toEqual({ state: "failed", message: "The app did not hear back about the bots: bridge closed" });
	});

	test("that ran out of time answers the same way, and any other request still throws", async () => {
		const timedOut = engineRequests(() => NONE, async () => { throw "Request timed out."; }, {});
		expect(await timedOut.listArenaTools("/repo")).toEqual({ state: "failed", message: "The app did not hear the arena tools: Request timed out." });
		await expect(engine.deleteReview({ repository: "/repo", branch: "b" } as Parameters<Engine["deleteReview"]>[0])).rejects.toThrow("bridge closed");
		expect(UNANSWERED_READS).not.toHaveProperty("deleteReview");
	});

	test("is answered the same way by the mock, even for a method set on it later", async () => {
		const mock = createMockEngine();
		mock.listArenaTools = async () => { throw new Error("gone"); };
		expect(await mock.listArenaTools("/repo")).toEqual({ state: "failed", message: "The app did not hear the arena tools: gone" });
		mock.blameLine = () => { throw new Error("gone"); };
		expect(await mock.blameLine({} as Parameters<Engine["blameLine"]>[0])).toEqual({ outcome: "unknown", message: "The app did not hear back about the line: gone." });
		expect(mock.blameLine).toBe(mock.blameLine);
		// The same function set on two reads answers each read's own failure, and a spread copy keeps them.
		const fail = async () => { throw new Error("gone"); };
		mock.listArenaTools = fail;
		mock.listWorkflows = fail;
		expect(await mock.listArenaTools("/repo")).toEqual({ state: "failed", message: "The app did not hear the arena tools: gone" });
		expect(await { ...mock }.listWorkflows("/repo")).toEqual({ ok: false, message: "The app did not hear back about the workflows: gone" });
		// A read that answers is passed on as it is.
		const answering = withUnansweredReads(engineRequests(() => NONE, async () => ({ ok: true, presets: [] }), {}));
		expect(await answering.listArenaPresets("/repo")).toEqual({ ok: true, presets: [] });
	});
});
