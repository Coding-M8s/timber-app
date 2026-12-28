import { describe, expect, test } from "bun:test";
import { describeRepositoryHead } from "../src/mainview/repository-head-format";
import { describeSectionHead, rowChoiceDoneAtOnce, sectionHeaderTitle, sectionIds } from "../src/mainview/components/repository-section-parts";
import { createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};

async function startedState() {
	const store = createAppStore(createMockEngine(), () => () => {});
	store.start();
	await settle();
	return store.getState();
}

describe("a repository header's ids", () => {
	test("each description has its own id, from the base and the section's place", () => {
		expect(sectionIds("g", 2)).toEqual({ fetch: "g-fetch-2", pulls: "g-pulls-2", backups: "g-backups-2", summary: "g-summary-2" });
	});
});

describe("what a repository header shows", () => {
	test("a repository with nothing wrong has no descriptions, and can be fetched", async () => {
		const state = await startedState();
		const repository = state.repositories.find(candidate => candidate.available)!;
		const look = describeSectionHead({ state, repository, open: true, now: Date.now(), idBase: "g", index: 0, fetchAsked: false });
		expect(look.ids.fetch).toBe("g-fetch-0");
		expect(look.statuses).toEqual([]);
		expect(look.summary).toBe("");
		expect(look.fetching).toBe(false);
		expect(look.fetchLabel).not.toBe("");
		expect(look.newWorktreeLabel).toBe(`New worktree in ${repository.name}`);
		expect(look.cleanUpCount).toBeGreaterThanOrEqual(0);
	});

	test("a fetch that was asked for shows as one running, with nothing said against it", async () => {
		const state = await startedState();
		const repository = state.repositories.find(candidate => candidate.available)!;
		const look = describeSectionHead({ state, repository, open: false, now: Date.now(), idBase: "g", index: 1, fetchAsked: true });
		expect(look.fetching).toBe(true);
		expect(look.nothingToFetch).toBeNull();
	});

	test("an unavailable repository says nothing went wrong with its fetch, pull requests, or backups", async () => {
		const state = await startedState();
		const repository = { ...state.repositories[0]!, available: false };
		const look = describeSectionHead({ state, repository, open: true, now: Date.now(), idBase: "g", index: 0, fetchAsked: false });
		expect(look.fetchMarker).toBeNull();
		expect(look.pullProblem).toBeNull();
		expect(look.backupProblem).toBeNull();
		expect(look.describedBy).toBeUndefined();
	});
});

describe("the words both headers share, from the fetch status and the pull requests alone (issue 464)", () => {
	const repository = { path: "/work/a", name: "a", available: true as boolean };
	const failed = { repository: "/work/a", fetching: false, lastFetched: 1000, failure: { kind: "offline" as const, message: "no route", at: 2000 } };

	test("the sidebar's header says exactly what the shared function says", async () => {
		const state = await startedState();
		const listed = state.repositories.find(candidate => candidate.available)!;
		const fetches = { ...state.fetches, [listed.path]: { ...failed, repository: listed.path } };
		const pullRequests = { ...state.pullRequests, [listed.path]: { ok: false as const, message: "Timber is not ready." } };
		const look = describeSectionHead({ state: { ...state, fetches, pullRequests }, repository: listed, open: true, now: 3000, idBase: "g", index: 0, fetchAsked: false });
		const shared = describeRepositoryHead({ repository: listed, fetch: fetches[listed.path], pullRequests: pullRequests[listed.path], now: 3000, fetchAsked: false });
		expect(look).toMatchObject({ fetching: shared.fetching, fetchMarker: shared.fetchMarker, pullProblem: shared.pullProblem, nothingToFetch: shared.nothingToFetch, fetchLabel: shared.fetchLabel, newWorktreeLabel: shared.newWorktreeLabel });
		expect(shared.fetchMarker?.text).toBe("offline");
		expect(shared.pullProblem).not.toBeNull();
	});

	test("a fetch that runs or was asked for shows as one, and a repository whose branches track no remote says why there is nothing to fetch", () => {
		expect(describeRepositoryHead({ repository, fetch: { ...failed, fetching: true }, pullRequests: undefined, now: 3000, fetchAsked: false })).toMatchObject({ fetching: true, fetchMarker: null, nothingToFetch: null });
		expect(describeRepositoryHead({ repository, fetch: undefined, pullRequests: undefined, now: 3000, fetchAsked: true }).fetching).toBe(true);
		// The New worktree control says the same whether or not a fetch runs.
		for (const fetchAsked of [true, false]) expect(describeRepositoryHead({ repository, fetch: undefined, pullRequests: undefined, now: 3000, fetchAsked }).newWorktreeLabel).toBe(`New worktree in ${repository.name}`);
		const none = describeRepositoryHead({ repository: { ...repository, nothingToFetch: true as const }, fetch: undefined, pullRequests: undefined, now: 3000, fetchAsked: false });
		expect(none.nothingToFetch).not.toBeNull();
		expect(none.fetchLabel).toBe(none.nothingToFetch!);
	});

	test("an unavailable repository says nothing went wrong", () => {
		const head = describeRepositoryHead({ repository: { ...repository, available: false }, fetch: failed, pullRequests: { ok: false, message: "x" }, now: 3000, fetchAsked: false });
		expect(head).toMatchObject({ fetchMarker: null, pullProblem: null });
	});
});

