import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { AREA_TITLES, describeFileArea, fileIndexAction, groupIndexAction, groupIndexWrite, listStageAll, firstEntry } from "../src/mainview/changes-format";
import { diffTabLabel, diffTabTitle } from "../src/mainview/changes-panel-format";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { type MockFileChange, answerMockIndexWrite, sampleNewFilePatch, samplePatch } from "../src/mainview/engine/mock-file-changes";
import { createAppStore } from "../src/mainview/store/store";
import type { FileChange } from "../src/shared/file-changes";
import { indexCommand } from "../src/shared/index-writes";
import { defaultLayout } from "../src/shared/layout";
import { diffShows, diffTabOf } from "./support/doc-tabs";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const FEATURE = sampleRepositories[0]!.worktrees[1]!;

const change = (area: FileChange["area"], kind: FileChange["kind"], path: string, previousPath: string | null = null): FileChange =>
	({ area, kind, path, previousPath, added: null, removed: null, version: "" });
const mock = (file: FileChange): MockFileChange => ({ change: file, patch: file.kind === "untracked" || file.kind === "added" ? sampleNewFilePatch(file.path) : samplePatch(file.path) });
const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const listed = (store: ReturnType<typeof createAppStore>) => (store.getState().changes?.files ?? []).map(file => `${file.area} ${file.kind} ${file.path}`);

const FILES = [
	change("conflicted", "conflicted", "src/rates.ts"),
	change("staged", "modified", "src/rules.ts"),
	change("staged", "renamed", "src/brackets.ts", "src/bands.ts"),
	change("unstaged", "modified", "src/rules.ts"),
	change("unstaged", "modified", "src/total.ts"),
	change("unstaged", "deleted", "docs/old.md"),
	change("untracked", "untracked", "notes/todo.md"),
];

/** The feature worktree selected with the Changes view shown, comparing `compare`. */
async function started(compare: "uncommitted" | "base" = "uncommitted") {
	const engine = createMockEngine();
	await engine.saveLayout({ ...defaultLayout(), ...(compare === "base" ? { baseChanges: [FEATURE.id] } : {}) });
	engine.setFileChanges(FEATURE.path, FILES.map(mock));
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(FEATURE.id);
	store.showSidePanel("changes");
	await store.readChanges(TIMBER, FEATURE.id);
	return { engine, store };
}

const file = (store: ReturnType<typeof createAppStore>, area: FileChange["area"], path: string) =>
	store.getState().changes!.files!.find(candidate => candidate.area === area && candidate.path === path)!;

describe("the words of Stage and Unstage", () => {
	test("a file says Stage, Unstage, or Mark resolved, and a group the same for all; Base's Changed has none", () => {
		expect(fileIndexAction({ area: "unstaged", path: "a.ts" })).toEqual({ action: "stage", label: "Stage" });
		expect(fileIndexAction({ area: "untracked", path: "a.ts" })).toEqual({ action: "stage", label: "Stage" });
		expect(fileIndexAction({ area: "conflicted", path: "a.ts" })).toEqual({ action: "stage", label: "Mark resolved" });
		expect(fileIndexAction({ area: "staged", path: "a.ts" })).toEqual({ action: "unstage", label: "Unstage" });
		expect(fileIndexAction({ area: "base", path: "a.ts" })).toBeNull();
		expect(groupIndexAction("conflicted")?.label).toBe("Mark all resolved");
		expect(groupIndexAction("untracked")?.label).toBe("Stage all");
		expect(groupIndexAction("staged")?.label).toBe("Unstage all");
		expect(groupIndexAction("base")).toBeNull();
	});

	test("the list's Stage all takes every file of Unstaged and Untracked, in the list's order, and never a conflict", () => {
		// Untracked first in, but listed after Unstaged, as the groups show.
		const picked = listStageAll([FILES[6]!, ...FILES.slice(0, 6)]);
		expect(picked?.files.map(candidate => `${candidate.area} ${candidate.path}`)).toEqual([
			"unstaged src/rules.ts", "unstaged src/total.ts", "unstaged docs/old.md", "untracked notes/todo.md",
		]);
		expect(picked?.label).toBe("Stage all: 4 files");
		expect(listStageAll([change("untracked", "untracked", "a.md")])?.label).toBe("Stage all: 1 file");
		expect(listStageAll(FILES.filter(candidate => candidate.area === "staged" || candidate.area === "conflicted"))).toBeNull();
		expect(listStageAll([])).toBeNull();
	});

	test("after a write the keyboard finds the file by path, first in the list's order", () => {
		const after = [change("staged", "added", "a.ts"), change("unstaged", "modified", "b.ts"), change("staged", "modified", "b.ts")];
		expect(firstEntry(after, "b.ts")).toEqual(change("staged", "modified", "b.ts"));
		expect(firstEntry(after, "gone.ts")).toBeUndefined();
	});
});

