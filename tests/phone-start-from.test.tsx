import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { BranchSuggestion } from "../src/shared/model";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../src/shared/timber-result";
import { openWorktreeArguments } from "../src/shared/worktree-commands";
import { SHOWN_BRANCHES, matchBranches } from "../src/mainview/components/BranchField";
import { type NewBranchFields, newWorktreeRequest, shownCommand } from "../src/mainview/components/worktree-modes/new-branch-model";
import { pickedName } from "../src/mainview/components/worktree-modes/issue-suggestions";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { BranchPicker } from "../src/phone/screens/BranchPicker";
import { REMOTE_BRANCH_NOTE, START_MODES, branchNote, branchRows } from "../src/phone/start-from";
import { phoneWorktreeRequest } from "../src/phone/action-plan";
import { type Picks, createLabel, newWorktreeInput, sentName, targetCommand, targetOf } from "../src/phone/start-target";
import { NO_BASE, typedBase } from "../src/shared/rebase-command";

const repository = sampleRepositories[0]!.path;
const ignore = () => {};
const escaped = (text: string) => text.replaceAll("'", "&#x27;");

const picks = (change: Partial<Picks> = {}): Picks => ({ from: "name", name: "", link: null, tracker: null, base: "", branch: null, ...change });
const branch = (selector: string, kind: BranchSuggestion["kind"] = "local"): BranchSuggestion => ({ selector, kind });

describe("the branches listed", () => {
	test("say when they are read, unreadable, empty, or unmatched", () => {
		expect(branchRows(undefined, "").note).toContain("Reading");
		expect(branchRows(null, "").note).toContain("Could not read");
		expect(branchRows([], "").note).toContain("no branches");
		expect(branchRows([branch("main")], "zzz").note).toBe("No branch matches that text.");
	});

	test("are the desktop's filter, at most SHOWN_BRANCHES, with its words for the rest", () => {
		const many = Array.from({ length: SHOWN_BRANCHES + 7 }, (_, index) => branch(`topic-${index}`));
		const all = branchRows(many, "");
		expect(all.rows).toHaveLength(SHOWN_BRANCHES);
		expect(all.more).toBe("7 more. Type to narrow the list.");
		const mixed = [branch("main"), branch("origin/main", "remote"), branch("Feature")];
		expect(branchRows(mixed, " MAIN ").rows).toEqual(matchBranches(mixed, " MAIN "));
		expect(branchRows(mixed, "main")).toEqual({ rows: [branch("main"), branch("origin/main", "remote")], more: null, note: null });
	});

	test("a remote branch has the note about the local branch Timber makes, and a local one has none", () => {
		expect(branchNote(branch("origin/foo", "remote"))).toBe(REMOTE_BRANCH_NOTE);
		expect(REMOTE_BRANCH_NOTE).toContain("without the remote's");
		expect(branchNote(branch("foo"))).toBeNull();
		expect(branchNote(null)).toBeNull();
	});
});

