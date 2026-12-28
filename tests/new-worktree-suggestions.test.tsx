import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SUGGEST_DEBOUNCE_MS, createIssueSuggestions } from "../src/mainview/components/worktree-modes/issue-suggestions";
import { pickOf, pickedBranch } from "../src/mainview/components/worktree-modes/issue-link";
import { newBranchMode, suggestingTracker } from "../src/mainview/components/worktree-modes/new-branch";
import { keptList, preloadedList } from "../src/mainview/components/worktree-modes/name-suggestions";
import { createNewBranchModel } from "../src/mainview/components/worktree-modes/new-branch-model";
import { type MockEngine, createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import { createSubmission } from "../src/mainview/store/submission";
import type { IssueListResult } from "../src/shared/issue-lists";
import type { SuggestedIssue } from "../src/shared/issue-search";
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
		preload: preloadedList(store, TIMBER, model),
		repository: TIMBER,
		schedule: clock.schedule,
		pickedName: pickedBranch,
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
	/** What the Name field does on a pick. */
	const pick = (issue: SuggestedIssue) => {
		suggestions.pick(issue);
		model.edit(pickOf(issue));
		tell();
	};
	/** What the Remove link button does. */
	const unlink = () => {
		suggestions.settle(model.getState().fields.name);
		model.edit({ link: null });
		tell();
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
	return { engine, model, suggestions, clock, mode, fields, type, tell, pick, unlink, opened, submit, asked };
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

	test("arrow down and Enter fill the Name with Timber's branch name, the footer shows it with the issue, and the list closes", async () => {
		const { model, suggestions, mode, fields, type, pick, submit, asked } = await dialog();
		model.edit({ tracker: "jira" });
		await type("TIM-8");
		expect(suggestions.key("ArrowDown")).toBe(true);
		expect(suggestions.key("ArrowDown")).toBe(true);
		const picked = suggestions.key("Enter");
		// My sprint's TIM-88 comes before TIM-80 in the issues read when the tracker was picked.
		expect(picked).toMatchObject({ key: "TIM-88" });
		pick(picked as SuggestedIssue);
		expect(model.getState().fields).toMatchObject({ name: "TIM-88-timber-fails-on-macos-without-gnu-tools", link: { tracker: "jira", key: "TIM-88" } });
		expect(mode().command).toBe("timber new --branch TIM-88-timber-fails-on-macos-without-gnu-tools --no-setup --result-file <temporary file> --no-editor --no-agent -- jira:TIM-88");
		expect(fields()).not.toContain('role="listbox"');
		await submit();
		expect(asked.map(request => request.name)).toEqual(["jira:TIM-88"]);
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

describe("a picked issue's branch name, ready to edit (issue 1469)", () => {
	/** A sample issue as the mock lists it. */
	const listed = async (engine: MockEngine, tracker: "github" | "jira", key: string): Promise<SuggestedIssue> => {
		const read = await engine.listIssues({ repository: TIMBER, tracker, list: "open" });
		if (!read.ok || read.outcome !== "found") throw new Error("no list");
		return read.issues.find(issue => issue.key === key)!;
	};
	const ISSUE = { key: "46", branch: "GH-46-show-the-header-s-issue-on-the-board" };

	for (const [edited, branch] of [["unedited", ISSUE.branch], ["edited", "GH-46-short"]] as const) {
		test(`created ${edited}, the worktree is on exactly that branch and linked to the issue`, async () => {
			const { engine, model, type, pick, fields, submit, asked } = await dialog();
			pick(await listed(engine, "github", ISSUE.key));
			expect(fields()).toContain('<span class="name-link-issue">Linked to #46</span>');
			expect(fields()).toContain("You can change what follows GH-46-.");
			if (branch !== model.getState().fields.name) await type(` ${branch} `);
			expect(await submit()).toBe(true);
			expect(asked).toEqual([{ repository: TIMBER, name: "github:46", base: null, branch }]);
			const made = (await engine.listRepositories()).flatMap(repository => repository.worktrees).find(worktree => worktree.branch === branch);
			expect(made?.issue).toMatchObject({ kind: "linked", tracker: "github", key: "46" });
		});
	}

	test("editing searches nothing and opens no list, and emptying Name lists the open issues again", async () => {
		const { engine, model, type, pick, opened, fields } = await dialog();
		await opened();
		pick(await listed(engine, "github", ISSUE.key));
		for (const name of ["GH-46-show", "GH-46-", "look", "redirect"]) {
			await type(name);
			expect(fields()).not.toContain('role="listbox"');
		}
		expect(engine.issueSearches()).toEqual([]);
		await type("");
		expect(fields()).toContain("suggestion-caption");
		expect(model.getState().fields.link).toEqual({ tracker: "github", key: "46" });
	});

	test("a name without the issue's ID says so, and cannot be created until it is back", async () => {
		const { engine, mode, type, pick, fields } = await dialog();
		pick(await listed(engine, "github", ISSUE.key));
		expect(fields()).not.toContain('role="alert"');
		for (const name of ["show-the-header", "GH-4-x", "GH-46", ""]) {
			await type(name);
			expect(mode().canSubmit).toBe(false);
			expect(fields()).toContain('<p class="field-error" role="alert">The name must start with GH-46- while it is linked to #46.');
			expect(fields()).toContain('aria-invalid="true"');
		}
		await type("GH-46-back");
		expect(mode().canSubmit).toBe(true);
		expect(fields()).not.toContain('role="alert"');
	});

	test("removing the link leaves the text as a plain branch name, without --branch, and searches nothing until it is edited", async () => {
		const { engine, type, pick, unlink, clock, mode, fields, submit, asked } = await dialog();
		pick(await listed(engine, "github", ISSUE.key));
		await type("GH-46-mine");
		unlink();
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await settle();
		expect(engine.issueSearches()).toEqual([]);
		expect(fields()).not.toContain("Linked to");
		expect(fields()).not.toContain('role="listbox"');
		expect(mode().command).toBe("timber new --no-setup --result-file <temporary file> --no-editor --no-agent -- GH-46-mine");
		await submit();
		expect(asked).toEqual([{ repository: TIMBER, name: "GH-46-mine", base: null }]);
	});

	test("picking another issue replaces both the name and the link, whatever the tracker", async () => {
		const { engine, model, type, pick, mode } = await dialog();
		pick(await listed(engine, "github", ISSUE.key));
		await type("GH-46-mine");
		pick(await listed(engine, "jira", "TIM-96"));
		expect(model.getState().fields).toMatchObject({ name: "TIM-96-retry-the-proxy-login-after-a-timeout", link: { tracker: "jira", key: "TIM-96" } });
		expect(mode().command).toEndWith("-- jira:TIM-96");
	});

	test("an issue Timber names no branch for fills in its selector, with no link, also over an earlier one", async () => {
		const { engine, model, pick, mode, fields } = await dialog();
		pick(await listed(engine, "github", ISSUE.key));
		const unnamed = await listed(engine, "jira", "TIM-95");
		expect(unnamed.generatedBranch).toBeNull();
		pick(unnamed);
		expect(model.getState().fields).toMatchObject({ name: "jira:TIM-95", link: null });
		expect(fields()).not.toContain("Linked to");
		expect(mode().command).toBe("timber new --no-setup --result-file <temporary file> --no-editor --no-agent -- jira:TIM-95");
	});
});

describe("open issues, mine or unassigned, under an empty Name", () => {
	const READS = ["github open", "github assigned", "github my-sprint"];
	const reads = (engine: MockEngine) => engine.issueListReads().map(read => `${read.tracker} ${read.list}`);
	const CAPTION = "Open issues in GitHub, yours or unassigned, 4 issues";

	test("opening New branch reads open, assigned, and my-sprint once each, and lists my sprint's issues first, without anyone else's", async () => {
		const { engine, fields, opened } = await dialog();
		await opened();
		expect(reads(engine)).toEqual(READS);
		const markup = fields();
		expect(markup).toContain(`role="listbox" aria-label="${CAPTION}"`);
		expect(markup).toContain(`<li role="presentation" aria-hidden="true" class="suggestion-caption">${CAPTION}</li>`);
		expect(markup.indexOf(">#41<")).toBeLessThan(markup.indexOf(">#46<"));
		expect(markup).toContain('<span class="suggestion-key">#42</span><span class="suggestion-title">Show the linked issue in the header</span>');
		// #44 is jo-park's, and #7 is mine but closed.
		expect(markup).not.toContain("Explain why New arena is disabled");
		expect(markup).not.toContain("Fix the login redirect loop");
	});

	test("picking one fills its branch name, as a typed suggestion does, and creates it", async () => {
		const { model, suggestions, mode, opened, pick, submit, asked } = await dialog();
		await opened();
		expect(suggestions.key("ArrowDown")).toBe(true);
		const picked = suggestions.key("Enter");
		pick(picked as SuggestedIssue);
		expect(model.getState().fields.name).toBe("GH-41-look-up-github-issues-by-number");
		expect(mode().command).toBe("timber new --branch GH-41-look-up-github-issues-by-number --no-setup --result-file <temporary file> --no-editor --no-agent -- github:41");
		await submit();
		expect(asked.map(request => request.name)).toEqual(["github:41"]);
	});

	test("typing a preloaded match lists it with no search, and clearing brings the list back without a second read", async () => {
		const { engine, model, fields, opened, type, tell } = await dialog();
		await opened();
		await type("look");
		expect(engine.issueSearches()).toEqual([]);
		expect(fields()).toContain('aria-label="Issues to pick from"');
		expect(fields()).toContain('<span class="suggestion-key">#41</span><span class="suggestion-title">Look up GitHub issues by number</span>');
		expect(fields()).not.toContain("suggestion-caption");
		model.edit({ name: "" });
		tell();
		expect(fields()).toContain("suggestion-caption");
		expect(reads(engine)).toEqual(READS);
	});

	test("typing with no preloaded match searches through Timber, and someone else's issue in its answer is left out", async () => {
		const engine = createMockEngine();
		const { fields, opened, type } = await dialog(engine);
		await opened();
		const listed = { status: { name: "Open", category: "open" as const }, worktree: null, pullRequests: [], blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: "none" as const, generatedBranch: null };
		engine.setIssueSearch({
			ok: true, outcome: "found", truncated: false,
			issues: [
				{ ...listed, tracker: "github", key: "60", url: "https://github.com/example/timber/issues/60", title: "Theirs", assignee: "jo-park", assignedToMe: false },
				{ ...listed, tracker: "github", key: "61", url: "https://github.com/example/timber/issues/61", title: "Nobody's", assignee: null, assignedToMe: false },
			],
		});
		await type("redirect");
		expect(engine.issueSearches()).toEqual([{ repository: TIMBER, tracker: "github", text: "redirect" }]);
		expect(fields()).toContain(">Nobody&#x27;s</span>");
		expect(fields()).not.toContain(">Theirs</span>");
	});

	test("the picked tracker's lists are read once too", async () => {
		const { engine, model, fields, opened } = await dialog();
		await opened();
		model.edit({ tracker: "jira" });
		await opened();
		expect(reads(engine)).toEqual([...READS, "jira open", "jira assigned", "jira my-sprint"]);
		const markup = fields();
		expect(markup).toContain("Open issues in Jira, yours or unassigned, 6 issues");
		expect(markup).toContain(">TIM-88</span>");
		// Sam Okafor's.
		expect(markup).not.toContain(">TIM-90</span>");
	});

	test("a GitHub issue of another repository in the project's sprint is not listed, as github:<n> would name another issue", async () => {
		const engine = createMockEngine();
		const mine = { status: { name: "Open", category: "open" as const }, assignee: "octo-sam", worktree: null, pullRequests: [], assignedToMe: true, blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: "none" as const, generatedBranch: null };
		engine.setIssueList({
			ok: true, outcome: "found", truncated: false, sprint: { name: "Board", source: "github-iteration" },
			issues: [
				{ ...mine, tracker: "github", key: "43", url: "https://github.com/example/timber/issues/43", title: "Here" },
				{ ...mine, tracker: "github", key: "9", url: "https://github.com/other/tools/issues/9", title: "Elsewhere" },
			],
		}, "my-sprint");
		const { fields, opened } = await dialog(engine);
		await opened();
		const markup = fields();
		expect(markup).toContain(">Here</span>");
		expect(markup).not.toContain("Elsewhere");
		expect(markup).toContain("Open issues in GitHub, yours or unassigned, 5 issues");
	});

	test("a Timber that cannot tell whose an issue is: every open issue is kept", async () => {
		const engine = createMockEngine();
		engine.setAssignedOption(false);
		const { fields, opened } = await dialog(engine);
		await opened();
		expect(fields()).toContain("Open issues in GitHub, yours or unassigned, 5 issues");
		expect(fields()).toContain("Explain why New arena is disabled");
	});

	test("no sprint set up is no note: the open issues still list", async () => {
		const engine = createMockEngine();
		engine.setIssueList({ ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No GitHub sprint is configured." }, "my-sprint");
		const { fields, opened } = await dialog(engine);
		await opened();
		expect(fields()).toContain(`aria-label="${CAPTION}"`);
	});

	const cases: [string, IssueListResult, string][] = [
		["nothing open", { ok: true, outcome: "none" }, "No open issue in GitHub is yours or unassigned."],
		["failed reads", { ok: true, outcome: "failed", reason: "offline", diagnostic: "offline" }, "No suggestions: GitHub could not be reached."],
		["a Timber without the command", { ok: false, unsupported: true, message: "no command" }, "Issue suggestions need a Timber built from its main branch."],
	];
	for (const [name, result, note] of cases) {
		test(`${name}: no list, a quiet note, and typing still searches and creates`, async () => {
			const engine = createMockEngine();
			engine.setIssueList(result);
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

	test("issues read ahead while the repository is selected show the moment New branch opens, with no read waited for", async () => {
		const engine = createMockEngine();
		const clock = manualClock();
		const store = createAppStore(engine, clock.schedule);
		store.start();
		await settle();
		expect(reads(engine)).toEqual([]);
		// The selection settles for a second, then the store reads ahead.
		clock.advance(1000);
		await settle();
		expect(reads(engine)).toEqual(READS);
		const model = createNewBranchModel(store, TIMBER);
		const suggestions = createIssueSuggestions({
			search: request => store.searchIssues(request),
			preload: preloadedList(store, TIMBER, model),
			kept: keptList(store, TIMBER, model),
			repository: TIMBER,
			schedule: clock.schedule,
		});
		suggestions.type("", suggestingTracker(true, model.getState()));
		expect(suggestions.getState()).toMatchObject({ open: true, searching: false, caption: CAPTION });
		expect(suggestions.getState().issues.map(issue => issue.key)).toEqual(["41", "46", "45", "42"]);
	});

	test("a store that is stopped reads nothing ahead", async () => {
		const engine = createMockEngine();
		const clock = manualClock();
		const store = createAppStore(engine, clock.schedule);
		const stop = store.start();
		await settle();
		stop();
		const other = store.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.id !== store.getState().selection?.worktree)!;
		store.select(other.id);
		clock.advance(60_000);
		await settle();
		expect(reads(engine)).toEqual([]);
	});

	test("the note shows while the lists are read", async () => {
		const engine = createMockEngine();
		engine.listIssues = () => new Promise(() => {});
		const { fields, opened } = await dialog(engine);
		await opened();
		expect(fields()).toContain('<span role="status" class="suggestion-hint"> Reading open issues</span>');
	});

	test("no tracker, another mode shown, or the setup step: nothing is read", async () => {
		const { model } = await dialog();
		const state = model.getState();
		expect(suggestingTracker(true, state)).toBe("github");
		expect(suggestingTracker(false, state)).toBeNull();
		expect(suggestingTracker(true, { ...state, trackers: { ok: true, defaultTracker: null, available: [], githubRepository: null, githubProject: null } })).toBeNull();
		expect(suggestingTracker(true, { ...state, step: { kind: "setup", worktree: { path: "/x", branch: "x" }, workflow: null } as never })).toBeNull();
	});
});
