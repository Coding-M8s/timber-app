import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_ROW_ARRANGEMENT } from "../src/shared/row-sort";
import type { Worktree } from "../src/shared/model";
import type { PhoneEngine } from "../src/shared/phone/methods";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";
import { emptyGroups } from "../src/shared/repository-groups";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import type { ActionOutcome } from "../src/phone/action-plan";
import { ActionOutcomeView, ActionSheet } from "../src/phone/screens/ActionSheet";
import { PullRequestSheet, SetupSheet } from "../src/phone/screens/ActionSheets";
import { MergeSheet, RebaseSheet } from "../src/phone/screens/BaseUpdateSheets";
import { BUILT_ON_HINT } from "../src/mainview/merge-format";
import { typedBase } from "../src/shared/rebase-command";
import { MERGE_TIMBER_VERSION } from "../src/shared/timber-merge";
import { ActionRows } from "../src/phone/screens/ActionRows";
import { createFileDrafts, memoryDrafts } from "../src/phone/file-drafts";
import { BranchSheet, useBranchSheet } from "../src/phone/screens/BranchSheet";
import { CloseSheet } from "../src/phone/screens/CloseSheet";
import { SessionRow } from "../src/phone/screens/WorktreeScreen";
import type { TerminalSession } from "../src/shared/terminal";
import { StartSheets, type useStartSheet } from "../src/phone/screens/StartSheet";
import { BranchButton, BranchIcon } from "../src/phone/screens/parts";
import { NO_AGENT_FOUND, branchSheetRows, startRows } from "../src/phone/action-plan";
import { NewWorktreeScreen } from "../src/phone/screens/NewWorktreeScreen";
import { WorkspaceScreen } from "../src/phone/screens/WorkspaceScreen";
import { withMatchMedia } from "./support/match-media";
import { noRemovals } from "./support/phone-removals";

/**
 * Start a session, the Branch sheet and the sheets in it, and the New worktree screen as they first draw, in Bun, so the functions the browser
 * tests run in Chrome are measured too (see docs/architecture.md, "Test coverage for Fallow").
 */

const repository = sampleRepositories[0]!;
const worktree: Worktree = { ...repository.worktrees[1]!, base: { kind: "assigned", ref: "refs/remotes/origin/main" }, pathExists: true };
const engine = createMockEngine() as unknown as PhoneEngine;
const ignore = () => {};
const outcome = (rest: Partial<ActionOutcome>): ActionOutcome => ({ tone: "failed", title: null, text: "", files: [], link: null, shell: false, ...rest });

/** The start sheet's state, open on `sheet`, as the Sessions tab's plus leaves it. */
const startSheet = (sheet: "start" | "setup" | null): ReturnType<typeof useStartSheet> => ({ sheet, open: ignore, close: ignore, choose: ignore, running: { current: false } });
const drawStart = (sheet: "start" | "setup" | null, shown: Worktree = worktree) => renderToStaticMarkup(<StartSheets engine={engine} repository={repository} worktree={shown} sheet={startSheet(sheet)} onSession={ignore} onReload={ignore} />);

const noDrafts = createFileDrafts(memoryDrafts());

