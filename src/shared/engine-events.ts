import type { FollowUpList } from "./follow-up";
import type { OrchestratorSwitchView } from "./orchestrator-switch";
import type { ReviewLoopList } from "./review-loop";
import type { WorkerLimitList } from "./worker-limit";
import type { AppUpdateState } from "./app-update";
import type { CrewQuestion } from "./crew";
import type { CrewPlanView } from "./crew-plan";
import type { DispatchState } from "./dispatch";
import type { Landing } from "./landing";
import type { RepositoryFetch } from "./git-fetch";
import type { WorktreeHandoff } from "./handoff";
import type { SavedPhoneReport } from "./phone/reports";
import type { RemovalRow } from "./removals";
import type { PairedPhone, PhoneAsks, PhoneBridgeStatus } from "./phone/settings";
import type { ShownFileNews } from "./shown-files";
import type { SidebarState } from "./sidebar-state";
import type { SlackActivity } from "./slack";
import type { SlackCall } from "./slack-events";
import type { SessionsSlept } from "./sleep";
import type { SpeechStatus } from "./speech";
import type { TerminalChange, TerminalOutput } from "./terminal";
import type { WorktreeFolderChange } from "./worktree-folders";

/**
 * Who the main process tells an event to: the window, the paired phones, or
 * both. The window's side derives from every entry; the phone's side reads
 * the audience (issue 1034).
 */
export type EngineEventAudience = "window" | "phones" | "both";

/**
 * One event of the engine: who hears it, and how the value a listener gets
 * is opened from the payload that crosses the bridge (`wire`). Most events
 * hand the payload on as it is; some wrap it, such as `{ path }`.
 */
export interface EngineEvent<Wire, Value, Audience extends EngineEventAudience = EngineEventAudience> {
	audience: Audience;
	open(wire: Wire): Value;
}

/** Opens a payload that listeners get as it crossed the bridge. */
const asIs = <Payload>() => (wire: Payload): Payload => wire;

/** Opens an event with nothing to say but that it happened: `{}` on the wire, nothing for the listener. */
const nothing = (_wire: Record<string, never>): void => undefined;

/**
 * Every event the main process tells the window, the `EngineEvents` map
 * (issue 1033). Each entry's name is its bridge message, and `Engine` gets
 * `on` and the capitalized name as its subscription (`repositoryChanged`
 * becomes `onRepositoryChanged`). Each subscription returns a function that
 * stops listening. Adding an event takes an entry here, its send in
 * src/bun/index.ts, and its control in the mock engine.
 */
