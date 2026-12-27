import { Electroview } from "electrobun/view";
import type { Engine } from "../../shared/engine";
import type { AppRPC, EngineRequestName } from "../../shared/rpc";
import type { QuitRequest } from "../../shared/terminal";
import { desktopEvents } from "./desktop-events";
import { engineRequests, type SendRequest } from "./desktop-requests";
import { askedPick } from "./pick-asked";
import type { PickArenaRequest, PickArenaResult } from "../../shared/arenas";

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
	const quitRequests = listeners<QuitRequest>();
	const pickAsks = new Set<(request: PickArenaRequest) => Promise<PickArenaResult>>();
	const events = desktopEvents();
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
				// A phone asked to keep an attempt: the store's own pick answers, so the winner's sessions sleep and wake as for a pick made here. Without it nothing ran.
				askPick: request => askedPick(pickAsks, request),
			},
			messages: events.messages,
		},
	});
	new Electroview({ rpc });
	// Electrobun's request map holds every request of `AppRPC` by name; this sends one by its name.
	const bridge = rpc.request as unknown as Record<EngineRequestName, (params: unknown[], options?: { maxRequestTime: number }) => Promise<unknown>>;
	const send: SendRequest = (name, args, options) => bridge[name](args, options);
	return engineRequests(requests => ({
		...events.subscriptions,
		// Never fails in the main process; a timeout here names no parent either.
		agentWorktreeParents: repository => requests.agentWorktreeParents(repository).catch(() => ({})),
		attend: attention => rpc.send.attend(attention),
		windowReady: () => rpc.send.windowReady({}),
		reportUnsavedFiles: (count, worktrees) => rpc.send.unsavedFiles({ count, worktrees: [...worktrees] }),
		reportRemovals: rows => rpc.send.removing({ rows: [...rows] }),
		forcePushSeen: seen => rpc.send.forcePushSeen(seen),
		statusSeen: seen => rpc.send.statusSeen(seen),
		reviewSeen: seen => rpc.send.reviewSeen(seen),
		stopWorktreeTextSearch: () => rpc.send.stopWorktreeTextSearch({}),
		watchWorktreeFolders: folders => rpc.send.watchWorktreeFolders({ folders }),
		watchShownFiles: watch => rpc.send.watchShownFiles(watch),
		drawnTerminal: (id, seq) => rpc.send.terminalDrawn({ id, seq }),
		writeTerminal: (id, data) => rpc.send.writeTerminal({ id, data }),
		resizeTerminal: (id, cols, rows) => rpc.send.resizeTerminal({ id, cols, rows }),
		onQuitRequested: quitRequests.add,
		onPickAsked: listener => {
			pickAsks.add(listener);
			return () => void pickAsks.delete(listener);
		},
	}), send);
}