describe("what Create sends, and the command it shows", () => {
	test("New branch is chosen first, then Existing branch, as the desktop's switch names them", () => {
		expect(START_MODES).toEqual([{ id: "name", label: "New branch" }, { id: "branch", label: "Existing branch" }]);
	});

	test("nothing is sent until a name is typed or a branch is listed, and what is kept in the other mode is not sent", () => {
		expect(targetOf(picks())).toBeNull();
		expect(targetOf(picks({ name: "  " }))).toBeNull();
		expect(targetOf(picks({ name: "fix it" }))).toEqual({ name: "fix it" });
		expect(targetOf(picks({ from: "branch" }))).toBeNull();
		expect(targetOf(picks({ from: "branch", name: "fix it" }))).toBeNull();
		expect(targetOf(picks({ from: "name", branch: branch("main") }))).toBeNull();
	});

	test("a picked issue is the name the desktop gives a pick, and its command is the desktop's timber new for that name", () => {
		for (const [tracker, key] of [["github", "42"], ["jira", "ENG-42"], ["linear", "ENG-7"]] as const) {
			const name = pickedName({ tracker, key });
			expect(targetOf(picks({ name }))).toEqual({ name });
			const fields: NewBranchFields = { name, link: null, base: NO_BASE, workflow: null, tracker: null };
			expect(targetCommand(repository, picks({ name }))).toBe(shownCommand(repository, { fields, step: { kind: "form" } }));
		}
		expect(targetCommand(repository, picks({ name: "github:42" }))).toContain("github:42");
	});

	test("Default passes the name unchanged, and a chosen tracker prefixes an issue-shaped name, as the desktop's footer does", () => {
		for (const [tracker, name] of [[null, "42"], ["github", "42"], ["github", " 42 "], ["jira", "eng-42"], ["linear", "ENG-7"], ["jira", "fix login"], ["github", "github:42"]] as const) {
			const fields: NewBranchFields = { name, link: null, base: NO_BASE, workflow: null, tracker };
			const desktop = shownCommand(repository, { fields, step: { kind: "form" } }, null, tracker);
			expect(targetCommand(repository, picks({ name, tracker }))).toBe(desktop);
			// The command shown is the command sent.
			expect(targetOf(picks({ name, tracker }))?.name).toBe(sentName(picks({ name, tracker })));
		}
		expect(sentName(picks({ name: "42" }))).toBe("42");
		expect(sentName(picks({ name: "42", tracker: "github" }))).toBe("github:42");
		expect(sentName(picks({ name: " eng-42 ", tracker: "jira" }))).toBe("jira:eng-42");
		expect(sentName(picks({ name: "fix it", tracker: "github" }))).toBe("fix it");
	});

	test("Start from is passed as the desktop passes it, left out when blank, and the request is the command shown (issue 820)", () => {
		const choices = { tag: "work", start: { kind: "none" } as const, setup: false };
		for (const base of ["", "  ", "refs/heads/feat", " origin/main "]) {
			const picked = picks({ name: "fix it", base });
			const fields: NewBranchFields = { name: "fix it", link: null, base: typedBase(base), workflow: null, tracker: null };
			expect(targetCommand(repository, picked)).toBe(shownCommand(repository, { fields, step: { kind: "form" } }));
			const input = newWorktreeInput(repository, targetOf(picked), choices);
			expect(phoneWorktreeRequest(repository, input.name, input.workflow, input.base)).toEqual(newWorktreeRequest(repository, fields));
		}
		// An existing branch takes no base.
		expect(targetOf(picks({ from: "branch", branch: branch("feat"), base: "main" }))).toEqual({ name: "", branch: "feat" });
		expect(targetCommand(repository, picks({ from: "branch", branch: branch("feat"), base: "main" }))).not.toContain("--base");
	});

	test("a name linked to an issue is sent as its branch beside the issue's selector, as the desktop sends it, and not without the issue's ID (issue 1469)", () => {
		const choices = { tag: "work", start: { kind: "none" } as const, setup: false };
		for (const [tracker, key, name] of [["github", "42", "GH-42-header"], ["jira", "ENG-42", " ENG-42-login "], ["linear", "ENG-7", "ENG-7-short"]] as const) {
			const link = { tracker, key };
			// The Tracker field changes nothing for a linked name.
			const picked = picks({ name, link, tracker: "github", base: "main" });
			const fields: NewBranchFields = { name, link, base: typedBase("main"), workflow: null, tracker: "github" };
			const input = newWorktreeInput(repository, targetOf(picked), choices);
			expect(input).toMatchObject({ name: `${tracker}:${key}`, issueBranch: name.trim(), base: "main" });
			expect(input.branch).toBeUndefined();
			const request = phoneWorktreeRequest(repository, input.name, input.workflow, input.base, input.issueBranch);
			expect(request).toEqual(newWorktreeRequest(repository, fields, null, "github"));
			expect(targetCommand(repository, picked)).toBe(shownCommand(repository, { fields, step: { kind: "form" } }, null, "github"));
			expect(targetCommand(repository, picked)).toContain(`--branch ${name.trim()} `);
			expect(targetOf(picks({ name: "other", link }))).toBeNull();
		}
	});

	test("a branch is opened with the desktop's timber open, never timber new, local or remote", () => {
		for (const picked of [branch("feat"), branch("origin/foo", "remote")]) {
			const shown = targetCommand(repository, picks({ from: "branch", branch: picked }));
			expect(shown).toBe(describeTimberCommand(openWorktreeArguments({ repository, selector: picked.selector }, RESULT_FILE_PLACEHOLDER)));
			expect(shown).toContain("timber open");
			expect(shown).not.toContain("timber new");
			expect(shown).toContain(picked.selector);
			expect(targetOf(picks({ from: "branch", branch: picked }))).toEqual({ name: "", branch: picked.selector });
		}
	});

	test("no command while a branch is not listed, and the Name's command as before", () => {
		expect(targetCommand(repository, picks({ from: "branch" }))).toBeNull();
		expect(targetCommand(repository, picks({ name: "fix it" }))).toContain("timber new");
		expect(targetCommand(repository, picks())).toContain("timber new");
	});

	test("the runner's input carries the branch only for a branch, and an empty name while nothing is picked", () => {
		const choices = { tag: "work", start: { kind: "none" } as const, setup: false };
		expect(newWorktreeInput(repository, { name: "github:42" }, choices)).toEqual({ repository, name: "github:42", ...choices });
		expect(newWorktreeInput(repository, { name: "", branch: "origin/foo" }, choices)).toEqual({ repository, name: "", branch: "origin/foo", ...choices });
		expect(newWorktreeInput(repository, null, choices)).toEqual({ repository, name: "", ...choices });
	});

	test("the button says Open worktree for a branch, as the desktop does", () => {
		expect(createLabel("branch")).toBe("Open worktree");
		expect(createLabel("name")).toBe("Create worktree");
	});
});

