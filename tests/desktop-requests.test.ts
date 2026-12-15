import { describe, expect, test } from "bun:test";
import type { Engine } from "../src/shared/engine";
import type { AppRPC, BunHandlers, EngineRequestName, WireArguments } from "../src/shared/rpc";
import { engineRequests, type OwnParts, REQUEST_TIME_LIMITS, type SendRequest, withoutTrailingUndefined } from "../src/mainview/engine/desktop-requests";

/** True only when the two types are the same. */
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/** The `Engine` methods the desktop engine still writes out by hand: the subscriptions and the messages. */
type KeptByHand =
	| "onTimberChanged" | "onRepositoryChanged" | "onFetchChanged" | "onSidebarChanged" | "onPullRequestsChanged" | "onSlackActivity" | "onSlackCall" | "onWorktreeFolderChanged"
	| "onChopsChanged" | "onSessionsSlept" | "onSavedSessionsHandedOver" | "onTerminalOutput" | "onTerminalChanged" | "onShowSession" | "onReviewLinkArrived"
	| "onWorktreeHandedOff" | "onQuitRequested" | "onAppUpdateChanged" | "onPhonesChanged" | "onPhoneStatusChanged"
	| "attend" | "windowReady" | "forcePushSeen" | "reviewSeen" | "stopWorktreeTextSearch" | "watchWorktreeFolders"
	| "reportUnsavedFiles" | "drawnTerminal" | "writeTerminal" | "resizeTerminal";

// Checked by `bun run typecheck` and `bun run typecheck:desktop`: each is `true` only while the bridge holds every `Engine` request.
const schemaHoldsEveryRequest: Same<keyof AppRPC["bun"]["requests"], EngineRequestName> = true;
const handlersCoverEveryRequest: Same<keyof BunHandlers["requests"], EngineRequestName> = true;
const onlySubscriptionsAndMessagesKeptByHand: Same<Exclude<keyof Engine, EngineRequestName>, KeptByHand> = true;
const requestsTakeTheArguments: Same<AppRPC["bun"]["requests"]["reorderWorktrees"]["params"], [repository: string, order: string[]]> = true;
const handlersTakeNullForALeftOutArgument: Same<WireArguments<[name: string, repository?: string]>, [name: string, repository?: string | null]> = true;

describe("the bridge's types", () => {
	test("derive every request from Engine", () => {
		expect([schemaHoldsEveryRequest, handlersCoverEveryRequest, onlySubscriptionsAndMessagesKeptByHand, requestsTakeTheArguments, handlersTakeNullForALeftOutArgument]).toEqual([true, true, true, true, true]);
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