describe("the start sheet (issue 950) and the Branch sheet (issue 807)", () => {
	test("the start sheet has the command field with Run, Terminal, and Run setup apart, and nothing while closed", () => {
		expect(drawStart(null)).toBe("");
		const markup = drawStart("start");
		expect(markup).toContain('data-sheet="start"');
		expect(markup).toContain('aria-label="Start a session"');
		expect(markup).toContain('data-field="command"');
		expect(markup).toContain('data-action="run-command"');
		expect(markup).toContain("so your aliases work");
		for (const id of ["shell", "setup"]) expect(markup).toContain(`data-action-row="${id}"`);
		expect(markup.indexOf('data-rows="start"')).toBeLessThan(markup.indexOf('data-rows="setup"'));
		expect(markup).toContain('class="shell-icon"');
		// Run waits for a command; the rows are on.
		expect(markup.match(/disabled=""/g)).toHaveLength(1);
		const gone = drawStart("start", { ...worktree, pathExists: false });
		expect(gone).toContain("The worktree&#x27;s folder is missing.");
		// The field, Run, Terminal, and Run setup.
		expect(gone.match(/disabled=""/g)).toHaveLength(4);
	});

	test("the start sheet of a primary checkout has no Set up group and no Run setup", () => {
		const markup = drawStart("start", { ...worktree, primary: true });
		expect(markup).toContain('data-action-row="shell"');
		expect(markup).not.toContain('data-action-row="setup"');
		expect(markup).not.toContain(">Set up<");
	});

	test("Run setup replaces the start sheet with its own, which shows the command first", () => {
		const markup = drawStart("setup");
		expect(markup).toContain('data-sheet="setup"');
		expect(markup).not.toContain('data-sheet="start"');
	});

	test("the rows draw a button with a name, the reason when off, and a chevron", () => {
		const markup = renderToStaticMarkup(<ActionRows rows={branchSheetRows({ ...worktree, pathExists: false })} busy={false} onChoose={ignore} />);
		expect(markup).toContain("The worktree&#x27;s folder is missing, so a rebase cannot start there.");
		expect(markup).toContain('class="row action-row"');
		expect(markup).toContain("Rebase…");
	});

	test("the Branch button names itself and opens a dialog, and its icon is a branch", () => {
		const markup = renderToStaticMarkup(<BranchButton onOpen={ignore} />);
		expect(markup).toContain('aria-label="Branch actions"');
		expect(markup).toContain('aria-haspopup="dialog"');
		expect(renderToStaticMarkup(<BranchIcon />)).toContain('<circle cx="18" cy="6" r="3"></circle>');
	});

	test("the Branch sheet is drawn only while open, with Rebase, New branch, Open pull request, Done and Cancel", () => {
		const draw = (open: boolean, which: "branch" | "rebase" | "merge" | "pull-request" | "done" = "branch") => {
			function Host() {
				const branch = useBranchSheet();
				if (open && branch.sheet === null) branch.choose(which);
				return <BranchSheet engine={engine} repository={repository} worktree={worktree} branch={branch} onSession={ignore} onNewBranch={ignore} onReload={ignore} onChanges={ignore} sessions={[]} permissions={null} drafts={noDrafts} connected={true} pullRequests={undefined} onRemoved={ignore} />;
			}
			return renderToStaticMarkup(<Host />);
		};
		expect(draw(false)).toBe("");
		const branch = draw(true);
		expect(branch).toContain('data-sheet="branch"');
		expect(branch).toContain('aria-label="Branch"');
		expect(branch).toContain('data-action-row="rebase"');
		expect(branch).toContain('data-action-row="merge"');
		expect(branch).toContain('data-action-row="new-branch"');
		expect(branch).toContain('data-action-row="pull-request"');
		expect(branch).toContain('data-action-row="done"');
		expect(branch).toContain('class="row action-row danger-row"');
		expect(branch).toContain('data-action="cancel"');
		expect(draw(true, "rebase")).toContain('data-sheet="rebase"');
		expect(draw(true, "merge")).toContain('data-sheet="merge"');
		expect(draw(true, "pull-request")).toContain('data-sheet="pull-request"');
		expect(draw(true, "done")).toContain('data-sheet="done"');
	});
});

describe("the sheets", () => {
	test("Rebase shows its notes, Onto with the saved base in it, the command, and Run", () => {
		const markup = renderToStaticMarkup(<RebaseSheet engine={engine} repository={repository} worktree={worktree} onChanged={ignore} onCancel={ignore} onShell={ignore} timber={null} onMergeInstead={ignore} />);
		expect(markup).toContain('data-sheet="rebase"');
		expect(markup).toContain("Rebasing rewrites this branch");
		expect(markup).toContain("timber rebase --base origin/main ");
		expect(markup).toMatch(/<label class="field-label"[^>]*>Onto<\/label><div class="branch-input"><input[^>]*autoCorrect="off"[^>]*value="origin\/main"/);
		expect(markup).toContain("Reading branches");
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
		expect(sheet({ running: true })).toMatch(/data-action="run" disabled="">Running…</);
		expect(sheet({ outcome: outcome({ tone: "failed", text: "No." }) })).toContain('data-action="run"');
	});

	test("a rebase stopped on conflicts shows only how it ended: no notes, fields, command, or Run, and Close (issue 820)", () => {
		const markup = renderToStaticMarkup(<ActionSheet name="rebase" title="T" notes={["A note."]} fields={<p>Onto</p>} command="timber rebase" blocker="Off." outcome={outcome({ tone: "failed", title: "Stopped", files: ["a.ts"], shell: true })} running={false} onRun={ignore} onCancel={ignore} onShell={ignore} />);
		for (const gone of ["A note.", "Onto", "timber rebase", "Off.", 'data-action="run"']) expect(markup).not.toContain(gone);
		expect(markup).toContain("Stopped");
		expect(markup).toContain('data-action="open-shell"');
		expect(markup).toContain(">Close<");
	});

	test("an outcome shows its heading, words, files, link, and a shell button for a conflict", () => {
		const markup = renderToStaticMarkup(<ActionOutcomeView outcome={outcome({ title: "Stopped", text: "Say.", files: ["a.ts"], link: { href: "https://example.test/pull/1", label: "Open pull request #1" }, shell: true })} onShell={ignore} />);
		expect(markup).toContain('data-outcome-title="true"');
		expect(markup).toContain("a.ts");
		expect(markup).toContain('target="_blank" rel="noopener noreferrer"');
		expect(markup).toContain('data-action="open-shell"');
		expect(renderToStaticMarkup(<ActionOutcomeView outcome={outcome({ shell: true })} />)).not.toContain("open-shell");
	});

	test("a shell being opened turns the shell button off, and one that did not open says why as an alert (issue 807)", () => {
		const draw = (shell: { opening: boolean; problem: string | null }) => renderToStaticMarkup(<ActionOutcomeView outcome={outcome({ shell: true })} onShell={ignore} shell={shell} />);
		expect(draw({ opening: false, problem: null })).not.toContain("disabled");
		expect(draw({ opening: true, problem: null })).toMatch(/data-action="open-shell" disabled=""/);
		const refused = draw({ opening: false, problem: "No shell opened: no terminal." });
		expect(refused).toContain('role="alert" data-problem="rebase"');
		expect(refused).toContain("No shell opened: no terminal.");
	});
});