export const ENGINE_EVENTS = {
	/** The Timber status changed on its own, for example when a newer release came out or another Timber was chosen. Ask `timberStatus` for it. */
	timberChanged: { audience: "window", open: nothing },
	/** The machine reports that a repository changed. The listener gets the path of its primary checkout. */
	repositoryChanged: { audience: "both", open: ({ path }: { path: string }) => path },
	/** Where fetching stands for a repository, whenever it changes. */
	fetchChanged: { audience: "both", open: asIs<RepositoryFetch>() },
	/**
	 * What the sidebar draws from the settings file changed: the list, the
	 * order of each repository's worktrees, the groups, the tags and header
	 * colors, and the tags that can be set (issue 867). It carries the whole
	 * new state, sent after the settings were saved, and only when it differs
	 * from the one before, so a tag set from a phone shows in the window at
	 * once. Nothing is sent while TIMBER_APP_REPOS names the list. The
	 * window's own changes are told too, with what they saved.
	 */
	sidebarChanged: { audience: "both", open: asIs<SidebarState>() },
	/**
	 * A repository's pull requests changed because a pull request was created
	 * or a Push worked, named by its primary checkout (issue 867). Told only
	 * for what a phone did: the window reads them again itself after its own.
	 */
	pullRequestsChanged: { audience: "both", open: ({ repository }: { repository: string }) => repository },
	/**
	 * A repository's bots should be read again, named by its primary checkout
	 * (issue 917): in the window, a phone turned a bot on or off or opened its
	 * Bots view; on a phone, what the window shows changed.
	 */
	botsChanged: { audience: "both", open: ({ repository }: { repository: string }) => repository },
	/** A watch bot's job ran, started, or was queued (issue 1553): read `readWatchJobs` again. The listener gets the primary checkout. */
	watchJobsChanged: { audience: "window", open: ({ repository }: { repository: string }) => repository },
	/**
	 * Where Dispatch stands in a repository changed (issue 1091): an issue's
	 * worktree was made or failed, its agent did not start, or the queue, the
	 * limit, or the places taken changed (issue 1092). It carries the
	 * whole new state, as `Engine.readDispatches` answers it.
	 */
	dispatchesChanged: { audience: "window", open: asIs<DispatchState>() },
	/**
	 * The questions agents wait on with `timber crew ask` changed (issue 1235):
	 * it carries the whole list, as `Engine.readCrewQuestions` answers it. A
	 * phone hears it only while Orchestration is on at the desktop (issue 1236).
	 */
	crewQuestionsChanged: { audience: "both", open: asIs<CrewQuestion[]>() },
	/**
	 * A repository's orchestrator plan changed (issue 1238): it carries the whole view, as `Engine.readCrewPlan`
	 * answers it. A phone hears it only while Orchestration is on at the desktop (issue 1243).
	 */
	crewPlanChanged: { audience: "both", open: asIs<CrewPlanView>() },
	/** A repository's waiting follow-ups changed (issue 1239): it carries the whole list, as `Engine.readFollowUps` answers it. */
	followUpsChanged: { audience: "both", open: asIs<FollowUpList>() },
	/** A repository's stopped and switched workers changed (issue 1247): it carries the whole list, as `Engine.readWorkerLimits` answers it. */
	workerLimitsChanged: { audience: "window", open: asIs<WorkerLimitList>() },
	/** A repository's orchestrator stopped, was switched, or went (issue 1249): the view, as `Engine.readOrchestratorSwitch` answers it, with no offers unless it stopped or a switch did not finish. */
	orchestratorSwitchChanged: { audience: "window", open: asIs<OrchestratorSwitchView>() },
	/** A repository's review loops changed (issue 1245): it carries the whole list, as `Engine.readReviewLoops` answers it. */
	reviewLoopsChanged: { audience: "window", open: asIs<ReviewLoopList>() },
	/**
	 * A review decision or sync ran in a worktree (issue 1520), from the window
	 * or a phone: an open review there is read again. `login` is the account
	 * the repository's last decision named, or null before one.
	 */
	reviewChanged: { audience: "both", open: asIs<{ repository: string; worktree: string; login: string | null }>() },
	/**
	 * A repository's landing changed (issue 1537): the whole state, as
	 * `Engine.readLanding` answers it, with the repository it is for. A null
	 * landing: it was forgotten.
	 */
	landingChanged: { audience: "window", open: asIs<{ repository: string; landing: Landing | null }>() },
	/**
	 * What a Slack bot did on this machine, for its log (issue 672): who
	 * called it or was refused, by name, and whether a reply was posted or
	 * failed. Never a message's text, and no token.
	 */
	slackActivity: { audience: "window", open: asIs<SlackActivity>() },
	/** Some Slack bot of a repository lost or found Slack (issue 921): read `slackState` again. The listener gets the primary checkout. */
	slackStateChanged: { audience: "window", open: ({ repository }: { repository: string }) => repository },
	/**
	 * A Slack message called an issue-mode bot (issue 671): its socket runs in
	 * the main process on the machine holding its app's tokens, the caller was
	 * the owner or listed, and the bot was on and approved. The text becomes
	 * the issue's body (issue 673). Answer-mode calls stay in the main
	 * process. Holds no token.
	 */
	slackCall: { audience: "window", open: asIs<SlackCall>() },
	/** An entry of a watched folder was made, changed, or removed (see `Engine.watchWorktreeFolders`). */
	worktreeFolderChanged: { audience: "window", open: asIs<WorktreeFolderChange>() },
	/** News of a shown file (see `Engine.watchShownFiles`). */
	shownFileNews: { audience: "window", open: asIs<ShownFileNews>() },
	/**
	 * The chops file of a repository's main checkout may have changed:
	 * `.timber` or `.timber/chops.json` there was written, made, or removed.
	 * Heard from a watch on those two folders only, never by polling. Also
	 * told once a chop's first run was approved, as the list says which chops
	 * still ask. The listener gets the primary checkout, to list its chops again.
	 */
	chopsChanged: { audience: "both", open: ({ repository }: { repository: string }) => repository },
	/**
	 * A chop ran: its command started, or its prompt was sent or started an
	 * agent, from the window or a phone (issue 1453). The window keeps it
	 * among the repository's recent chops. Named by the primary checkout and
	 * the chop's name as listed.
	 */
	chopRan: { audience: "window", open: asIs<{ repository: string; chop: string }>() },
	/**
	 * The copy that owned the saved sessions quit, and this one took them
	 * over (issue 903): `takeSavedSessions` answers what that copy saved,
	 * once, to show as sleeping chips without changing the selection.
	 */
	savedSessionsHandedOver: { audience: "window", open: nothing },
	/**
	 * Sessions put to sleep, by the person or after a while idle (Settings,
	 * Agents), told before they close, so each chip turns into its sleeping
	 * chip at once.
	 */
	sessionsSlept: { audience: "window", open: asIs<SessionsSlept>() },
	/**
	 * Each part of what any session prints, numbered per session. Only the
	 * window hears this stream: a phone gets the parts of a session it
	 * follows another way (`subscribeTerminal`).
	 */
	terminalOutput: { audience: "window", open: asIs<TerminalOutput>() },
	/** A session started, ended, or is gone. */
	terminalChanged: { audience: "both", open: asIs<TerminalChange>() },
	/**
	 * The person clicked the desktop notification of a session, such as one
	 * for an agent that needs them: the window came forward, and the listener
	 * gets the session's id, to select its worktree and show it. The machine
	 * sends a notification when a session's status moves to Needs you, Done,
	 * Error, or crashed while its worktree is not on screen in a focused
	 * window (see `Engine.attend` and ./status-notices.ts), as
	 * `statusNotifications` and `notifyStates` choose.
	 */
	showSession: { audience: "window", open: ({ id }: { id: string }) => id },
	/**
	 * A click on a notification about a crew run (issue 1514). The listener
	 * gets the repository's path, to open its Orchestration board.
	 */
	showOrchestration: { audience: "window", open: ({ repository }: { repository: string }) => repository },
	/** A review link from the operating system waits, to take with `takeReviewLink`. */
	reviewLinkArrived: { audience: "window", open: nothing },
	/**
	 * `timber new` or `timber open`, typed in one of the app's terminals,
	 * created a worktree and handed it to the app instead of starting its
	 * agent in that terminal (see ./handoff.ts). The listener opens the
	 * worktree's session, after a Setup session when Timber left setup to the
	 * app. The handoff is a request only: the window opens a session only in a
	 * worktree it lists, and nothing named in it is run. Terminals outside the
	 * app never hand off.
	 */
	worktreeHandedOff: { audience: "window", open: asIs<WorktreeHandoff>() },
	/** Where updating the app stands, each time it changes. */
	appUpdateChanged: { audience: "window", open: asIs<AppUpdateState>() },
	/** Where turning speech into text stands, each time it changes, a download at each whole percent (issue 922). Never holds audio or words. */
	speechChanged: { audience: "window", open: asIs<SpeechStatus>() },
	/** A paired phone's Refresh or limit reset (issue 1357) had the limits read anew: ask `agentUsage` for them. */
	agentUsageChanged: { audience: "window", open: nothing },
	/** The paired phones, each time one pairs, connects, disconnects, or is removed. */
	phonesChanged: { audience: "window", open: ({ phones }: { phones: PairedPhone[] }) => phones },
	/** The phones asking to be allowed, each time that changes (issue 1224). Only the window may answer them. */
	phoneAsksChanged: { audience: "window", open: asIs<PhoneAsks>() },
	/** The problem reports paired phones sent, each time one is saved (issue 1188), the newest first. */
	phoneReportsChanged: { audience: "window", open: ({ reports }: { reports: SavedPhoneReport[] }) => reports },
	/** The phones' removals that wait or run (issue 1346), all of them, each time they change: the window draws them as its own. */
	phoneRemovalsChanged: { audience: "window", open: asIs<RemovalRow[]>() },
	/** The phone bridge's status, each time it changes without being asked, for example when the https address comes up. */
	phoneStatusChanged: { audience: "window", open: asIs<PhoneBridgeStatus>() },
} as const satisfies Record<string, EngineEvent<never, unknown>>;

