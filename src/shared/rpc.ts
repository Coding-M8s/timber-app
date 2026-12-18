import type { SessionsSlept } from "./sleep";
import type { WorktreeHandoff } from "./handoff";
import type { RPCSchema } from "electrobun/view";
import type { SlackActivity } from "./slack";
import type { SlackCall } from "./slack-events";
import type { Attention } from "./attention";
import type { Engine } from "./engine";
import type { ForcePushSeen, RepositoryFetch } from "./git-fetch";
import type { ReviewSeen } from "./review-rounds";
import type { ShownStatusKind } from "./session-status";
import type { WorktreeFolderChange, WorktreeFolderWatch } from "./worktree-folders";
import type { ShownFileNews, ShownFileWatch } from "./shown-files";
import type { QuitRequest, TerminalChange, TerminalOutput } from "./terminal";
import type { AppUpdateState } from "./app-update";
import type { SidebarState } from "./sidebar-state";
import type { PairedPhone, PhoneBridgeStatus } from "./phone/settings";

/**
 * The names of the `Engine` methods that answer: every one that returns a
 * promise. The window calls each of them over the bridge with the same
 * arguments, and the main process answers what `Engine` says. The others are
 * the `on*` subscriptions and the messages, kept by hand below.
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
 * The requests come from `Engine` in ./engine.ts. The messages each way and
 * the window's own request, `askQuit`, are kept here by hand.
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
			/** How many files the window holds unsaved edits of (see `Engine.reportUnsavedFiles`). */
			unsavedFiles: { count: number };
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
		};
		messages: {
			/** A repository changed. `path` is its primary checkout. */
			repositoryChanged: { path: string };
			/** The chops file in a repository's main checkout may have changed. `repository` is its primary checkout. */
			chopsChanged: { repository: string };
			/** An entry of a folder the file explorer shows changed. */
			worktreeFolderChanged: WorktreeFolderChange;
			/** News of a file a file tab shows (see `Engine.onShownFileNews`). */
			shownFileNews: ShownFileNews;
			/** Part of what a session printed. */
			terminalOutput: TerminalOutput;
			terminalChanged: TerminalChange;
			/** Sessions put to sleep, before they close (see `Engine.onSessionsSlept`). */
			sessionsSlept: SessionsSlept;
			/** This copy took the saved sessions over from the copy that owned them (see `Engine.onSavedSessionsHandedOver`). */
			savedSessionsHandedOver: {};
			/** The person clicked the desktop notification of a session: show it. */
			showSession: { id: string };
			/** `timber new` in a terminal handed over the worktree it created: open its session. */
			worktreeHandedOff: WorktreeHandoff;
			/** Where fetching stands for a repository. */
			fetchChanged: RepositoryFetch;
			/** What the sidebar draws from the settings file changed (see `Engine.onSidebarChanged`). */
			sidebarChanged: SidebarState;
			/** A phone created a pull request or pushed: read the repository's pull requests again (see `Engine.onPullRequestsChanged`). */
			pullRequestsChanged: { repository: string };
			/** A Slack bot of the repository lost or found Slack: read its Slack states again (see `Engine.onSlackStateChanged`). */
			slackStateChanged: { repository: string };
			/** The Timber status changed without being asked, for example a newer release came out. Ask `timberStatus` for it. */
			timberChanged: {};
			/** A review link from the operating system waits: take it with `takeReviewLink`. */
			reviewLinkArrived: {};
			/** Where updating the app stands changed. */
			appUpdateChanged: AppUpdateState;
			/** A phone paired, connected, disconnected, or was removed. */
			phonesChanged: { phones: PairedPhone[] };
			/** The phone bridge's status changed without being asked, for example the https address came up. */
			phoneStatusChanged: PhoneBridgeStatus;
			/** A Slack message called an issue-mode bot (issue 671). Holds no token. */
			slackCall: SlackCall;
			/** A Slack bot was called, refused someone, or replied (issue 672). Holds no message text and no token. */
			slackActivity: SlackActivity;
		};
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