describe("a repository header's tooltip", () => {
	test("none while its menu is open, and the move hint when it can be moved", () => {
		expect(sectionHeaderTitle("timber (/work/timber)", true, true, "Drag to move.")).toBeUndefined();
		expect(sectionHeaderTitle("timber (/work/timber)", false, false, "Drag to move.")).toBe("timber (/work/timber)");
		expect(sectionHeaderTitle("timber (/work/timber)", false, true, "Drag to move.")).toBe("timber (/work/timber). Drag to move.");
	});
});

describe("a row's menu entries that need no dialog", () => {
	const worktree = { id: "w1", path: "/r-w/x" };
	const recorded = () => {
		const calls: string[] = [];
		const store = {
			snoozeWorktree: async (id: string) => void calls.push(`snooze ${id}`),
			wakeWorktree: async (id: string) => void calls.push(`wake ${id}`),
			setPinned: (repository: string, path: string, pinned: boolean) => void calls.push(`${pinned ? "pin" : "unpin"} ${repository} ${path}`),
			setWorktreeTag: async (repository: string, path: string, tag: string) => void calls.push(`tag ${repository} ${path} ${tag}`),
			copyWorktreePath: async (repository: string, path: string) => void calls.push(`copy ${repository} ${path}`),
			showInFileManager: async (repository: string, path: string) => void calls.push(`show ${repository} ${path}`),
			openTerminalIn: (repository: string, path: string) => void calls.push(`terminal ${repository} ${path}`),
		} as unknown as Parameters<typeof rowChoiceDoneAtOnce>[0];
		return { calls, store };
	};

	test("Snooze, Wake, a tag, and the folder's entries act at once for the row's worktree", () => {
		const { calls, store } = recorded();
		for (const id of ["snooze", "wake", "tag:review", "copy-path", "show-in-file-manager", "open-terminal"]) expect(rowChoiceDoneAtOnce(store, "/r", worktree, id)).toBe(true);
		expect(calls).toEqual(["snooze w1", "wake w1", "tag /r /r-w/x review", "copy /r /r-w/x", "show /r /r-w/x", "terminal /r /r-w/x"]);
	});

	test("Pin and Unpin act at once on the row's worktree in its repository (issue 848)", () => {
		const { calls, store } = recorded();
		expect(rowChoiceDoneAtOnce(store, "/r", worktree, "pin")).toBe(true);
		expect(rowChoiceDoneAtOnce(store, "/r", worktree, "unpin")).toBe(true);
		expect(calls).toEqual(["pin /r /r-w/x", "unpin /r /r-w/x"]);
	});

	test("an entry that opens a dialog, or Tag itself, is left to the dialog", () => {
		const { calls, store } = recorded();
		for (const id of ["done", "sync:pull", "run-setup", "start-workflow", "adopt", "tag"]) expect(rowChoiceDoneAtOnce(store, "/r", worktree, id)).toBe(false);
		expect(calls).toEqual([]);
	});
});
