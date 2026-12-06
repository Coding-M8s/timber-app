import { describe, expect, test } from "bun:test";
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

	test("an entry that opens a dialog, or Tag itself, is left to the dialog", () => {
		const { calls, store } = recorded();
		for (const id of ["done", "sync:pull", "run-setup", "adopt", "tag"]) expect(rowChoiceDoneAtOnce(store, "/r", worktree, id)).toBe(false);
		expect(calls).toEqual([]);
	});
});
