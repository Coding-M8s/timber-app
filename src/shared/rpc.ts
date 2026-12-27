import type { RemovalRow } from "./removals";
import type { RPCSchema } from "electrobun/view";
import type { Attention } from "./attention";
import type { PickArenaRequest, PickArenaResult } from "./arenas";
import type { Engine } from "./engine";
import type { EngineEventName, EngineEvents } from "./engine-events";
import type { ForcePushSeen } from "./git-fetch";
import type { ReviewSeen } from "./review-rounds";
import type { ShownStatusKind } from "./session-status";
import type { WorktreeFolderWatch } from "./worktree-folders";
import type { ShownFileWatch } from "./shown-files";
import type { QuitRequest } from "./terminal";

/**
 * The names of the `Engine` methods that answer: every one that returns a
 * promise. The window calls each of them over the bridge with the same
 * arguments, and the main process answers what `Engine` says. The others are
 * the `on*` subscriptions, which derive from the `EngineEvents` map in
 * ./engine-events.ts, and the messages the window sends, kept by hand below.
 */
export type EngineRequestName = {
	[Name in keyof Engine]: Engine[Name] extends (...args: never[]) => Promise<unknown> ? Name : never;
}[keyof Engine];

/**
 * Each request crosses the bridge as its `Engine` method's arguments, in
 * order, and answers what that method answers. The window drops trailing
 * `undefined` arguments; one in the middle arrives as `null`, since the
 * bridge sends JSON.
 */
type EngineRequests = {
	[Name in EngineRequestName]: { params: Parameters<Engine[Name]>; response: Awaited<ReturnType<Engine[Name]>> };
};

/**
 * The typed bridge between the Bun main process and the interface.
 * Types only: both sides import this file and it emits no runtime code.
 * The requests come from `Engine` in ./engine.ts, and the messages to the
 * window from the `EngineEvents` map in ./engine-events.ts. The messages the
 * window sends and its own requests, `askQuit` and `askPick`, are kept here by hand.
 */
export type AppRPC = {
	bun: RPCSchema<{
		requests: EngineRequests;
		messages: {
			/** Typed or pasted text for a session. */
			writeTerminal: { id: string; data: string };
			resizeTerminal: { id: string; cols: number; rows: number };
			/** The window drew a session's parts up to `seq`. */
			terminalDrawn: { id: string; seq: number };
			/** How the window is, and which worktree is selected (see `Engine.attend`). */
			attend: Attention;
			/** The person saw a branch marked force-pushed (see `Engine.forcePushSeen`). */
			forcePushSeen: ForcePushSeen;
			/** The person saw a session in a state that can be seen (see `Engine.statusSeen`). */
			statusSeen: { id: string; kind: ShownStatusKind };
			/** The person saw a round of a branch's review (see `Engine.reviewSeen`). */
			reviewSeen: ReviewSeen;
			/** The interface has drawn itself, so the window can show (see `Engine.windowReady`). */
			windowReady: {};
			/** How many files the window holds unsaved edits of, and the folders of their worktrees (see `Engine.reportUnsavedFiles`). */
			unsavedFiles: { count: number; worktrees: string[] };
			/** What the window removes or has waiting (see `Engine.reportRemovals`). */
			removing: { rows: RemovalRow[] };
			/** The folders the file explorer shows (see `Engine.watchWorktreeFolders`). */
			watchWorktreeFolders: { folders: WorktreeFolderWatch | null };
			/** The files of the file tabs in sight (see `Engine.watchShownFiles`). */
			watchShownFiles: ShownFileWatch;
			/** Stop the search in files still running (see `Engine.stopWorktreeTextSearch`). */
			stopWorktreeTextSearch: {};
		};
	}>;
	webview: RPCSchema<{
		requests: {
			/** Show the question before quitting. Answers whether the window shows it, at once. */
			askQuit: { params: QuitRequest; response: boolean };
			/**
			 * A phone asked to keep an attempt of an arena (issue 920): the window runs its own pick and answers what it came to.
			 * Answers a failure that ran nothing when the window does not listen.
			 */
			askPick: { params: PickArenaRequest; response: PickArenaResult };
		};
		/** Every event of the `EngineEvents` map, as its payload crosses the bridge. */
		messages: { [Name in EngineEventName]: EngineEvents[Name]["wire"] };
	}>;
};

type BunRequests = AppRPC["bun"]["requests"];
type BunMessages = AppRPC["bun"]["messages"];

/**
 * A request's arguments as the main process receives them. The bridge sends
 * JSON, so an `undefined` argument before the last one arrives as `null`: a
 * handler must take `null` wherever the window may leave an argument out.
 */
export type WireArguments<Args extends readonly unknown[]> = { [I in keyof Args]: undefined extends Args[I] ? Args[I] | null : Args[I] };

/**
 * Every handler the main process must give the bridge, one per request and
 * one per message of `AppRPC["bun"]`. Electrobun types its handler maps as
 * optional, so a request with no handler would compile and fail only when the
 * window called it. `src/bun/index.ts` checks its table with `satisfies`, so
 * a missing handler, or one for a name that is not here, fails
 * `bun run typecheck:desktop`. Electrobun's `_` and `"*"` fallbacks are left
 * out on purpose: a fallback would hide a missing handler. Each request
 * handler takes its `Engine` method's arguments as one array, in order.
 */
export type BunHandlers = {
	requests: {
		[M in keyof BunRequests]-?: (
			params: WireArguments<BunRequests[M]["params"]>,
		) => BunRequests[M]["response"] | Promise<BunRequests[M]["response"]>;
	};
	messages: {
		[N in keyof BunMessages]-?: (payload: BunMessages[N]) => void;
	};
};
