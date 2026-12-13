import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Worktree } from "../src/shared/model";
import type { PhoneEngine } from "../src/shared/phone/methods";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";
import { emptyGroups } from "../src/shared/repository-groups";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import type { ActionOutcome } from "../src/phone/action-plan";
import { ActionOutcomeView, ActionSheet } from "../src/phone/screens/ActionSheet";
import { PullRequestSheet, RebaseSheet, SetupSheet } from "../src/phone/screens/ActionSheets";
import { ActionsPanel } from "../src/phone/screens/ActionsPanel";
import { NewWorktreeScreen } from "../src/phone/screens/NewWorktreeScreen";
import { WorkspaceScreen } from "../src/phone/screens/WorkspaceScreen";

/**
 * The Actions tab, its sheets, and the New worktree screen as they first draw, in Bun, so the functions the browser
 * tests run in Chrome are measured too (see docs/architecture.md, "Test coverage for Fallow").
 */

const repository = sampleRepositories[0]!;
const worktree: Worktree = { ...repository.worktrees[1]!, base: { kind: "assigned", ref: "refs/remotes/origin/main" }, pathExists: true };
const engine = createMockEngine() as unknown as PhoneEngine;
const ignore = () => {};
const outcome = (rest: Partial<ActionOutcome>): ActionOutcome => ({ tone: "failed", title: null, text: "", files: [], link: null, shell: false, ...rest });

describe("the Actions tab", () => {
	test("a row for each action, the saved base on Rebase, and a row off with its reason when the folder is missing", () => {
		const markup = renderToStaticMarkup(<ActionsPanel engine={engine} repository={repository} worktree={worktree} onSession={ignore} onNewWorktree={ignore} onReload={ignore} />);
		for (const id of ["new-worktree", "shell", "setup", "rebase", "pull-request"]) expect(markup).toContain(`data-action-row="${id}"`);
		expect(markup).toContain("Rebase onto origin/main");
		expect(markup).not.toContain("disabled");
		const gone = renderToStaticMarkup(<ActionsPanel engine={engine} repository={repository} worktree={{ ...worktree, pathExists: false }} onSession={ignore} onNewWorktree={ignore} onReload={ignore} />);
		expect(gone).toContain("The worktree&#x27;s folder is missing, so a rebase cannot start there.");
		expect(gone).toMatch(/data-action-row="new-worktree"(?![^>]*disabled)/);
	});
});

describe("the sheets", () => {
	test("Rebase shows its notes, the command, and Run", () => {
		const markup = renderToStaticMarkup(<RebaseSheet engine={engine} repository={repository} worktree={worktree} onChanged={ignore} onCancel={ignore} onShell={ignore} />);
		expect(markup).toContain('data-sheet="rebase"');
		expect(markup).toContain("Rebasing rewrites the branch");
		expect(markup).toContain("timber rebase");
		expect(markup).toContain('data-action="run"');
	});

	test("Run setup shows its command, and the pull request sheet its fields, the saved base, and its command", () => {
		const setup = renderToStaticMarkup(<SetupSheet engine={engine} repository={repository} worktree={worktree} onChanged={ignore} onCancel={ignore} onOpened={ignore} />);
		expect(setup).toContain("timber open --setup");
		const pull = renderToStaticMarkup(<PullRequestSheet engine={engine} repository={repository} worktree={worktree} onChanged={ignore} onCancel={ignore} />);
		expect(pull).toContain('id="pr-title"');
		expect(pull).toContain('data-switch="draft"');
		expect(pull).toContain("Opens into origin/main");
		expect(pull).toContain("timber pr --title");
	});

	test("a finished action closes with Close and has no Run, a blocker turns Run off, and Run reads Running while it runs", () => {
		const sheet = (props: Partial<Parameters<typeof ActionSheet>[0]>) =>
			renderToStaticMarkup(<ActionSheet name="x" title="T" notes={[]} command="timber x" blocker={null} outcome={null} running={false} onRun={ignore} onCancel={ignore} {...props} />);
		expect(sheet({ outcome: outcome({ tone: "done", text: "Rebased." }) })).not.toContain('data-action="run"');
		expect(sheet({ outcome: outcome({ tone: "done", text: "Rebased." }) })).toContain(">Close<");
		expect(sheet({ blocker: "Folder missing." })).toMatch(/data-action="run" disabled=""/);
		expect(sheet({ running: true })).toContain("Running…");
	});

	test("an outcome shows its heading, words, files, link, and a shell button for a conflict", () => {
		const markup = renderToStaticMarkup(<ActionOutcomeView outcome={outcome({ title: "Stopped", text: "Say.", files: ["a.ts"], link: { href: "https://example.test/pull/1", label: "Open pull request #1" }, shell: true })} onShell={ignore} />);
		expect(markup).toContain('data-outcome-title="true"');
		expect(markup).toContain("a.ts");
		expect(markup).toContain('target="_blank" rel="noopener noreferrer"');
		expect(markup).toContain('data-action="open-shell"');
		expect(renderToStaticMarkup(<ActionOutcomeView outcome={outcome({ shell: true })} />)).not.toContain("open-shell");
	});
});