describe("a nested repository in the list (issue 1586)", () => {
	const NESTED = change("untracked", "untracked", "vendor/old-clone/");

	/** The feature worktree with FILES and a nested repository, Changes shown. */
	async function withNested() {
		const engine = createMockEngine();
		await engine.saveLayout(defaultLayout());
		engine.setFileChanges(FEATURE.path, [...FILES, NESTED].map(mock));
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		store.select(FEATURE.id);
		store.showSidePanel("changes");
		await store.readChanges(TIMBER, FEATURE.id);
		return { engine, store };
	}

	test("has no Stage, and the group's and the list's Stage all leave it out", () => {
		expect(fileIndexAction(NESTED)).toBeNull();
		expect(describeFileArea(NESTED)).toBe("Nested repository");
		expect(groupIndexWrite("untracked", [FILES[6]!, NESTED])?.files).toEqual([FILES[6]!]);
		expect(groupIndexWrite("untracked", [NESTED])).toBeNull();
		expect(listStageAll([...FILES, NESTED])?.label).toBe("Stage all: 4 files");
		expect(listStageAll([NESTED])).toBeNull();
	});

	test("its row is a folder named without the slash, says what it is, and has no Stage or Discard", async () => {
		const { store } = await withNested();
		const markup = render(store);
		expect(markup).toContain(`aria-label="vendor/old-clone, Nested repository, Untracked"`);
		expect(markup).toContain(`title="vendor/old-clone is a Git checkout of its own inside this worktree, such as a clone or another worktree. Staging it would add it as a gitlink, not its files, so it is not staged from here."`);
		expect(markup).toContain(`<span class="change-file-name">old-clone</span><span class="change-file-folder">vendor</span><span class="change-counts change-nested" aria-hidden="true">Nested repository</span>`);
		expect(markup).not.toContain("vendor/old-clone/\"");
		expect(markup).not.toContain(`aria-label="Stage vendor/old-clone/"`);
		expect(markup).not.toContain(`aria-label="Discard vendor/old-clone/"`);
		// The group and the list each stage the one new file, never the folder.
		expect(markup).toContain(`title="Runs git add -- notes/todo.md" aria-label="Stage all: 1 file in Untracked"`);
		expect(markup).toContain(`title="Runs git add -- src/rules.ts src/total.ts docs/old.md notes/todo.md" aria-label="Stage all: 4 files"`);
	});

	test("the store will not stage it, and the engine refuses it with the reason, never as a path outside the worktree", async () => {
		const { engine, store } = await withNested();
		const listedNested = file(store, "untracked", NESTED.path);
		expect(await store.writeIndex("stage", [listedNested])).toBeNull();
		const answer = await engine.stageFiles({ repository: TIMBER, worktree: FEATURE.path, files: [NESTED], shown: ["add", "--", NESTED.path] });
		expect(answer).toEqual({ outcome: "refused", message: "vendor/old-clone is a Git checkout of its own inside this worktree, such as a clone or another worktree. Staging it would add it as a gitlink, not its files, so it is not staged from here. Nothing was staged." });
		expect(engine.indexWrites()).toEqual([]);
	});

	test("opening it shows what it is in place of a diff", async () => {
		const { engine, store } = await withNested();
		const answer = await engine.readFileDiff({ repository: TIMBER, worktree: FEATURE.path, compare: "uncommitted", file: NESTED });
		expect(answer).toEqual({ outcome: "failed", message: "vendor/old-clone is a Git checkout of its own inside this worktree, such as a clone or another worktree. It has no diff here: open it on its own to see its changes." });
		await store.selectChangedFile(file(store, "untracked", NESTED.path));
		await settle();
		const markup = render(store);
		expect(markup).toContain(`<p class="empty-title">Nested repository</p>`);
		expect(markup).not.toContain("Could not show the changes");
		expect(markup).not.toContain("is not a path inside the worktree");
		// Its tab names the folder without the slash, and has no View file or Open in editor, which take a file.
		const title = markup.slice(markup.indexOf(`class="diff-title"`), markup.indexOf("diff-close"));
		expect(title).toContain(`<span class="diff-path" title="vendor/old-clone">vendor/old-clone</span>`);
		expect(title).toContain("diff-actions");
		expect(title).not.toContain("View file");
		expect(title).not.toContain("diff-editor");
		expect(title).not.toContain("change-counts");
		// Its tab's chip is the folder's name, and its tooltip the folder, without the slash.
		expect(diffTabLabel(NESTED)).toBe("old-clone");
		expect(diffTabTitle(NESTED)).toBe("Diff of vendor/old-clone");
		expect(markup).toContain(`title="Close the diff of vendor/old-clone"`);
	});
});

