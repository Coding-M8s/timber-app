import { describe, expect, test } from "bun:test";
import { describeSectionHead, sectionHeaderTitle, sectionIds } from "../src/mainview/components/repository-section-parts";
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
