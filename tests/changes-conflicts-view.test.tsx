import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { CONFLICT_NOT_SENT } from "../src/mainview/changes-format";
import { focusAfterConflict } from "../src/mainview/components/ChangesConflicts";
import { runSheet } from "../src/mainview/components/ConflictDialog";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { conflictedSample } from "../src/mainview/engine/mock-file-changes";
import { createAppStore } from "../src/mainview/store/store";
import { finishSheet, resolveSheet } from "../src/shared/conflict-sheets";

/*
 * The conflict actions of the window's Changes view (issue 1416) without a
 * browser: what the view draws, and what the dialog says for each way an
 * action ends. ./changes-conflicts-browser.test.ts presses the buttons.
 */

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const REPOSITORY = sampleRepositories[0]!.path;
const FEATURE = sampleRepositories[0]!.worktrees[1]!;
const PLACE = { repository: REPOSITORY, worktree: FEATURE.path };

async function started(conflicts: string[]) {
	const engine = createMockEngine();
	engine.setOperation(FEATURE.path, "merge");
	engine.setFileChanges(FEATURE.path, conflicts.map(conflictedSample));
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(FEATURE.id);
	store.showSidePanel("changes");
	await store.readChanges(REPOSITORY, FEATURE.id);
	return { engine, store, render: () => renderToStaticMarkup(<App store={store} />) };
}

describe("conflicts in the Changes view", () => {
	test("a conflicted file has Ours and Theirs with their commands, and no Continue yet", async () => {
		const { render } = await started(["src/rates.ts"]);
		const markup = render();
		expect(markup).toContain("Ours is this branch. Theirs is the branch being merged in.");
		expect(markup).toContain(`title="Runs git checkout --ours -- src/rates.ts, then git add -- src/rates.ts" aria-label="Keep ours in src/rates.ts"`);
		expect(markup).toContain("A merge is in progress, with 1 file in conflict.");
		expect(markup).not.toContain("continue-operation");
	});

	test("with no file in conflict, Continue and Abort show their commands", async () => {
		const { render } = await started([]);
		const markup = render();
		expect(markup).toContain(`data-action="continue-operation" title="Runs git merge --continue"`);
		expect(markup).toContain(`data-action="abort-operation" title="Runs git merge --abort"`);
	});
});

describe("what the conflict dialog says once confirmed", () => {
	const side = resolveSheet(PLACE, "merge", { area: "conflicted", kind: "conflicted", path: "src/rates.ts", previousPath: null, added: null, removed: null, version: "", conflict: { ours: true, theirs: true, submodule: false } }, "ours");
	const abort = finishSheet(PLACE, "merge", "abort");
	const answering = (answer: unknown) => ({ resolveConflict: async () => answer as never, finishOperation: async () => answer as never });

	test("a toast when it worked", async () => {
		expect(await runSheet(answering({ outcome: "written", command: "" }), side)).toEqual({ ok: true, toast: "Kept ours in src/rates.ts." });
		expect(await runSheet(answering({ outcome: "finished", command: "" }), abort)).toEqual({ ok: true, toast: "The merge is aborted." });
		expect(await runSheet(answering({ outcome: "stopped", command: "", conflicts: 2, message: "" }), abort))
			.toEqual({ ok: true, toast: "The merge went on and stopped again, with 2 files in conflict." });
	});

	test("Git's message when it did not, with the command only if it ran", async () => {
		for (const sheet of [side, abort]) {
			expect(await runSheet(answering({ outcome: "refused", message: "changed" }), sheet)).toEqual({ ok: false, failure: { command: null, diagnostic: "changed", output: null } });
			expect(await runSheet(answering({ outcome: "failed", command: "git x", message: "no" }), sheet)).toEqual({ ok: false, failure: { command: "git x", diagnostic: "no", output: null } });
			expect(await runSheet(answering(null), sheet)).toEqual({ ok: false, failure: { command: null, diagnostic: CONFLICT_NOT_SENT, output: null } });
		}
	});
});

describe("where the keyboard goes when a conflict action took its button", () => {
	/** Which of the tab stop, Continue, and the panel got the keyboard, with these in the page. */
	const focused = (present: string[], lost = true) => {
		const got: string[] = [];
		const element = (name: string) => (present.includes(name) ? { focus: () => void got.push(name) } : null);
		const body = {};
		const panel = { querySelector: (selector: string) => element(selector.startsWith(".change-file") ? "file" : "continue") };
		focusAfterConflict(panel as never, { body, activeElement: lost ? body : {}, getElementById: () => element("panel") });
		return got;
	};

	test("the list's tab stop, else Continue, else the panel, and nowhere while something has it", () => {
		expect(focused(["file", "continue", "panel"])).toEqual(["file"]);
		expect(focused(["continue", "panel"])).toEqual(["continue"]);
		expect(focused(["panel"])).toEqual(["panel"]);
		expect(focused([])).toEqual([]);
		expect(focused(["file"], false)).toEqual([]);
	});
});