describe("staging and unstaging from the Changes view", () => {
	test("each row and group of Uncommitted has its button, with the command it runs as its tooltip", async () => {
		const { store } = await started();
		const markup = render(store);
		expect(markup).toContain(`title="Runs git add -- src/rates.ts" aria-label="Mark resolved src/rates.ts"`);
		expect(markup).toContain(`title="Runs git add -- src/total.ts" aria-label="Stage src/total.ts"`);
		expect(markup).toContain(`title="Runs git restore --staged -- src/bands.ts src/brackets.ts" aria-label="Unstage src/brackets.ts"`);
		expect(markup).toContain(`title="Runs git add -- src/rules.ts src/total.ts docs/old.md" aria-label="Stage all: 3 files in Unstaged"`);
		expect(markup).toContain(`aria-label="Mark all resolved: 1 file in Merge conflicts"`);
		expect(markup).toContain(`aria-label="Unstage all: 2 files in Staged"`);
		expect(markup).toContain(`aria-label="Stage all: 1 file in Untracked"`);
		expect(markup).toMatch(/class="change-file[^"]*"[^>]*aria-keyshortcuts="Space Shift\+F10 ContextMenu"/);
	});

	test("Base mode is review only: no write buttons and no Space", async () => {
		const { store } = await started("base");
		expect(store.getState().changes?.compared).toBe("base");
		const markup = render(store);
		expect(markup).toContain("change-file");
		expect(markup).not.toContain("change-file-action");
		expect(markup).not.toContain("change-group-action");
		expect(markup).not.toContain("changes-stage-all");
		expect(markup).not.toMatch(/class="change-file[^"]*"[^>]*aria-keyshortcuts/);
		// And the store refuses to write from it.
		expect(await store.writeIndex("stage", [file(store, "untracked", "notes/todo.md")])).toBeNull();
	});

	test("the list's Stage all sits in the bar with the counts, its tooltip the command and its label the count", async () => {
		const { store } = await started();
		const markup = render(store);
		const all = `class="text-button changes-stage-all" title="Runs git add -- src/rules.ts src/total.ts docs/old.md notes/todo.md" aria-label="Stage all: 4 files"`;
		expect(markup).toContain(all);
		expect(markup.indexOf("changes-bar")).toBeLessThan(markup.indexOf(all));
		expect(markup.indexOf(all)).toBeLessThan(markup.indexOf("change-groups"));
	});

	test("the list's Stage all follows the filter, and hides when no shown file is unstaged or untracked", async () => {
		const { store } = await started();
		store.setChangesFilter(FEATURE.id, "todo");
		expect(render(store)).toContain(`title="Runs git add -- notes/todo.md" aria-label="Stage all: 1 file"`);
		store.setChangesFilter(FEATURE.id, "rates");
		expect(render(store)).not.toContain("changes-stage-all");
	});

	test("one press of the list's Stage all stages Unstaged and Untracked in one git add, and leaves the conflict", async () => {
		const { engine, store } = await started();
		const pending = store.writeIndex("stage", listStageAll(store.getState().changes!.files!)!.files);
		// It waits while the write runs, as the group buttons do.
		expect(render(store)).toMatch(/class="text-button changes-stage-all"[^>]*aria-disabled="true"/);
		expect((await pending)?.outcome).toBe("written");
		expect(engine.indexWrites()).toEqual([{ worktree: FEATURE.path, command: "git add -- src/rules.ts src/total.ts docs/old.md notes/todo.md" }]);
		expect(listed(store).filter(line => line.startsWith("unstaged") || line.startsWith("untracked"))).toEqual([]);
		expect(listed(store)).toEqual(expect.arrayContaining(["conflicted conflicted src/rates.ts", "staged modified src/total.ts", "staged added notes/todo.md", "staged deleted docs/old.md"]));
		const markup = render(store);
		expect(markup).not.toContain("changes-stage-all");
		expect(markup).not.toMatch(/aria-disabled="true"[^>]*>Stage all/);
	});

	test("a failure of the list's Stage all shows Could not stage and moves nothing", async () => {
		const { engine, store } = await started();
		const before = listed(store);
		engine.failIndexWrites("fatal: Unable to create '/work/.git/index.lock': File exists.");
		const result = await store.writeIndex("stage", listStageAll(store.getState().changes!.files!)!.files);
		expect(result).toEqual({ outcome: "failed", command: "git add -- src/rules.ts src/total.ts docs/old.md notes/todo.md", message: "fatal: Unable to create '/work/.git/index.lock': File exists." });
		expect(listed(store)).toEqual(before);
		const markup = render(store);
		expect(markup).toContain("Could not stage");
		expect(markup).toContain(`aria-label="Stage all: 4 files"`);
	});

	test("stages a file, which reads the list again with it in Staged", async () => {
		const { engine, store } = await started();
		const result = await store.writeIndex("stage", [file(store, "unstaged", "src/total.ts")]);
		expect(result).toEqual({ outcome: "written", command: "git add -- src/total.ts" });
		expect(listed(store)).toContain("staged modified src/total.ts");
		expect(listed(store)).not.toContain("unstaged modified src/total.ts");
		expect(engine.indexWrites()).toEqual([{ worktree: FEATURE.path, command: "git add -- src/total.ts" }]);
		expect(store.getState().changes?.writing).toBe(false);
	});

	test("stages a whole group, and unstages one, a rename coming back as a deletion and a new file", async () => {
		const { store } = await started();
		await store.writeIndex("stage", store.getState().changes!.files!.filter(candidate => candidate.area === "untracked"));
		expect(listed(store)).toContain("staged added notes/todo.md");
		await store.writeIndex("unstage", store.getState().changes!.files!.filter(candidate => candidate.area === "staged"));
		expect(listed(store).filter(line => line.startsWith("staged"))).toEqual([]);
		expect(listed(store)).toEqual(expect.arrayContaining(["unstaged deleted src/bands.ts", "untracked untracked src/brackets.ts", "untracked untracked notes/todo.md", "unstaged modified src/rules.ts"]));
	});

	test("Mark resolved moves a conflicted file out of Merge conflicts", async () => {
		const { store } = await started();
		await store.writeIndex("stage", [file(store, "conflicted", "src/rates.ts")]);
		expect(listed(store).filter(line => line.startsWith("conflicted"))).toEqual([]);
		expect(listed(store)).toContain("staged modified src/rates.ts");
		expect(render(store)).not.toContain("Merge conflicts");
	});

	test("a failure shows Git's message and the command, and changes nothing; the next write that works clears it", async () => {
		const { engine, store } = await started();
		const before = listed(store);
		engine.failIndexWrites("fatal: Unable to create '/work/.git/index.lock': File exists.");
		const result = await store.writeIndex("stage", [file(store, "unstaged", "src/total.ts")]);
		expect(result).toEqual({ outcome: "failed", command: "git add -- src/total.ts", message: "fatal: Unable to create '/work/.git/index.lock': File exists." });
		expect(listed(store)).toEqual(before);
		expect(store.getState().changes?.writeProblem).toEqual({ action: "stage", command: "git add -- src/total.ts", message: "fatal: Unable to create '/work/.git/index.lock': File exists." });
		const markup = render(store);
		expect(markup).toContain("Could not stage");
		expect(markup).toContain("index.lock&#x27;: File exists.");
		engine.failIndexWrites(null);
		await store.writeIndex("stage", [file(store, "unstaged", "src/total.ts")]);
		expect(store.getState().changes?.writeProblem).toBeNull();
	});

	test("every Stage, Unstage, and Mark resolved button sends the command its tooltip shows", async () => {
		const unescape = (text: string) => text.replaceAll("&quot;", '"').replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
		const buttons = [...render((await started()).store).matchAll(/title="Runs ([^"]*)" aria-label="((?:Stage|Unstage|Mark resolved|Stage all|Unstage all|Mark all resolved)[: ][^"]*)"/g)];
		expect(buttons.length).toBe(FILES.length + 5);
		for (const [, shown, aria] of buttons) {
			const { engine, store } = await started();
			const listedFiles = store.getState().changes!.files!;
			if (/^Stage all: \d+ files?$/.test(aria!)) {
				expect((await store.writeIndex("stage", listStageAll(listedFiles)!.files))?.outcome).toBe("written");
				expect(engine.indexWrites().map(write => write.command)).toEqual([unescape(shown!)]);
				continue;
			}
			const group = /^(.*): \d+ files? in (.*)$/.exec(aria!);
			const label = group?.[1] ?? ["Mark resolved", "Unstage", "Stage"].find(word => aria!.startsWith(`${word} `))!;
			const action = label.startsWith("Unstage") ? "unstage" : "stage";
			const files = group
				? listedFiles.filter(candidate => AREA_TITLES[candidate.area] === group[2])
				: listedFiles.filter(candidate => aria === `${label} ${candidate.path}` && fileIndexAction(candidate)?.label === label);
			expect(files.length).toBeGreaterThan(0);
			expect((await store.writeIndex(action, files))?.outcome).toBe("written");
			expect(engine.indexWrites().map(write => write.command)).toEqual([unescape(shown!)]);
		}
	});

	test("the store writes only files listed in a group that takes the action", async () => {
		const { engine, store } = await started();
		expect(await store.writeIndex("stage", [change("unstaged", "modified", "not/listed.ts")])).toBeNull();
		expect(await store.writeIndex("unstage", [file(store, "unstaged", "src/total.ts")])).toBeNull();
		expect(await store.writeIndex("stage", [])).toBeNull();
		expect(engine.indexWrites()).toEqual([]);
	});

	test("the mock refuses a path not in its list, and a command other than the one shown, as the main process does", () => {
		const all = FILES.map(mock);
		const missing = [change("unstaged", "modified", "nowhere.ts")];
		expect(answerMockIndexWrite(all, "stage", { repository: TIMBER, worktree: FEATURE.path, files: missing, shown: indexCommand("stage", missing, true).args }))
			.toEqual({ result: { outcome: "refused", message: "nowhere.ts is no longer a change that can be staged in this worktree. Nothing was staged." }, files: null });
		const total = [change("unstaged", "modified", "src/total.ts")];
		expect(answerMockIndexWrite(all, "stage", { repository: TIMBER, worktree: FEATURE.path, files: total, shown: ["add", "--", "other.ts"] }).result.outcome).toBe("refused");
	});

	test("before the first commit the mock lists no commit, and unstages with git rm --cached, as the window shows", async () => {
		const { engine, store } = await started();
		engine.setNoCommit(FEATURE.path, true);
		await store.readChanges(TIMBER, FEATURE.id);
		expect(store.getState().changes?.hasCommit).toBe(false);
		expect((await store.writeIndex("unstage", [file(store, "staged", "src/rules.ts")]))?.outcome).toBe("written");
		expect(engine.indexWrites().map(write => write.command)).toEqual(["git rm --cached -f -- src/rules.ts"]);
	});

	test("the mock engine refuses a request that cannot be read, as the main process does", async () => {
		const engine = createMockEngine();
		const odd = { repository: TIMBER, worktree: FEATURE.path, files: [], shown: "add" } as unknown as Parameters<typeof engine.stageFiles>[0];
		expect(await engine.stageFiles(odd)).toEqual({ outcome: "refused", message: "The request is not complete. Nothing was staged." });
		expect(await engine.discardFiles(odd)).toEqual({ outcome: "refused", message: "The request is not complete. Nothing was discarded." });
		expect(await engine.commitStaged({ ...odd, message: 3 } as unknown as Parameters<typeof engine.commitStaged>[0])).toEqual({ outcome: "refused", message: "The request is not complete. Nothing was committed." });
	});

	test("the mock unstages a rename with its old path, and checks the old path as the main process does", () => {
		const all = FILES.map(mock);
		const rename = [change("staged", "renamed", "src/brackets.ts", "src/bands.ts")];
		expect(answerMockIndexWrite(all, "unstage", { repository: TIMBER, worktree: FEATURE.path, files: rename, shown: ["restore", "--staged", "--", "src/bands.ts", "src/brackets.ts"] }).result)
			.toEqual({ outcome: "written", command: "git restore --staged -- src/bands.ts src/brackets.ts" });
		const outside = [change("staged", "renamed", "src/brackets.ts", "../bands.ts")];
		expect(answerMockIndexWrite(all, "unstage", { repository: TIMBER, worktree: FEATURE.path, files: outside, shown: [] }).result)
			.toEqual({ outcome: "refused", message: "../bands.ts is not a path inside the worktree. Nothing was unstaged." });
	});

	test("the mock unstages with git restore once there is a commit, and with git rm --cached before it", () => {
		const all = FILES.map(mock);
		const rules = [change("staged", "modified", "src/rules.ts")];
		const request = (shown: string[]) => ({ repository: TIMBER, worktree: FEATURE.path, files: rules, shown });
		expect(answerMockIndexWrite(all, "unstage", request(["rm", "--cached", "-f", "--", "src/rules.ts"]), false).result).toEqual({ outcome: "written", command: "git rm --cached -f -- src/rules.ts" });
		expect(answerMockIndexWrite(all, "unstage", request(["restore", "--staged", "--", "src/rules.ts"]), false).result)
			.toEqual({ outcome: "refused", message: "The command is now git rm --cached -f -- src/rules.ts, not the one that was shown. Nothing was unstaged. Look at the list again." });
	});

	test("the diff tab of a file just staged stays open, on its staged entry", async () => {
		const { store } = await started();
		await store.selectChangedFile(file(store, "unstaged", "src/total.ts"));
		expect(diffShows(store.getState(), store.getState().selection!.worktree)).toBe(true);
		await store.writeIndex("stage", [file(store, "unstaged", "src/total.ts")]);
		expect(diffShows(store.getState(), store.getState().selection!.worktree)).toBe(true);
		expect(diffTabOf(store.getState(), FEATURE.id)?.file).toEqual({ area: "staged", path: "src/total.ts", previousPath: null });
		expect(store.getState().changes?.selected).toEqual({ area: "staged", path: "src/total.ts", previousPath: null });
	});

	test("a read the watcher starts while the write runs does not lose the diff tab, and the list counts the write once it is read again", async () => {
		const { store } = await started();
		await store.selectChangedFile(file(store, "unstaged", "src/total.ts"));
		const before = store.getState().changes!.settledWrites;
		const writing = store.writeIndex("stage", [file(store, "unstaged", "src/total.ts")]);
		const watcher = store.readChanges(TIMBER, FEATURE.id);
		await Promise.all([writing, watcher]);
		expect(diffTabOf(store.getState(), FEATURE.id)?.file).toEqual({ area: "staged", path: "src/total.ts", previousPath: null });
		expect(store.getState().changes!.settledWrites).toBe(before + 1);
		// A later read with nothing written moves nothing.
		await store.readChanges(TIMBER, FEATURE.id);
		expect(store.getState().changes!.settledWrites).toBe(before + 1);
	});
});