describe("the branch field", () => {
	const draw = (change: Partial<Parameters<typeof BranchPicker>[0]> = {}) =>
		renderToStaticMarkup(<BranchPicker text="" listed={branchRows([branch("main"), branch("origin/foo", "remote")], "")} open picked={null} disabled={false} problem={null} onText={ignore} onPick={ignore} onFocus={ignore} {...change} />);

	test("a Branch field with the list under it, each branch marked local or remote, and only listed branches to tap", () => {
		const markup = draw();
		expect(markup).toContain('<label class="field-label" for="branch-filter">Branch</label>');
		expect(markup).toContain('data-branch="main"');
		expect(markup).toContain('data-branch="origin/foo"');
		expect(markup).toContain(">local<");
		expect(markup).toContain(">remote<");
		expect(markup).not.toContain("remote-branch");
	});

	test("the list is closed after a pick, and the field stays", () => {
		const markup = draw({ open: false, text: "main", picked: branch("main") });
		expect(markup).toContain('id="branch-filter"');
		expect(markup).not.toContain("data-branch=");
	});

	test("the rest are counted, and each state is said", () => {
		const many = Array.from({ length: SHOWN_BRANCHES + 3 }, (_, index) => branch(`b-${index}`));
		expect(draw({ listed: branchRows(many, "") })).toContain("3 more. Type to narrow the list.");
		expect(draw({ listed: branchRows(undefined, "") })).toContain("Reading branches.");
		expect(draw({ listed: branchRows(null, "") })).toContain("Could not read this repository");
		expect(draw({ listed: branchRows([], "") })).toContain("no branches");
		expect(draw({ listed: branchRows([branch("main")], "zzz") })).toContain("No branch matches that text.");
		expect(draw({ problem: "Timber said no." })).toContain('data-problem="branch"');
	});

	test("a picked remote branch says what Timber makes, and a local one says nothing", () => {
		expect(draw({ open: false, picked: branch("origin/foo", "remote") })).toContain(escaped(REMOTE_BRANCH_NOTE));
		expect(draw({ open: false, picked: branch("main") })).not.toContain("remote-branch");
	});
});