describe("Merge in on the phone (issue 1629)", () => {
	const newTimber = { state: "ready", source: "path", path: "/usr/local/bin/timber", version: MERGE_TIMBER_VERSION } as const;
	const built = { ...repository, worktrees: [...repository.worktrees, { ...worktree, id: "child", path: "/work/child", branch: "child", base: { kind: "assigned", ref: `refs/heads/${worktree.branch}` } } as Worktree] };
	const rebaseDrawn = (shown: typeof repository, timber: typeof newTimber | "unread" | null) => renderToStaticMarkup(<RebaseSheet engine={engine} repository={shown} worktree={worktree} timber={timber} onMergeInstead={ignore} onChanged={ignore} onCancel={ignore} onRunning={ignore} onShell={ignore} />);

	test("the Rebase sheet hints at Merge in while another worktree is built on the branch and a merge can run", () => {
		const hinted = rebaseDrawn(built, newTimber);
		expect(hinted).toContain(BUILT_ON_HINT);
		expect(hinted).toContain('data-action="merge-instead"');
		for (const other of [rebaseDrawn(repository, newTimber), rebaseDrawn(built, null), rebaseDrawn(built, "unread"), rebaseDrawn(built, { ...newTimber, version: "0.5.10" as never })]) {
			expect(other).not.toContain(BUILT_ON_HINT);
		}
	});

	test("the Merge in sheet starts with what the hint gave it", () => {
		const markup = renderToStaticMarkup(<MergeSheet engine={engine} repository={repository} worktree={worktree} timber={newTimber} entry={typedBase("release")} onChanges={ignore} onChanged={ignore} onCancel={ignore} onRunning={ignore} onShell={ignore} />);
		expect(markup).toContain('data-sheet="merge"');
		expect(markup).toContain('value="release"');
		expect(markup).toContain("timber merge --base release ");
	});

	test("a merge stopped on conflicts draws Open Changes beside the shell button", () => {
		const markup = renderToStaticMarkup(<ActionSheet name="merge" title="Merge" notes={[]} command="timber merge" blocker={null} outcome={outcome({ shell: true, changes: "Open Changes" })} running={false} onRun={ignore} onCancel={ignore} onShell={ignore} onChanges={ignore} />);
		expect(markup).toContain('data-action="open-changes"');
		expect(markup).toContain('data-action="open-shell"');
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
		expect(markup).toMatch(/<span class="field-label">Start from<\/span><input[^>]*placeholder="Timber&#x27;s configured base"[^>]*name="base" value=""/);
		expect(markup).toContain("Optional. A branch to start from instead.");
	});

	test("opened from a worktree, Start from holds its branch, the command passes it, and uncommitted changes are said to stay (issue 820)", () => {
		const markup = screen({ startBase: "refs/heads/feat/x" });
		expect(markup).toMatch(/name="base"[^>]*value="refs\/heads\/feat\/x"/);
		expect(markup).toContain("timber new --base refs/heads/feat/x ");
		expect(markup).toContain("Changes that are not committed stay in that worktree.");
	});
});