export type EngineEventName = keyof typeof ENGINE_EVENTS;

/** The payload of an event as it crosses the bridge. */
export type EngineEventWire<Name extends EngineEventName> = Parameters<(typeof ENGINE_EVENTS)[Name]["open"]>[0];

/** What a listener of an event gets. */
export type EngineEventValue<Name extends EngineEventName> = ReturnType<(typeof ENGINE_EVENTS)[Name]["open"]>;

/** Each event's payload on the wire and the value its listeners get. */
export type EngineEvents = { [Name in EngineEventName]: { wire: EngineEventWire<Name>; value: EngineEventValue<Name> } };

/** The name of an event's subscription on `Engine`. */
export type EngineEventSubscriptionName<Name extends EngineEventName = EngineEventName> = `on${Capitalize<Name>}`;

/** Every event's subscription, as `Engine` has them. Each returns a function that stops listening. */
export type EngineEventSubscriptions = {
	[Name in EngineEventName as EngineEventSubscriptionName<Name>]: (listener: (value: EngineEventValue<Name>) => void) => () => void;
};

/** Tell every listener of an event. An event that carries nothing takes no value. */
export type EmitEngineEvent = <Name extends EngineEventName>(name: Name, ...value: [EngineEventValue<Name>] extends [void] ? [] : [EngineEventValue<Name>]) => void;

