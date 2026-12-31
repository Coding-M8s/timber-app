import { describe, expect, test } from "bun:test";
import { unkeptPlace } from "../src/phone/places";
import { createFileDrafts, memoryDrafts } from "../src/phone/file-drafts";
import { createPhoneReview } from "../src/phone/review-state";
import { DEFAULT_ROW_ARRANGEMENT } from "../src/shared/row-sort";
import type { PullRequestList } from "../src/shared/pull-requests";
import { renderToStaticMarkup } from "react-dom/server";
import type { BaseComparison, ChangeArea, FileChange } from "../src/shared/file-changes";
import type { Worktree } from "../src/shared/model";
import type { TerminalSession } from "../src/shared/terminal";
import type { PhoneEngine } from "../src/shared/phone/methods";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { type ReadChanges, TOO_LARGE, commitPlan, commitRows } from "../src/phone/commit-plan";
import { ChangesPanel } from "../src/phone/screens/ChangesPanel";
import { CommitFiles, CommitFooter, CommitScreen } from "../src/phone/screens/CommitScreen";
import type { PushRow, PushView } from "../src/phone/push-state";
import { SettingsScreen } from "../src/phone/screens/SettingsScreen";
import { PushSheetHost, WorkspaceScreen } from "../src/phone/screens/WorkspaceScreen";
import { WorktreeScreen } from "../src/phone/screens/WorktreeScreen";
import { emptyGroups } from "../src/shared/repository-groups";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";
import { withMatchMedia } from "./support/match-media";
import { noRemovals } from "./support/phone-removals";

/**
 * The Commit screen and the Changes tab as they first draw, in Bun, so the
 * functions the browser tests run in Chrome are measured too (see
 * docs/architecture.md, "Test coverage for Fallow").
 */

const repository = sampleRepositories[0]!;
const tracking = (ahead: number, behind: number): Worktree["sync"] => ({ kind: "tracking", upstream: "origin/x", remote: "origin", upstreamRef: "refs/remotes/origin/x", ahead, behind });
const worktree: Worktree = { ...repository.worktrees[1]!, sync: tracking(0, 2) };
const file = (area: ChangeArea, path: string): FileChange => ({ area, kind: "modified", path, previousPath: null, added: 1, removed: 0, version: "" });
const base: BaseComparison = { usable: false, reason: "No base." };
const read = (files: FileChange[]): ReadChanges => ({ outcome: "read", files, more: false, compared: "uncommitted", base, hasCommit: true, operation: null, detached: false });
const engine = createMockEngine() as unknown as PhoneEngine;
const ignore = () => {};
const place = { repository: repository.path, worktree: worktree.path };

const drafts = createFileDrafts(memoryDrafts());
const review = createPhoneReview({ engine: () => null, drafts: memoryDrafts() });

describe("the Commit screen as it first draws", () => {
	test("a box per entry, as the index is, the commit line, Commit off until there is a message, and Pull on a branch behind", () => {
		const markup = renderToStaticMarkup(
			<CommitScreen engine={engine} repository={repository} worktree={worktree} read={read([file("staged", "a.ts"), file("unstaged", "b.ts")])} status="connected" onBack={ignore} onCommitted={ignore} onChanged={ignore} />,
		);
		expect(markup).toContain('data-screen="commit"');
		expect(markup).toContain('data-file-path="a.ts" data-file-area="staged"');
		expect(markup).toContain("git commit -F -");
		expect(markup).toMatch(/data-action="commit" disabled=""/);
		expect(markup).toContain('data-blocker="commit"');
		expect(markup).toContain('data-sync="pull"');
		expect(markup).not.toContain('data-sync="push"');
		expect(markup).not.toContain('data-sheet="sync"');
	});

	test("the boxes start as the index is and follow the ticks", () => {
		const rows = commitRows([file("staged", "a.ts"), file("unstaged", "b.ts")]);
		const markup = renderToStaticMarkup(<CommitFiles rows={rows} toggled={new Set([rows[1]!.key])} running={false} onToggle={ignore} />);
		expect(markup.match(/checked=""/g)).toHaveLength(2);
		expect(renderToStaticMarkup(<CommitFiles rows={rows} toggled={new Set()} running onToggle={ignore} />).match(/disabled=""/g)).toHaveLength(2);
	});

	test("the footer shows a problem, how an action ended, why Commit may not run, and Working while one runs", () => {
		const blocked = commitPlan(place, read([file("staged", "a.ts")]), new Set(), "");
		const ready = commitPlan(place, read([file("staged", "a.ts")]), new Set(), "Fix");
		const footer = (props: Partial<Parameters<typeof CommitFooter>[0]>) =>
			renderToStaticMarkup(<CommitFooter plan={ready} problem={null} outcome={null} running={false} buttons={[]} onCommit={ignore} onSync={ignore} {...props} />);
		expect(footer({ problem: "hook failed" })).toContain('data-problem="commit"');
		expect(footer({ outcome: { tone: "done", text: "Pulled." } })).toContain('role="status" data-outcome="done"');
		expect(footer({ outcome: { tone: "failed", text: "No answer." } })).toContain('role="alert" data-outcome="failed"');
		expect(footer({ outcome: { tone: "done", text: "" } })).not.toContain("data-outcome");
		expect(footer({ plan: blocked })).toContain('data-blocker="commit"');
		expect(footer({ plan: { ...ready, blocker: TOO_LARGE } })).toContain(TOO_LARGE.split(",")[0]!);
		expect(footer({ running: true })).toContain("Working…");
		expect(footer({})).not.toContain("sync-buttons");
		expect(footer({ buttons: [{ action: "push", label: "Publish" }] })).toContain('data-sync="push"');
	});
});

