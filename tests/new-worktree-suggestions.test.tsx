import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SUGGEST_DEBOUNCE_MS, createIssueSuggestions } from "../src/mainview/components/worktree-modes/issue-suggestions";
import { newBranchMode, sprintOpening, suggestingTracker } from "../src/mainview/components/worktree-modes/new-branch";
import { createNewBranchModel } from "../src/mainview/components/worktree-modes/new-branch-model";
import { type MockEngine, createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import { createSubmission } from "../src/mainview/store/submission";
import type { IssueListResult } from "../src/shared/issue-lists";
import type { NewWorktreeRequest } from "../src/shared/model";
import { manualClock } from "./support/clock";

const settle = () => Bun.sleep(0);
const TIMBER = "/work/timber";

/**
 * The "New branch" mode wired as the dialog wires it, with suggestions on a
 * clock the test moves. `type` does what the Name field and the hook do on
 * each change: edit the field, then tell the suggestions.
 */
async function dialog(engine: MockEngine = createMockEngine()) {
	const asked: NewWorktreeRequest[] = [];
	const { newWorktree } = engine;
	engine.newWorktree = request => (asked.push(request), newWorktree(request));
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.openDialog({ kind: "new-worktree", repository: TIMBER });
	const submission = createSubmission(toast => {
		store.showToast(toast);
		store.closeDialog();
	});
	const repository = store.getState().repositories.find(candidate => candidate.path === TIMBER)!;
	const model = createNewBranchModel(store, TIMBER);
	await model.readTrackers();
	const clock = manualClock();
	const suggestions = createIssueSuggestions({
		search: request => store.searchIssues(request),
		opening: sprintOpening(store, TIMBER, model),
		repository: TIMBER,
		schedule: clock.schedule,
	});
	const tell = () => {
		const state = model.getState();
		suggestions.type(state.fields.name, suggestingTracker(true, state));
	};
	const mode = () => newBranchMode(model, model.getState(), repository, submission, undefined, { controller: suggestions, state: suggestions.getState() });
	const fields = () => renderToStaticMarkup(<>{mode().fields}</>);
	const type = async (name: string) => {
		model.edit({ name });
		tell();
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await settle();
	};
	const submit = async () => {
		const worked = await submission.submit(async () => (await mode().run()).outcome);
		await settle();
		return worked;
	};
	/** What the hook does once the trackers are read: tell the suggestions the empty Name. */
	const opened = async () => {
		tell();
		await settle();
	};
	return { engine, model, suggestions, clock, mode, fields, type, tell, opened, submit, asked };
}

describe("issue suggestions in the New branch form", () => {
	test("typing a key prefix lists close matches from the default tracker, with key, title, and status", async () => {
		const { engine, fields, type } = await dialog();
		await type("TIM-8");
		// The samples' timber repository has GitHub and Jira, with GitHub as Timber's default.
		expect(engine.issueSearches()).toEqual([{ repository: TIMBER, tracker: "github", text: "TIM-8" }]);
		await type("look");
		const markup = fields();
		expect(markup).toContain('role="listbox" aria-label="Issues to pick from"');
		expect(markup).toContain('<span class="suggestion-key">#41</span><span class="suggestion-title">Look up GitHub issues by number</span>');
	});

	test("the picked tracker is searched, title words match, and an issue with a worktree is marked", async () => {
		const { engine, model, fields, type } = await dialog();
		model.edit({ tracker: "jira" });
		await type("macos tools");
		expect(engine.issueSearches().at(-1)).toEqual({ repository: TIMBER, tracker: "jira", text: "macos tools" });
		const markup = fields();
		expect(markup).toContain(">TIM-88</span>");
		expect(markup).toContain('<span class="suggestion-mark" title="/work/timber-worktrees/fix-macos-portability">Has a worktree</span>');
		expect(markup).toContain('<span class="suggestion-status in-progress">In Review</span>');
	});

	test("arrow down and Enter fill the Name with the issue, the footer shows it, and the list closes", async () => {
		const { model, suggestions, mode, fields, type, tell, submit, asked } = await dialog();
		model.edit({ tracker: "jira" });
		await type("TIM-8");
		expect(suggestions.key("ArrowDown")).toBe(true);
		expect(suggestions.key("ArrowDown")).toBe(true);
		const picked = suggestions.key("Enter");
		expect(picked).toMatchObject({ key: "TIM-80" });
		model.edit({ name: suggestions.pick(picked as never) });
		tell();
		expect(model.getState().fields.name).toBe("jira:TIM-80");
		expect(mode().command).toBe("timber new --no-setup --result-file <temporary file> --no-editor --no-agent -- jira:TIM-80");
		expect(fields()).not.toContain('role="listbox"');
		await submit();
		expect(asked.map(request => request.name)).toEqual(["jira:TIM-80"]);
	});

	test("Enter with nothing highlighted is left to the form, which creates from the typed name", async () => {
		const { suggestions, type, submit, asked } = await dialog();
		await type("look");
		expect(suggestions.key("Enter")).toBe(false);
		await submit();
		expect(asked.map(request => request.name)).toEqual(["look"]);
	});

	test("sign-in needed: no list, a quiet hint, and a typed name still creates", async () => {
		const engine = createMockEngine();
		engine.setIssueSearch({ ok: true, outcome: "failed", reason: "sign-in-needed", diagnostic: "No GitHub login." });
		const { fields, type, submit, asked } = await dialog(engine);
		await type("login");
		const markup = fields();
		expect(markup).not.toContain('role="listbox"');
		expect(markup).toContain('<span role="status" class="suggestion-hint"> No suggestions: GitHub needs a sign-in. Run gh auth login.</span>');
		await submit();
		expect(asked.map(request => request.name)).toEqual(["login"]);
	});

	test("a Timber without search: a quiet hint, and no more searches", async () => {
		const engine = createMockEngine();
		engine.setIssueSearch({ ok: false, unsupported: true, message: "This Timber has no timber __app-issues." });
		const { fields, type } = await dialog(engine);
		await type("login");
		await type("login bug");
		expect(engine.issueSearches()).toHaveLength(1);
		expect(fields()).toContain("Issue suggestions need a Timber built from its main branch.");
	});

	test("a search that never answers holds nothing up: the name, the footer, and Create all work", async () => {
		const engine = createMockEngine();
		engine.searchIssues = () => new Promise(() => {});
		const { model, mode, fields, type, submit, asked } = await dialog(engine);
		await type("Fix login bug");
		expect(model.getState().fields.name).toBe("Fix login bug");
		expect(mode().command).toBe("timber new --no-setup --result-file <temporary file> --no-editor --no-agent -- 'Fix login bug'");
		expect(fields()).not.toContain('role="listbox"');
		expect(mode().canSubmit).toBe(true);
		expect(await submit()).toBe(true);
		expect(asked.map(request => request.name)).toEqual(["Fix login bug"]);
	});
});

describe("my sprint's issues under an empty Name", () => {
	const MY_SPRINT_READ = { repository: TIMBER, list: "my-sprint", tracker: "github" } as const;

	test("opening New branch lists my current-sprint issues still to do, under a caption, from one read", async () => {
		const { engine, fields, opened } = await dialog();
		await opened();
		expect(engine.issueListReads()).toEqual([MY_SPRINT_READ]);
		const markup = fields();
		expect(markup).toContain('role="listbox" aria-label="v0.3, GitHub milestone, assigned to you, 1 issue"');
		expect(markup).toContain('<li role="presentation" aria-hidden="true" class="suggestion-caption">v0.3, GitHub milestone, assigned to you, 1 issue</li>');
		expect(markup).toContain('<span class="suggestion-key">#41</span><span class="suggestion-title">Look up GitHub issues by number</span>');
		// #7 is mine in the sprint, but closed.
		expect(markup).not.toContain("Fix the login redirect loop");
	});

	test("picking one fills github:41, as a typed suggestion does, and creates it", async () => {
		const { model, suggestions, mode, opened, tell, submit, asked } = await dialog();
		await opened();
		expect(suggestions.key("ArrowDown")).toBe(true);
		const picked = suggestions.key("Enter");
		model.edit({ name: suggestions.pick(picked as never) });
		tell();
		expect(model.getState().fields.name).toBe("github:41");
		expect(mode().command).toBe("timber new --no-setup --result-file <temporary file> --no-editor --no-agent -- github:41");
		await submit();
		expect(asked.map(request => request.name)).toEqual(["github:41"]);
	});

	test("typing replaces the list with search results, and clearing brings it back without a second read", async () => {
		const { engine, model, fields, opened, type, tell } = await dialog();
		await opened();
		await type("look");
		expect(fields()).toContain('aria-label="Issues to pick from"');
		expect(fields()).not.toContain("suggestion-caption");
		model.edit({ name: "" });
		tell();
		expect(fields()).toContain("suggestion-caption");
		expect(engine.issueListReads()).toEqual([MY_SPRINT_READ]);
	});

	test("the picked tracker's sprint is read once too", async () => {
		const { engine, model, fields, opened } = await dialog();
		await opened();
		model.edit({ tracker: "jira" });
		await opened();
		expect(engine.issueListReads().map(read => read.tracker)).toEqual(["github", "jira"]);
		const markup = fields();
		expect(markup).toContain("TIM Sprint 14, Jira board, assigned to you, 3 issues");
		expect(markup).toContain(">TIM-88</span>");
	});

	test("a GitHub issue of another repository in the project's sprint is not listed, as github:<n> would name another issue", async () => {
		const engine = createMockEngine();
		const mine = { status: { name: "Open", category: "open" as const }, assignee: "octo-sam", worktree: null, pullRequests: [], assignedToMe: true, blockedBy: [], blocked: false };
		engine.setIssueList({
			ok: true, outcome: "found", truncated: false, sprint: { name: "Board", source: "github-iteration" },
			issues: [
				{ ...mine, tracker: "github", key: "41", url: "https://github.com/example/timber/issues/41", title: "Here" },
				{ ...mine, tracker: "github", key: "9", url: "https://github.com/other/tools/issues/9", title: "Elsewhere" },
			],
		}, "my-sprint");
		const { fields, opened } = await dialog(engine);
		await opened();
		const markup = fields();
		expect(markup).toContain(">Here</span>");
		expect(markup).not.toContain("Elsewhere");
		expect(markup).toContain("Board, GitHub project iteration, assigned to you, 1 issue");
	});

	test("a Timber without sprint --assigned: the joined list, said to be incomplete", async () => {
		const engine = createMockEngine();
		engine.setAssignedOption(false);
		const { fields, opened } = await dialog(engine);
		await opened();
		expect(fields()).toContain("v0.3, GitHub milestone, assigned to you, 1 issue, may be incomplete");
	});

	const cases: [string, IssueListResult, string][] = [
		["no current sprint", { ok: true, outcome: "none" }, "No current sprint in GitHub."],
		["no sprint set up", { ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No GitHub sprint is configured." }, "No sprint is set up for GitHub."],
		["a failed read", { ok: true, outcome: "failed", reason: "offline", diagnostic: "offline" }, "No suggestions: GitHub could not be reached."],
		["a Timber without the command", { ok: false, unsupported: true, message: "no command" }, "Issue suggestions need a Timber built from its main branch."],
	];
	for (const [name, result, note] of cases) {
		test(`${name}: no list, a quiet note, and typing still searches and creates`, async () => {
			const engine = createMockEngine();
			engine.setIssueList(result, "my-sprint");
			const { fields, opened, type, submit, asked } = await dialog(engine);
			await opened();
			const markup = fields();
			expect(markup).not.toContain('role="listbox"');
			expect(markup).toContain(`<span role="status" class="suggestion-hint"> ${note}</span>`);
			await type("look");
			if (result.ok) expect(engine.issueSearches()).toHaveLength(1);
			await submit();
			expect(asked.map(request => request.name)).toEqual(["look"]);
		});
	}

	test("the note shows while the list is read", async () => {
		const engine = createMockEngine();
		engine.listIssues = () => new Promise(() => {});
		const { fields, opened } = await dialog(engine);
		await opened();
		expect(fields()).toContain('<span role="status" class="suggestion-hint"> Reading your issues in the current sprint</span>');
	});

	test("no tracker, another mode shown, or the setup step: nothing is read", async () => {
		const { model } = await dialog();
		const state = model.getState();
		expect(suggestingTracker(true, state)).toBe("github");
		expect(suggestingTracker(false, state)).toBeNull();
		expect(suggestingTracker(true, { ...state, trackers: { ok: true, defaultTracker: null, available: [], githubRepository: null } })).toBeNull();
		expect(suggestingTracker(true, { ...state, step: { kind: "setup", worktree: { path: "/x", branch: "x" }, workflow: null } as never })).toBeNull();
	});
});
