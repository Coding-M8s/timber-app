import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { arenaMode, arenaSuggestingTracker } from "../src/mainview/components/worktree-modes/arena";
import { createArenaForm, issueArenaName, issueArenaTask } from "../src/mainview/components/worktree-modes/arena-form";
import { SUGGEST_DEBOUNCE_MS, createIssueSuggestions } from "../src/mainview/components/worktree-modes/issue-suggestions";
import { preloadedList } from "../src/mainview/components/worktree-modes/name-suggestions";
import { type MockEngine, createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import { createSubmission } from "../src/mainview/store/submission";
import type { NewArenaRequest } from "../src/shared/arenas";
import type { SuggestedIssue } from "../src/shared/issue-search";
import { manualClock } from "./support/clock";

const settle = () => Bun.sleep(0);
const TIMBER = "/work/timber";
const TASK_41 = "Look up GitHub issues by number\n\nhttps://github.com/example/timber/issues/41";

/**
 * The "Arena (Beta)" mode wired as the dialog wires it, with issue
 * suggestions on a clock the test moves. `type` does what the Name or ticket
 * field and the hook do on each change: edit the field, then tell the
 * suggestions. `pick` does what a pick in the field does.
 */
async function dialog(engine: MockEngine = createMockEngine()) {
	const asked: NewArenaRequest[] = [];
	const { newArena } = engine;
	engine.newArena = request => (asked.push(request), newArena(request));
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.openDialog({ kind: "new-worktree", repository: TIMBER, mode: "arena" });
	const submission = createSubmission(toast => {
		store.showToast(toast);
		store.closeDialog();
	});
	const form = createArenaForm(store, TIMBER, submission);
	await form.readTrackers();
	const clock = manualClock();
	const suggestions = createIssueSuggestions({
		search: request => store.searchIssues(request),
		preload: preloadedList(store, TIMBER, form),
		pickedName: issueArenaName,
		repository: TIMBER,
		schedule: clock.schedule,
	});
	const tell = () => suggestions.type(form.getState().name, arenaSuggestingTracker(true, null, form.getState().trackers));
	const mode = () => arenaMode(form, form.getState(), TIMBER, null, { suggestions: { controller: suggestions, state: suggestions.getState() } });
	const fields = () => renderToStaticMarkup(<>{mode().fields}</>);
	const type = async (name: string) => {
		form.setName(name);
		tell();
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await settle();
	};
	const pick = async (issue: SuggestedIssue) => {
		form.pickIssue(suggestions.pick(issue), issue);
		tell();
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await settle();
	};
	return { engine, form, suggestions, mode, fields, type, pick, tell, submission, asked };
}

describe("the name and task a picked issue fills", () => {
	test("a GitHub issue is named GH-<n>, as Timber names its ticket; Jira and Linear by their key", () => {
		expect(issueArenaName({ tracker: "github", key: "41" })).toBe("GH-41");
		expect(issueArenaName({ tracker: "jira", key: "TIM-88" })).toBe("TIM-88");
		expect(issueArenaName({ tracker: "linear", key: "eng-7" })).toBe("ENG-7");
	});

	test("the task is the issue's title, then its link", () => {
		expect(issueArenaTask({ title: "Look up GitHub issues by number", url: "https://github.com/example/timber/issues/41" })).toBe(TASK_41);
	});
});

describe("issue suggestions in the Arena mode", () => {
	test("the empty Name or ticket lists the open issues that are mine or unassigned, as New branch does", async () => {
		const { fields, tell } = await dialog();
		tell();
		await settle();
		const markup = fields();
		expect(markup).toContain(">Name or ticket</label>");
		expect(markup).toMatch(/<input [^>]*role="combobox"[^>]*name="name" value=""\/>/);
		expect(markup).toContain('<li role="presentation" aria-hidden="true" class="suggestion-caption">Open issues in GitHub, yours or unassigned');
		expect(markup).toContain("Lowercase letters, digits, - and _, or a ticket key such as ENG-12. Timber decides the arena&#x27;s name from it.");
	});

	test("typing filters them, and arrow down and Enter fill the name and the task, which the footer and the run use", async () => {
		const { engine, form, suggestions, mode, fields, type, pick, submission, asked } = await dialog();
		await type("look up");
		expect(fields()).toContain('<span class="suggestion-key">#41</span><span class="suggestion-title">Look up GitHub issues by number</span>');
		expect(suggestions.key("ArrowDown")).toBe(true);
		const picked = suggestions.key("Enter");
		expect(picked).toMatchObject({ tracker: "github", key: "41" });
		const searches = engine.issueSearches().length;
		await pick(picked as SuggestedIssue);
		expect(form.getState()).toMatchObject({ name: "GH-41", task: TASK_41 });
		// The filled name is the issue: no list opens over the fields, and Timber is not searched for it.
		expect(fields()).not.toContain('role="listbox"');
		expect(engine.issueSearches()).toHaveLength(searches);
		expect(fields()).toContain('name="name" value="GH-41"');
		expect(mode().command).toEndWith("-- GH-41");
		// The task stays editable.
		form.setTask(`${TASK_41}\n\nKeep the cache.`);
		expect(await submission.submit(async () => (await mode().run()).outcome)).toBe(true);
		expect(asked.map(request => [request.name, request.task])).toEqual([["GH-41", `${TASK_41}\n\nKeep the cache.`]]);
	});

	test("while the command runs, no list shows and nothing can be picked", async () => {
		const { form, suggestions, fields, type } = await dialog();
		await type("look up");
		expect(fields()).toContain('role="listbox"');
		const running = renderToStaticMarkup(<>{arenaMode(form, form.getState(), TIMBER, null, { suggestions: { controller: suggestions, state: suggestions.getState() }, running: true }).fields}</>);
		expect(running).not.toContain('role="listbox"');
		expect(running).toContain('aria-expanded="false"');
	});

	test("Enter with nothing highlighted is left to the form, and a typed name is used as it is", async () => {
		const { suggestions, form, mode, type } = await dialog();
		await type("look");
		expect(suggestions.key("Enter")).toBe(false);
		expect(form.getState().task).toBe("");
		expect(mode().command).toEndWith("-- look");
	});

	test("a task the person wrote is kept; one an earlier pick filled is replaced", async () => {
		const { form, suggestions, type, pick } = await dialog();
		await type("look up");
		suggestions.key("ArrowDown");
		await pick(suggestions.key("Enter") as SuggestedIssue);
		await type("linked issue in the header");
		suggestions.key("ArrowDown");
		await pick(suggestions.key("Enter") as SuggestedIssue);
		expect(form.getState()).toMatchObject({ name: "GH-42", task: "Show the linked issue in the header\n\nhttps://github.com/example/timber/issues/42" });
		form.setTask("Make the header say which issue it is.");
		await type("look up");
		suggestions.key("ArrowDown");
		await pick(suggestions.key("Enter") as SuggestedIssue);
		expect(form.getState()).toMatchObject({ name: "GH-41", task: "Make the header say which issue it is." });
	});

	test("with Jira as Timber's default, a pick fills its key", async () => {
		const engine = createMockEngine();
		engine.readIssueTrackers = async () => ({ ok: true, defaultTracker: "jira", available: ["github", "jira"], githubRepository: "example/timber", githubProject: null });
		const { form, suggestions, mode, type, pick } = await dialog(engine);
		await type("macos");
		suggestions.key("ArrowDown");
		await pick(suggestions.key("Enter") as SuggestedIssue);
		expect(form.getState()).toMatchObject({ name: "TIM-88", task: "Timber fails on macOS without GNU tools\n\nhttps://example.atlassian.net/browse/TIM-88" });
		expect(mode().command).toEndWith("-- TIM-88");
	});

	test("nothing is suggested while the mode is not shown, the Timber found has no arenas, or the trackers are not read", () => {
		const trackers = { ok: true as const, defaultTracker: "github" as const, available: ["github" as const], githubRepository: "example/timber", githubProject: null };
		expect(arenaSuggestingTracker(true, null, trackers)).toBe("github");
		expect(arenaSuggestingTracker(false, null, trackers)).toBeNull();
		expect(arenaSuggestingTracker(true, "This Timber has no arenas.", trackers)).toBeNull();
		expect(arenaSuggestingTracker(true, null, undefined)).toBeNull();
	});
});