describe("the Changes tab and the worktree", () => {
	const panel = (props: Partial<Parameters<typeof ChangesPanel>[0]>) =>
		renderToStaticMarkup(<ChangesPanel read={{ result: null, problem: null, reading: true }} onRefresh={ignore} onOpen={ignore} onCommit={ignore} onHistory={ignore} note={null} spot={{ get: () => null, set: () => undefined }} compare={{ shown: "uncommitted", unavailable: null, onChoose: ignore }} conflicts={{ allowed: true, note: null, onSide: ignore, onFinish: ignore }} discard={{ engine: { discardFiles: async () => ({ outcome: "refused", message: "none" }) }, place: { repository: "/r", worktree: "/w" }, drafts, allowed: null, onDiscarded: ignore }} {...props} />);

	test("each conflict offers Ours and Theirs, and Continue and Abort only once none is left; not allowed, neither shows and it says where to allow them (issue 817)", () => {
		const conflict: FileChange = { ...file("conflicted", "c.ts"), kind: "conflicted", conflict: { ours: true, theirs: true, submodule: false } };
		const shown = (files: FileChange[], allowed: boolean | null, rest: Partial<ReadChanges> = {}) =>
			panel({ read: { result: { ...read(files), operation: "rebase", ...rest }, problem: null, reading: false }, conflicts: { allowed, note: null, onSide: ignore, onFinish: ignore } });
		const parts = (markup: string) => ["data-side=\"ours\"", "data-side=\"theirs\"", "continue-operation", "abort-operation", "Settings, Phone"].map(part => markup.includes(part));
		expect(parts(shown([conflict, file("staged", "s.ts")], true))).toEqual([true, true, false, false, false]);
		expect(shown([conflict], true)).toContain("Ours is the base this branch is rebased onto. Theirs is this branch&#x27;s own commit.");
		expect(parts(shown([file("staged", "s.ts")], true))).toEqual([false, false, true, true, false]);
		// A side that left nothing to stage: the list is empty, and the rebase can still go on.
		expect(parts(shown([], true))).toEqual([false, false, true, true, false]);
		expect(parts(shown([file("staged", "s.ts")], true, { more: true }))).toEqual([false, false, false, false, false]);
		expect(parts(shown([], true, { operation: null }))).toEqual([false, false, false, false, false]);
		expect(parts(shown([conflict], false))).toEqual([false, false, false, false, true]);
		expect(parts(shown([], false))).toEqual([false, false, false, false, true]);
		expect(parts(shown([conflict], null))).toEqual([false, false, false, false, false]);
	});

	test("Commit… shows under a list with a file that takes a box, and the line after a commit shows above it", () => {
		const listed = { result: read([file("unstaged", "b.ts")]), problem: null, reading: false };
		expect(panel({ read: listed })).toContain('data-action="open-commit"');
		expect(panel({ read: listed, note: "Committed “Fix”." })).toContain('data-note="committed"');
		expect(panel({ read: { result: read([file("base", "b.ts")]), problem: null, reading: false } })).not.toContain("open-commit");
		expect(panel({ read: { result: read([]), problem: null, reading: false } })).toContain("No changes");
		expect(panel({})).toContain('data-loading="true"');
		expect(panel({ read: { result: null, problem: "Not connected.", reading: false } })).toContain('role="alert"');
	});

	test("Compare with offers Uncommitted, then Base, as two toggle buttons in a group, Commit… is only for Uncommitted, and an empty Base list says more", () => {
		const listed = { result: read([file("unstaged", "b.ts")]), problem: null, reading: false };
		const base = (shown: "base" | "uncommitted") => panel({ read: listed, compare: { shown, unavailable: shown === "base" ? null : "Base is not available: No base is saved for this worktree.", onChoose: ignore } });
		const markup = base("uncommitted");
		expect(markup).toContain('role="group" aria-labelledby="compare-title"');
		expect(markup).toContain('data-compare-choice="uncommitted" aria-pressed="true"');
		expect(markup).toContain('data-compare-choice="base"');
		expect([...markup.matchAll(/data-compare-choice="([a-z]+)"/g)].map(match => match[1])).toEqual(["uncommitted", "base"]);
		expect(markup).toContain('role="status" data-compare-note="unavailable"');
		expect(base("base")).not.toContain("open-commit");
		expect(base("base")).not.toContain("data-compare-note");
		const empty = panel({ read: { result: { ...read([]), compared: "base", base: { usable: true, ref: "origin/main", name: "origin/main", commit: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678" } }, problem: null, reading: false }, compare: { shown: "base", unavailable: null, onChoose: ignore } });
		expect(empty).toContain("This branch matches origin/main at a1b2c3d");
		expect(empty).toContain("origin/main @ a1b2c3d");
	});

	test("the worktree opens on its sessions", () => {
		const markup = renderToStaticMarkup(
			<WorktreeScreen engine={engine} repository={repository} worktree={worktree} sessions={[]} status="connected" reloadTick={0} drafts={drafts} review={review} appearance="light" onBack={ignore} onReload={ignore} onSession={ignore} onWorkflowStarted={ignore} onNewWorktree={ignore} onNewBranch={ignore} onOpenElsewhere={ignore} onRemoved={ignore} />,
		);
		expect(markup).toContain('data-screen="worktree"');
		expect(markup).toContain("No sessions are open in this worktree.");
	});

	test("Mark read and Mark all read are off, with the reason as their title, while the phone is not connected (issue 815)", () => {
		const done: TerminalSession = {
			id: "done", kind: "agent", name: "Codex", repository: repository.path, worktree: worktree.id, path: worktree.path, shell: "/usr/local/bin/codex", command: "codex",
			state: { kind: "running" }, status: { state: "done", kind: null, progress: null, app: null, title: null, message: null }, children: [],
		};
		const row = (status: "connected" | "not-connected") =>
			renderToStaticMarkup(<WorktreeScreen engine={engine} repository={repository} worktree={worktree} sessions={[done]} status={status} reloadTick={0} drafts={drafts} review={review} appearance="light" onBack={ignore} onReload={ignore} onSession={ignore} onWorkflowStarted={ignore} onNewWorktree={ignore} onNewBranch={ignore} onOpenElsewhere={ignore} onRemoved={ignore} />).match(/<button[^>]*data-mark-read[^>]*>/)![0];
		const all = (status: "connected" | "not-connected") =>
			withMatchMedia(() => renderToStaticMarkup(<WorkspaceScreen repositories={[{ ...repository, worktrees: [worktree] }]} sessions={[done]} tags={DEFAULT_TAGS} sidebarTags={emptySidebarTags()} rowArrangement={DEFAULT_ROW_ARRANGEMENT} pullRequests={{}} drafts={createFileDrafts(memoryDrafts())} removals={noRemovals} fetches={{}} arenas={{}} dispatches={{}} groups={emptyGroups()} engine={engine} waitingOrder={[]} problem={null} status={status} notice={[]} refreshing={false} onRefresh={ignore} onOpen={ignore} onOpenArena={ignore} keepNotice={null} onDismissKeepNotice={ignore} onOpenPullRequest={ignore} onOpenReview={ignore} onFetch={async () => null} onNewWorktree={ignore} onIssues={ignore} folded={[]} onToggleFold={ignore} onReadAgain={ignore} vibrate={ignore} reveal={null} onRevealed={ignore} onSynced={ignore} onAddRepository={ignore} onSettings={ignore} appearance="light" onChangeAppearance={ignore} colors="full" mergedName="purple" />)).match(/<button[^>]*data-mark-all-read[^>]*>/)![0];
		for (const button of [row("not-connected"), all("not-connected")]) {
			expect(button).toContain('aria-disabled="true"');
			expect(button).toContain('title="Not connected to Timber, so nothing can be marked read."');
		}
		for (const button of [row("connected"), all("connected")]) expect(button).toContain('aria-disabled="false"');
	});

	test("the Pull request tab is the fourth, and the line under the header, with a pull request, is on every tab (issue 819)", () => {
		const list: PullRequestList = { ok: true, host: "github", worktrees: [{ path: worktree.path, branch: worktree.branch, outcome: "found", pullRequest: { number: 42, url: "https://github.com/a/b/pull/42", title: "Add it", state: "open", baseBranch: "main", checks: { summary: "passing", passing: 1, failing: 0, pending: 0, runs: [] }, review: "approved", reviewers: [], reviewersComplete: true, description: "", viewerIsAuthor: null } }] };
		const draw = (extra: { pullRequests?: PullRequestList; initialTab?: "pull-request" }) => renderToStaticMarkup(
			<WorktreeScreen engine={engine} repository={repository} worktree={worktree} sessions={[]} status="connected" reloadTick={0} drafts={drafts} review={review} appearance="light" onBack={ignore} onReload={ignore} onSession={ignore} onWorkflowStarted={ignore} onNewWorktree={ignore} onNewBranch={ignore} onOpenElsewhere={ignore} onRemoved={ignore} {...extra} />,
		);
		const sessions = draw({ pullRequests: list });
		expect(sessions).toContain('data-action="open-pull-request"');
		expect(sessions).toContain('aria-label="Pull request #42, checks pass, approved"');
		expect(sessions).toContain('data-tab="pull-request" aria-selected="false">Pull request</button>');
		expect(sessions.indexOf('data-action="open-pull-request"')).toBeLessThan(sessions.indexOf('role="tablist"'));
		expect(sessions).toContain("No sessions are open in this worktree.");
		const onPull = draw({ pullRequests: list, initialTab: "pull-request" });
		expect(onPull).toContain('data-tab="pull-request" aria-selected="true"');
		expect(onPull).toContain('data-panel="pull-request"');
		expect(onPull).toContain('data-action="open-pull-request"');
		// No pull request, and none unreadable: no line, and the tab says why in the desktop's words.
		const none = draw({ pullRequests: { ok: true, host: "github", worktrees: [{ path: worktree.path, branch: worktree.branch, outcome: "none" }] }, initialTab: "pull-request" });
		expect(none).not.toContain("open-pull-request");
		expect(none).toContain("No pull request yet");
		expect(draw({})).not.toContain("open-pull-request");
	});

	test("opened again on the Changes tab, it shows the diff that was open, or the list with its way into the commit history (issue 818)", () => {
		const draw = (showing: "diff" | null) => {
			const place = unkeptPlace();
			place.change({ tab: "changes", showing, diff: { area: "unstaged", path: "src/a.ts", previousPath: null } });
			return renderToStaticMarkup(<WorktreeScreen engine={engine} repository={repository} worktree={worktree} sessions={[]} status="connected" reloadTick={0} drafts={drafts} review={review} appearance="light" onBack={ignore} onReload={ignore} onSession={ignore} onWorkflowStarted={ignore} onNewWorktree={ignore} onNewBranch={ignore} onOpenElsewhere={ignore} onRemoved={ignore} place={place} restored />);
		};
		expect(draw("diff")).toContain('data-screen="diff"');
		expect(draw("diff")).toContain("src/a.ts");
		expect(draw(null)).toContain('data-action="open-history"');
		expect(draw(null)).not.toContain('data-screen="commits"');
	});

	test("with an initial session, as a tapped notification asks, it opens that session's Terminal screen", () => {
		const session: TerminalSession = {
			id: "tapped", kind: "agent", name: "Codex", repository: repository.path, worktree: worktree.id, path: worktree.path, shell: "/usr/local/bin/codex", command: "codex",
			state: { kind: "running" }, status: null, children: [],
		};
		const open = (initialSession: string | undefined, sessions: TerminalSession[]) =>
			renderToStaticMarkup(
				<WorktreeScreen engine={engine} repository={repository} worktree={worktree} sessions={sessions} openSession={initialSession} status="connected" reloadTick={0} drafts={drafts} review={review} appearance="light" onBack={ignore} onReload={ignore} onSession={ignore} onWorkflowStarted={ignore} onNewWorktree={ignore} onNewBranch={ignore} onOpenElsewhere={ignore} onRemoved={ignore} />,
			);
		// The Terminal screen asks the browser for its reduced-motion setting while it draws.
		const target = globalThis as { matchMedia?: unknown };
		const kept = target.matchMedia;
		target.matchMedia = () => ({ matches: false, addEventListener: ignore, removeEventListener: ignore });
		let markup: string;
		try {
			markup = open("tapped", [session]);
		} finally {
			target.matchMedia = kept;
		}
		expect(markup).toContain('data-screen="terminal"');
		expect(markup).toContain('data-session="tapped"');
		expect(markup).not.toContain('data-screen="worktree"');
		expect(open("other", [session])).toContain('data-screen="worktree"');
		expect(open(undefined, [session])).toContain('data-screen="worktree"');
	});

	test("a session asked to open that is not in the list shows the worktree's sessions (the Terminal screen itself draws in the browser tests)", () => {
		const markup = renderToStaticMarkup(
			<WorktreeScreen engine={engine} openSession="gone" repository={repository} worktree={worktree} sessions={[]} status="connected" reloadTick={0} drafts={drafts} review={review} appearance="light" onBack={ignore} onReload={ignore} onSession={ignore} onWorkflowStarted={ignore} onNewWorktree={ignore} onNewBranch={ignore} onOpenElsewhere={ignore} onRemoved={ignore} />,
		);
		expect(markup).toContain('data-screen="worktree"');
	});
});

describe("the Workspace list's screen and Push sheet", () => {
	const listProps = { repositories: sampleRepositories, sessions: [], tags: DEFAULT_TAGS, sidebarTags: emptySidebarTags(), rowArrangement: DEFAULT_ROW_ARRANGEMENT, pullRequests: {}, drafts: createFileDrafts(memoryDrafts()), removals: noRemovals, fetches: {}, arenas: {}, dispatches: {}, groups: emptyGroups(), engine, waitingOrder: [], problem: null, status: "connected" as const, notice: [], refreshing: false, appearance: "light" as const, colors: "full" as const, mergedName: "purple" as const };

	test("draws a row for every worktree, the repository's header with Fetch, and no sheet until a box is pressed", () => {
		const markup = withMatchMedia(() => renderToStaticMarkup(
			<WorkspaceScreen {...listProps} onRefresh={ignore} onOpen={ignore} onOpenArena={ignore} keepNotice={null} onDismissKeepNotice={ignore} onOpenPullRequest={ignore} onOpenReview={ignore} onFetch={async () => null} onNewWorktree={ignore} onIssues={ignore} folded={[]} onToggleFold={ignore} onReadAgain={ignore} vibrate={ignore} reveal={null} onRevealed={ignore} onSynced={ignore} onAddRepository={ignore} onSettings={ignore} onChangeAppearance={ignore} />,
		));
		expect(markup).toContain('data-screen="workspace"');
		expect(markup).toContain(`data-fetch="${repository.path}"`);
		expect(markup.match(/data-worktree="/g)).toHaveLength(sampleRepositories.reduce((total, each) => total + each.worktrees.length, 0));
		expect(markup).not.toContain('data-sheet="sync"');
	});

	test("Notify this phone in Settings is a switch where it can work, and a reason and steps where it cannot", () => {
		const row = (push: PushView | null) => {
			const markup = renderToStaticMarkup(<SettingsScreen orchestration={{ on: false, desktop: null, change: () => undefined }} status="connected" push={push} colors="full" onChangeColors={ignore} onBack={ignore} onDisconnect={ignore} />);
			return /<section class="push-row" data-push.*?<\/section>/.exec(markup)?.[0] ?? null;
		};
		const view = (shown: PushRow, change: Partial<PushView> = {}): PushView => ({ row: shown, busy: false, error: null, onToggle: ignore, ...change });

		const steps = row(view({ kind: "unavailable", reason: "Why not.", steps: ["First.", "Second."] }))!;
		expect(steps).toContain('data-push="unavailable"');
		expect(steps).toContain("Notify this phone");
		expect(steps).toContain("Why not.");
		expect(steps).toContain('<ol class="push-steps"><li>First.</li><li>Second.</li></ol>');
		expect(steps).not.toContain('role="switch"');

		const off = row(view({ kind: "desktop-off", reason: "Turn it on there.", steps: [] }))!;
		expect(off).toContain('data-push="desktop-off"');
		expect(off).toContain("Turn it on there.");
		expect(off).not.toContain("<ol");
		expect(off).not.toContain('role="switch"');

		const ready = row(view({ kind: "switch", on: false, ready: true }))!;
		expect(ready).toContain('role="switch"');
		expect(ready).toContain('aria-checked="false"');
		expect(ready).not.toContain("disabled");
		const waiting = row(view({ kind: "switch", on: false, ready: false }))!;
		expect(waiting).toContain('disabled=""');
		expect(waiting).toContain("Waiting for the desktop to say whether it is on.");
		expect(row(view({ kind: "switch", on: false, ready: true }, { busy: true }))).toContain('disabled=""');
		expect(row(view({ kind: "switch", on: false, ready: true }, { error: "It failed." }))).toContain('<p class="push-error" role="alert">It failed.</p>');
		expect(row(view({ kind: "unavailable", reason: "Why.", steps: [] }, { error: "It failed." }))).toContain('<p class="push-error" role="alert">It failed.</p>');
		expect(row(null)).toBeNull();
	});

	test("Workspace has the Settings gear, no notification row and no footer, and neither Disconnect nor the dictation rows", () => {
		const markup = withMatchMedia(() => renderToStaticMarkup(
			<WorkspaceScreen {...listProps} onRefresh={ignore} onOpen={ignore} onOpenArena={ignore} keepNotice={null} onDismissKeepNotice={ignore} onOpenPullRequest={ignore} onOpenReview={ignore} onFetch={async () => null} onNewWorktree={ignore} onIssues={ignore} folded={[]} onToggleFold={ignore} onReadAgain={ignore} vibrate={ignore} reveal={null} onRevealed={ignore} onSynced={ignore} onAddRepository={ignore} onSettings={ignore} onChangeAppearance={ignore} />,
		));
		expect(markup).toContain('class="settings-open" aria-label="Settings"');
		expect(markup).toContain('data-open="settings"');
		expect(markup).not.toContain("data-push");
		expect(markup).not.toContain("Notify this phone");
		expect(markup).not.toContain("<footer");
		expect(markup).not.toContain("Not now");
		expect(markup).not.toContain("Disconnect");
		expect(markup).not.toContain("data-dictation");
	});

	test("Settings always has the Notify this phone row and Disconnect, and no Not now; the demo has no row", () => {
		const settings = (push: PushView | null) => renderToStaticMarkup(<SettingsScreen orchestration={{ on: false, desktop: null, change: () => undefined }} status="connected" push={push} colors="full" onChangeColors={ignore} onBack={ignore} onDisconnect={ignore} />);
		const view = (row: PushRow): PushView => ({ row, busy: false, error: null, onToggle: ignore });
		const rows: PushRow[] = [{ kind: "unavailable", reason: "Why not.", steps: ["First."] }, { kind: "desktop-off", reason: "Turn it on there.", steps: [] }, { kind: "switch", on: true, ready: true }, { kind: "switch", on: false, ready: false }];
		for (const row of rows) {
			const markup = settings(view(row));
			expect(markup).toContain('data-screen="settings"');
			expect(markup).toContain("<h1>Settings</h1>");
			expect(markup).toContain('aria-label="Back"');
			expect(markup).toContain(`data-push="${row.kind}"`);
			expect(markup).toContain("Notify this phone");
			expect(markup).not.toContain("Not now");
			expect(markup).toContain('data-action="disconnect"');
		}
		expect(settings(view(rows[0]!))).toContain("Why not.");
		expect(settings(view(rows[2]!))).toContain('aria-checked="true"');
		const demo = settings(null);
		expect(demo).not.toContain("data-push");
		expect(demo).toContain('data-action="disconnect"');
	});

	test("the Push host draws nothing until the sheet is built", () => {
		const markup = renderToStaticMarkup(<PushSheetHost engine={engine} pushing={{ key: 1, repository, worktree }} onSynced={ignore} onClose={ignore} />);
		expect(markup).toBe("");
	});
});
