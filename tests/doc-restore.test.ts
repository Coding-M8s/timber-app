import { describe, expect, test } from "bun:test";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { keptFileTarget, restoredDocs } from "../src/mainview/store/doc-restore";
import { newFileView } from "../src/mainview/store/open-file";
import { createPaneSaves } from "../src/mainview/store/pane-saves";
import type { RestoreJob } from "../src/mainview/store/restore";
import { forgetLayout } from "../src/mainview/tiling/layout-state";
import type { DocRef, PaneRef, SavedPanes } from "../src/shared/saved-panes";

// Kept file and diff tabs opened again after a restart (issue 909).

const REPOSITORY = sampleRepositories[0]!;
const FEATURE = REPOSITORY.worktrees[1]!;
const A: DocRef = { file: "src/a.ts" };
const DIFF: DocRef = { diff: { area: "unstaged", path: "src/c.ts", previousPath: null } };

const counter = () => {
	let n = 100;
	return () => `doc-${++n}`;
};
const job = (panes: RestoreJob["panes"]): RestoreJob => ({ repository: REPOSITORY.path, worktreeId: FEATURE.id, path: FEATURE.path, shown: 0, sessions: [], ...(panes ? { panes } : {}) });
const empty = { repositories: sampleRepositories, files: {}, diffs: {}, commitDiffs: {}, shownDocs: {}, shownSessions: {} };

describe("where a kept file tab opens", () => {
	test("a path in the worktree opens there, and one outside it by its complete path", () => {
		expect(keptFileTarget(FEATURE, { file: "src/a.ts" })).toEqual({ path: "src/a.ts", outside: false });
		expect(keptFileTarget(FEATURE, { file: "/etc/hosts", outside: true })).toEqual({ path: "/etc/hosts", outside: true });
	});

	test("a path that does not lead where it was kept as leading opens no tab", () => {
		expect(keptFileTarget(FEATURE, { file: "../other/secret.txt" })).toBeNull();
		expect(keptFileTarget(FEATURE, { file: "/etc/hosts" })).toBeNull();
		expect(keptFileTarget(FEATURE, { file: "relative/again.txt", outside: true })).toBeNull();
	});
});

describe("the kept tabs of a saved worktree, opened", () => {
	test("each file and diff tab opens as a kept tab of its own, in the layout's order, and the one that showed shows", () => {
		const restored = restoredDocs([job({ tree: { tabs: [0, A, DIFF], active: DIFF }, shownDoc: DIFF })], empty, counter());
		expect(Object.values(restored.patch.files!).map(view => [view.id, view.path, view.preview, view.draft])).toEqual([["doc-101", "src/a.ts", false, null]]);
		expect(Object.values(restored.patch.diffs!)).toEqual([{ id: "doc-102", worktree: FEATURE.id, file: { area: "unstaged", path: "src/c.ts", previousPath: null }, preview: false }]);
		expect(restored.patch.shownDocs).toEqual({ [FEATURE.id]: "doc-102" });
		expect(restored.idOf(FEATURE.id, A)).toBe("doc-101");
		expect(restored.opened).toEqual(["doc-101"]);
	});

	test("a file tab that does not open leaves no tab, and its pane slot stays empty", () => {
		const restored = restoredDocs([job({ tree: { tabs: [{ file: "../out.txt" }], active: { file: "../out.txt" } }, shownDoc: { file: "../out.txt" } })], empty, counter());
		expect(restored.patch.files).toEqual({});
		expect(restored.patch.shownDocs).toEqual({});
		expect(restored.idOf(FEATURE.id, { file: "../out.txt" })).toBeNull();
	});

	test("a tab open already, as after a hand-over, is that tab and not a second one", () => {
		const open = newFileView({ id: "doc-1", worktree: FEATURE.id, preview: false, repository: REPOSITORY.path, worktreePath: FEATURE.path, path: "src/a.ts", wanted: "src/a.ts", outside: false, place: null });
		const restored = restoredDocs([job({ tree: { tabs: [A], active: A } })], { ...empty, files: { "doc-1": open } }, counter());
		expect(Object.keys(restored.patch.files!)).toEqual(["doc-1"]);
		expect(restored.idOf(FEATURE.id, A)).toBe("doc-1");
		expect(restored.opened).toEqual([]);
	});

	test("a worktree whose tab the person already chose keeps showing it", () => {
		const restored = restoredDocs([job({ tree: { tabs: [A], active: A }, shownDoc: A })], { ...empty, shownSessions: { [FEATURE.id]: "session-1" } }, counter());
		expect(restored.patch.shownDocs).toEqual({});
	});

	test("a worktree that is not listed opens nothing", () => {
		const restored = restoredDocs([{ ...job({ tree: { tabs: [A], active: A } }), worktreeId: "gone" }], empty, counter());
		expect(restored.patch.files).toEqual({});
	});
});

describe("a saved worktree whose kept tabs did not come back", () => {
	test("is reported with no layout, so the save forgets it", async () => {
		forgetLayout(FEATURE.id);
		const reports: [string, SavedPanes<PaneRef> | null][] = [];
		const tasks: (() => void)[] = [];
		const saves = createPaneSaves({
			engine: { reportPanes: async (worktree, panes) => void reports.push([worktree, panes]) },
			state: () => ({ terminals: [], savedChips: [], settledChips: [], shownSessions: {}, files: {}, diffs: {}, commitDiffs: {}, shownDocs: {} }),
			schedule: task => (tasks.push(task), () => undefined),
		});
		saves.restore([job({ tree: { tabs: [{ file: "../out.txt" }], active: { file: "../out.txt" } } })], () => null);
		for (const task of tasks.splice(0)) task();
		expect(reports).toEqual([[FEATURE.id, null]]);
	});
});