describe("Workspace after a new worktree", () => {
	test("says what did not start, one line each", () => {
		const markup = withMatchMedia(() => renderToStaticMarkup(
			<WorkspaceScreen repositories={[repository]} sessions={[]} tags={DEFAULT_TAGS} sidebarTags={emptySidebarTags()} rowArrangement={DEFAULT_ROW_ARRANGEMENT} pullRequests={{}} drafts={createFileDrafts(memoryDrafts())} removals={noRemovals} fetches={{}} arenas={{}} dispatches={{}} groups={emptyGroups()} engine={null} waitingOrder={[]} problem={null} status="demo" notice={["Codex did not start."]} refreshing={false} onRefresh={ignore} onOpen={ignore} onOpenArena={ignore} keepNotice={null} onDismissKeepNotice={ignore} onOpenPullRequest={ignore} onOpenReview={ignore} onFetch={async () => null} onNewWorktree={ignore} onIssues={() => {}} folded={[]} onToggleFold={ignore} onReadAgain={ignore} vibrate={ignore} reveal={null} onRevealed={ignore} onSynced={ignore} onAddRepository={ignore} onSettings={ignore} appearance="light" onChangeAppearance={ignore} colors="full" mergedName="purple" />,
		));
		expect(markup).toContain('data-note="new-worktree"');
		expect(markup).toContain("Codex did not start.");
	});
});

describe("start an agent and close a session (issue 813)", () => {
	const running = { id: "s2", kind: "terminal", name: "Terminal 2", state: { kind: "running" }, status: null, shell: "/bin/zsh", command: "/bin/zsh" } as unknown as TerminalSession;

	test("a row for each agent draws after the shell, then each multiplexer, and the note is not drawn before the agents are read", () => {
		const starts = { agents: [{ name: "Claude", program: "claude" as const }, { name: "Codex", program: "codex" as const }], multiplexers: ["tmux"] };
		const markup = renderToStaticMarkup(<ActionRows rows={startRows(worktree, starts)} busy={false} onChoose={ignore} />);
		const ids = [...markup.matchAll(/data-action-row="([^"]+)"/g)].map(found => found[1]);
		expect(ids).toEqual(["shell", "agent:Claude", "agent:Codex", "multiplexer:tmux"]);
		expect(markup).toContain(">Claude<");
		expect(drawStart("start")).not.toContain('data-note="no-agent"');
		expect(NO_AGENT_FOUND).toContain("Settings, Agents");
	});

	test("the close sheet asks, and says Closing and waits while it runs, and shows why it failed", () => {
		const idle = renderToStaticMarkup(<CloseSheet session={running} running={false} problem={null} onClose={ignore} onCancel={ignore} />);
		expect(idle).toContain('data-sheet="close-session"');
		expect(idle).toContain('role="dialog"');
		expect(idle).toContain("Close Terminal 2?");
		expect(idle).toContain("This ends the session and its processes on the desktop.");
		expect(idle).toContain('data-action="close-session"');
		expect(idle).toContain("Close session");
		expect(idle).not.toContain("disabled");
		expect(idle).not.toContain('role="alert"');
		const busy = renderToStaticMarkup(<CloseSheet session={running} running problem={null} onClose={ignore} onCancel={ignore} />);
		expect(busy).toContain("Closing…");
		expect(busy.match(/disabled/g)).toHaveLength(2);
		const failed = renderToStaticMarkup(<CloseSheet session={running} running={false} problem="Timber did not answer in time." onClose={ignore} onCancel={ignore} />);
		expect(failed).toContain('role="alert"');
		expect(failed).toContain("Timber did not answer in time.");
	});

	test("a session row is a wrapper with the row that opens it, a pencil that renames it (issue 1493), and an x that closes it, off while it closes", () => {
		const markup = renderToStaticMarkup(<SessionRow session={running} connected closing={false} onOpen={ignore} onRead={ignore} onRename={ignore} onClose={ignore} />);
		expect(markup).toStartWith('<div class="session-item">');
		expect(markup).toContain('class="row session" data-session="s2"');
		expect(markup).toContain('class="session-rename-open" data-rename-session="s2" aria-label="Rename Terminal 2"');
		expect(markup).toContain('class="session-close" data-close-session="s2"');
		expect(markup).toContain('aria-label="Close Terminal 2 and end its processes"');
		expect(markup).not.toContain("disabled");
		expect(renderToStaticMarkup(<SessionRow session={running} connected closing onOpen={ignore} onRead={ignore} onRename={ignore} onClose={ignore} />)).toContain("disabled");
		const ended = { ...running, state: { kind: "exited", exitCode: 0, signal: null } } as TerminalSession;
		expect(renderToStaticMarkup(<SessionRow session={ended} connected closing={false} onOpen={ignore} onRead={ignore} onRename={ignore} onClose={ignore} />)).toContain('aria-label="Dismiss Terminal 2"');
	});
});
