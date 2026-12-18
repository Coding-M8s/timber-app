import type { SessionsSlept } from "../../shared/sleep";
import type { WorktreeHandoff } from "../../shared/handoff";
import { Electroview } from "electrobun/view";
import type { Engine } from "../../shared/engine";
import type { AppUpdateState } from "../../shared/app-update";
import type { RepositoryFetch } from "../../shared/git-fetch";
import type { PairedPhone, PhoneBridgeStatus } from "../../shared/phone/settings";
import type { AppRPC, EngineRequestName } from "../../shared/rpc";
import { engineRequests, type SendRequest } from "./desktop-requests";
import type { SidebarState } from "../../shared/sidebar-state";
import type { SlackActivity } from "../../shared/slack";
import type { SlackCall } from "../../shared/slack-events";
import type { QuitRequest, TerminalChange, TerminalOutput } from "../../shared/terminal";
import type { WorktreeFolderChange } from "../../shared/worktree-folders";
import type { ShownFileNews } from "../../shared/shown-files";

/** A set of listeners, and the function that adds one and returns how to take it away. */
function listeners<Value>() {
	const all = new Set<(value: Value) => void>();
	return {
		call: (value: Value) => {
			for (const listener of [...all]) listener(value);
		},
		size: () => all.size,
		add: (listener: (value: Value) => void) => {
			all.add(listener);
			return () => void all.delete(listener);
		},
	};
}

/** The real engine: every call crosses the typed bridge to the Bun main process. */
export function createDesktopEngine(): Engine {
	const changes = listeners<string>();
	const terminalOutput = listeners<TerminalOutput>();
	const terminalChanges = listeners<TerminalChange>();
	const quitRequests = listeners<QuitRequest>();
	const sleeps = listeners<SessionsSlept>();
	const handedOver = listeners<void>();
	const fetches = listeners<RepositoryFetch>();
	const sidebarChanges = listeners<SidebarState>();
	const pullRequestChanges = listeners<string>();
	const timberChanges = listeners<void>();
	const appUpdates = listeners<AppUpdateState>();
	const phoneChanges = listeners<PairedPhone[]>();
	const phoneStatusChanges = listeners<PhoneBridgeStatus>();
	const shownSessions = listeners<string>();
	const handoffs = listeners<WorktreeHandoff>();
	const reviewLinks = listeners<void>();
	const chopChanges = listeners<string>();
	const folderChanges = listeners<WorktreeFolderChange>();
	const shownFileNews = listeners<ShownFileNews>();
	const slackCalls = listeners<SlackCall>();
	const slackActivities = listeners<SlackActivity>();
	const slackStateChanges = listeners<string>();
	const rpc = Electroview.defineRPC<AppRPC>({
		maxRequestTime: 15_000,
		handlers: {
			requests: {
				// The question shows only when the interface listens. Without it, nobody can be asked, and the app quits.
				askQuit: request => {
					if (quitRequests.size() === 0) return false;
					quitRequests.call(request);
					return true;
				},
			},
			messages: {
				repositoryChanged: ({ path }) => changes.call(path),
				chopsChanged: ({ repository }) => chopChanges.call(repository),
				worktreeFolderChanged: change => folderChanges.call(change),
				shownFileNews: news => shownFileNews.call(news),
				terminalOutput: output => terminalOutput.call(output),
				terminalChanged: change => terminalChanges.call(change),
				sessionsSlept: slept => sleeps.call(slept),
				savedSessionsHandedOver: () => handedOver.call(),
				showSession: ({ id }) => shownSessions.call(id),
				worktreeHandedOff: handoff => handoffs.call(handoff),
				fetchChanged: status => fetches.call(status),
				sidebarChanged: state => sidebarChanges.call(state),
				pullRequestsChanged: ({ repository }) => pullRequestChanges.call(repository),
				timberChanged: () => timberChanges.call(),
				reviewLinkArrived: () => reviewLinks.call(),
				appUpdateChanged: state => appUpdates.call(state),
				phonesChanged: ({ phones }) => phoneChanges.call(phones),
				phoneStatusChanged: status => phoneStatusChanges.call(status),
				slackCall: call => slackCalls.call(call),
				slackActivity: activity => slackActivities.call(activity),
				slackStateChanged: ({ repository }) => slackStateChanges.call(repository),
			},
		},
	});
	new Electroview({ rpc });
	// Electrobun's request map holds every request of `AppRPC` by name; this sends one by its name.
	const bridge = rpc.request as unknown as Record<EngineRequestName, (params: unknown[], options?: { maxRequestTime: number }) => Promise<unknown>>;
	const send: SendRequest = (name, args, options) => bridge[name](args, options);
	return engineRequests(requests => ({
		// Never fails in the main process; a timeout here names no parent either.
		agentWorktreeParents: repository => requests.agentWorktreeParents(repository).catch(() => ({})),
		onTimberChanged: timberChanges.add,
		onReviewLinkArrived: reviewLinks.add,
		onRepositoryChanged: changes.add,
		attend: attention => rpc.send.attend(attention),
		windowReady: () => rpc.send.windowReady({}),
		reportUnsavedFiles: count => rpc.send.unsavedFiles({ count }),
		onFetchChanged: fetches.add,
		onSidebarChanged: sidebarChanges.add,
		onPullRequestsChanged: pullRequestChanges.add,
		forcePushSeen: seen => rpc.send.forcePushSeen(seen),
		statusSeen: seen => rpc.send.statusSeen(seen),
		reviewSeen: seen => rpc.send.reviewSeen(seen),
		onSlackCall: slackCalls.add,
		onSlackActivity: slackActivities.add,
		onSlackStateChanged: slackStateChanges.add,
		stopWorktreeTextSearch: () => rpc.send.stopWorktreeTextSearch({}),
		watchWorktreeFolders: folders => rpc.send.watchWorktreeFolders({ folders }),
		onWorktreeFolderChanged: folderChanges.add,
		watchShownFiles: watch => rpc.send.watchShownFiles(watch),
		onShownFileNews: shownFileNews.add,
		onChopsChanged: chopChanges.add,
		onSessionsSlept: sleeps.add,
		onSavedSessionsHandedOver: handedOver.add,
		drawnTerminal: (id, seq) => rpc.send.terminalDrawn({ id, seq }),
		writeTerminal: (id, data) => rpc.send.writeTerminal({ id, data }),
		resizeTerminal: (id, cols, rows) => rpc.send.resizeTerminal({ id, cols, rows }),
		onTerminalOutput: terminalOutput.add,
		onTerminalChanged: terminalChanges.add,
		onShowSession: shownSessions.add,
		onWorktreeHandedOff: handoffs.add,
		onQuitRequested: quitRequests.add,
		onAppUpdateChanged: appUpdates.add,
		onPhonesChanged: phoneChanges.add,
		onPhoneStatusChanged: phoneStatusChanges.add,
	}), send);
}