describe("the New worktree screen", () => {
	const screen = (props: Partial<Parameters<typeof NewWorktreeScreen>[0]> = {}) =>
		renderToStaticMarkup(<NewWorktreeScreen engine={engine} repository={repository} tags={DEFAULT_TAGS} status="demo" onBack={ignore} onChanged={ignore} onDone={ignore} {...props} />);

	test("the header names the repository, with the switch, Name, a chip per tag with Work chosen, Start with Shell chosen, Run setup scripts on, the command with the setup command under it, and the buttons in a bar", () => {
		const markup = screen();
		expect(markup).toContain(`<span class="row-detail">${repository.name}</span>`);
		expect(markup).not.toContain("New worktree in");
		expect(markup).toContain('class="mode-switch"');
		expect(markup).toContain(">New branch<");
		expect(markup).toContain(">Existing branch<");
		expect(markup).toContain(">Name</label>");
		expect(markup).toContain('placeholder="Fix login bug"');
		expect(markup).toMatch(/<input[^>]*autoCapitalize="none" autoCorrect="off"[^>]*name="name"/);
		expect(markup).toContain("A branch name, a sentence, or an issue.");
		expect(markup).not.toContain("data-from=");
		expect(markup).toMatch(/<div class="form-foot"><button[^>]*data-action="cancel"[^>]*>Cancel<\/button><button[^>]*data-action="create"/);
		expect(markup).toMatch(/data-tag="work" aria-pressed="true"/);
		expect(markup).toMatch(/data-tag="review" aria-pressed="false"/);
		expect(markup).toMatch(/data-start="shell" aria-pressed="true"/);
		expect(markup).toContain('data-start="none"');
		expect(markup).toMatch(/data-switch="setup"><input type="checkbox" checked=""/);
		expect(markup).toContain('data-commands="new"');
		expect(markup).toContain('data-commands="setup"');
		expect(markup).toMatch(/data-action="create" disabled=""/);
	});
});

describe("Workspace after a new worktree", () => {
	test("says what did not start, one line each", () => {
		const markup = renderToStaticMarkup(
			<WorkspaceScreen repositories={[repository]} sessions={[]} tags={DEFAULT_TAGS} sidebarTags={emptySidebarTags()} pullRequests={{}} fetches={{}} groups={emptyGroups()} engine={null} waitingOrder={[]} problem={null} status="demo" notice={["Codex did not start."]} refreshing={false} onRefresh={ignore} onOpen={ignore} onOpenPullRequest={ignore} onFetch={async () => null} onNewWorktree={ignore} folded={[]} onToggleFold={ignore} reveal={null} onRevealed={ignore} onSynced={ignore} onSettings={ignore} appearance="light" onChangeAppearance={ignore} />,
		);
		expect(markup).toContain('data-note="new-worktree"');
		expect(markup).toContain("Codex did not start.");
	});
});