/** The events whose audience includes the paired phones. */
export type PhoneEngineEventName = { [Name in EngineEventName]: (typeof ENGINE_EVENTS)[Name]["audience"] extends "phones" | "both" ? Name : never }[EngineEventName];

/** Every event's name, in the map's order. */
export const ENGINE_EVENT_NAMES = Object.keys(ENGINE_EVENTS) as EngineEventName[];

export function subscriptionName<Name extends EngineEventName>(name: Name): EngineEventSubscriptionName<Name> {
	return `on${name.charAt(0).toUpperCase()}${name.slice(1)}` as EngineEventSubscriptionName<Name>;
}

/**
 * A listener set per event of the map: `emit` tells an event's listeners,
 * in the order they subscribed, and `subscriptions` holds every `on*` member
 * of `Engine`. A listener that subscribes or stops while it is told changes
 * only the next time.
 */
export function createEngineEventHub(): { emit: EmitEngineEvent; subscriptions: EngineEventSubscriptions } {
	const heard = new Map<EngineEventName, Set<(value: unknown) => void>>();
	const subscriptions: Record<string, (listener: (value: unknown) => void) => () => void> = {};
	for (const name of ENGINE_EVENT_NAMES) {
		const all = new Set<(value: unknown) => void>();
		heard.set(name, all);
		subscriptions[subscriptionName(name)] = listener => {
			all.add(listener);
			return () => void all.delete(listener);
		};
	}
	// Built from the map's keys at run time, so the casts below cannot leave an event out; the events contract suite checks each one.
	return {
		emit: (name, ...value) => {
			for (const listener of [...(heard.get(name) ?? [])]) listener(value[0]);
		},
		subscriptions: subscriptions as EngineEventSubscriptions,
	};
}
