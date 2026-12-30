import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRepositoryReader } from "../src/bun/repository-reader";
import { unseenStatuses } from "../src/mainview/seen-status";
import { summarizeStatuses } from "../src/shared/session-status";
import { describeRepositoryHead } from "../src/mainview/repository-head-format";
import { type RowLook, describeWorktreeRow, markersAt, withRowDefaults } from "../src/mainview/components/WorktreeRow";
import { describeRepositoryPullRequestProblem, describeWorktreePullRequestProblem } from "../src/mainview/pull-request-format";
import { pullRequestStateWord } from "../src/mainview/row-progress-format";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { appearanceTheme } from "../src/phone/appearance";
import { WorkspaceList, type WorkspaceListProps } from "../src/phone/screens/WorkspaceRows";
import { phoneRowLook, phonePullLine } from "../src/phone/workspace-rows";
import type { Repository, Worktree } from "../src/shared/model";
import type { PullRequest, PullRequestList } from "../src/shared/pull-requests";
import { emptyGroups } from "../src/shared/repository-groups";
import type { TerminalSession } from "../src/shared/terminal";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";
import { NO_DRAG } from "../src/phone/move-held";
import { windows } from "./support/runtime";
import { git, isolatedEnvironment, ready, realTimber } from "./support/timber";

/*
 * The Workspace list's rows against the desktop's (issue 464): real temporary repositories, the rows the phone draws,
 * and the look the desktop's own `describeWorktreeRow(withRowDefaults(...))` works out for the same worktree. What a
 * row says must be what the desktop's look says, so the test reads the look's own parts, not words of its own.
 */

const ISOLATED = {
	GIT_CONFIG_GLOBAL: "", GIT_CONFIG_NOSYSTEM: "1",
	GIT_AUTHOR_NAME: "Timber Test", GIT_AUTHOR_EMAIL: "test@example.invalid", GIT_COMMITTER_NAME: "Timber Test", GIT_COMMITTER_EMAIL: "test@example.invalid",
};
Object.assign(process.env, ISOLATED);

const pull = (number: number): PullRequest => ({
	number, url: `https://github.com/example/mine/pull/${number}`, title: "Add the sample", state: "open", baseBranch: "main",
	checks: { summary: "passing", passing: 2, failing: 0, pending: 0, runs: [] }, review: "review-required", reviewers: [], reviewersComplete: true, description: "", viewerIsAuthor: null,
});

const agent = (worktree: Worktree, id: string, name: string): TerminalSession => ({
	id, kind: "agent", name, repository: "", worktree: worktree.id, path: worktree.path, shell: "/bin/sh", command: "claude",
	state: { kind: "running" }, status: { state: "working", kind: null, progress: null, app: null, title: null, message: null }, children: [],
}) as unknown as TerminalSession;

/** The visible text of markup: its tags gone, its spaces folded. */
const textOf = (markup: string) => markup.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
/** The first element, going down a rendered tree and into the components that have no state, for which `wanted` is true. */
function findElement(node: ReactNode, wanted: (props: Record<string, unknown>) => boolean): ReactElement<Record<string, unknown>> | undefined {
	if (Array.isArray(node)) return node.map(child => findElement(child, wanted)).find(found => found !== undefined);
	if (typeof node !== "object" || node === null || !("props" in node)) return undefined;
	const element = node as ReactElement<Record<string, unknown>>;
	if (wanted(element.props)) return element;
	if (typeof element.type === "function") return findElement((element.type as (props: unknown) => ReactNode)(element.props), wanted);
	return findElement(element.props.children as ReactNode, wanted);
}
const attributes = (markup: string, attribute: string) => [...markup.matchAll(new RegExp(`${attribute}="([^"]*)"`, "g"))].map(found => found[1]!);

describe.skipIf(windows || realTimber === null)("the phone's rows say what the desktop's rows say", () => {
	let folder: string;
	let mine: string;
	let feature: string;
	let local: string;
	let idle: string;
	let gone: string;
	let before: string[];
	let repository: Repository;

	const commit = (cwd: string, file: string, text: string) => {
		writeFileSync(join(cwd, file), text);
		git(cwd, "add", file);
		git(cwd, "commit", "-q", "-m", `Change ${file}`);
	};

	// Made once: it creates the home folder Timber runs with.
	let made: Record<string, string | undefined> | undefined;
	const environment = () => (made ??= isolatedEnvironment(folder));
	/** The repository as the app's loader reads it, with the installed Timber: its saved bases, base counts, sync, and uncommitted changes. */
	const listed = async (): Promise<Repository> => (await createRepositoryReader(async () => ready(realTimber!), environment()).reload(mine))!;
	const timber = (...args: string[]) => {
		const run = Bun.spawnSync([realTimber!, ...args], { cwd: mine, env: environment(), stdout: "pipe", stderr: "pipe" });
		if (run.exitCode !== 0) throw new Error(`timber ${args.join(" ")} failed: ${run.stderr.toString()}`);
	};
	const worktreeOf = (branch: string) => repository.worktrees.find(worktree => worktree.branch === branch)!;
	/** Every ref and every worktree's status: what reading must leave as it was. */
	const fingerprint = () => [git(mine, "for-each-ref", "--format=%(refname) %(objectname)"), ...[mine, feature, local, idle, gone].map(path => git(path, "status", "--porcelain"))];

	beforeAll(async () => {
		folder = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-rows-")));
		const remote = join(folder, "remote.git");
		const theirs = join(folder, "theirs");
		mine = join(folder, "mine");
		feature = join(folder, "mine-feature");
		local = join(folder, "mine-local");
		idle = join(folder, "mine-idle");
		gone = join(folder, "mine-gone");
		git(folder, "init", "-q", "--bare", "-b", "main", remote);
		git(folder, "clone", "-q", remote, theirs);
		git(theirs, "checkout", "-q", "-b", "main");
		commit(theirs, "readme.md", "one\n");
		git(theirs, "push", "-q", "origin", "main", "main:feature");
		git(folder, "clone", "-q", remote, mine);
		git(mine, "branch", "-q", "--track", "feature", "origin/feature");
		git(mine, "worktree", "add", "-q", feature, "feature");
		// A branch ahead of its upstream, one never published, and uncommitted changes in the primary checkout.
		commit(feature, "feature.md", "ahead\n");
		git(mine, "worktree", "add", "-q", "-b", "local", local, "main");
		commit(local, "local.md", "local only\n");
		git(mine, "worktree", "add", "-q", "-b", "idle", idle, "main");
		// A branch whose upstream was deleted on the remote and pruned here.
		git(mine, "worktree", "add", "-q", "-b", "gone", gone, "main");
		git(gone, "push", "-q", "-u", "origin", "gone");
		git(mine, "push", "-q", "origin", "--delete", "gone");
		git(mine, "fetch", "-q", "--prune", "origin");
		// The base moves after the feature branch was made from it, which has its own commit: one ahead, one behind its saved base.
		commit(mine, "moved.md", "base moved\n");
		repository = await listed();
		timber("base", "--set", "refs/heads/main", "feature");
		writeFileSync(join(mine, "readme.md"), "changed\n");
		writeFileSync(join(mine, "new.txt"), "new\n");
		before = fingerprint();
		repository = await listed();
	});
	afterAll(() => rmSync(folder, { recursive: true, force: true }));

	const found = (): PullRequestList => ({ ok: true, host: "github", worktrees: [{ path: feature, branch: "feature", outcome: "found", pullRequest: pull(447) }, { path: mine, branch: "main", outcome: "found", pullRequest: { ...pull(12), state: "merged" } }] });
	const props = (over: Partial<WorkspaceListProps> = {}): WorkspaceListProps => ({
		repositories: [repository], sessions: [], tags: DEFAULT_TAGS, sidebarTags: emptySidebarTags(), pullRequests: { [mine]: found() }, fetches: {}, arenas: {}, dispatches: {}, groups: emptyGroups(),
		fetchAsked: new Set(), fetchNotes: {}, connected: true, now: Date.now(), onOpen: () => undefined, onOpenArena: () => undefined, onOpenPullRequest: () => undefined, onOpenReview: () => undefined, onPush: () => undefined, onFetch: () => undefined, onNewWorktree: () => undefined, onIssues: () => {}, removals: [], permissions: null, cleanUpAsked: null, onCleanUp: () => undefined, folded: [], onToggleFold: () => undefined, theme: appearanceTheme("light", false), look: NO_DRAG, onPress: () => undefined, ...over,
	});
	/** One worktree's markup of the list. */
	const rowMarkup = (markup: string, worktree: Worktree) => {
		const start = markup.indexOf(`data-worktree-path="${worktree.path}"`);
		const next = markup.indexOf('data-worktree-path="', start + 1);
		return markup.slice(start, next === -1 ? undefined : next);
	};

	/** What the desktop's look says, in the order the phone draws it: the name and its markers, the second line, then the push box. */
	function expectedText(look: RowLook, replaced: ReadonlySet<string>, push: string | null): string {
		const markerText = (marker: ReturnType<typeof markersAt>[number]) => {
			if (marker.kind !== "pull-request" || look.pullMarker === null) return marker.text;
			const word = pullRequestStateWord(look.pullMarker.state, look.progress);
			return word === null ? `#${look.pullMarker.number}` : `#${look.pullMarker.number} ${word}`;
		};
		const at = (place: Parameters<typeof markersAt>[1]) => markersAt(look, place, new Set()).filter(marker => !replaced.has(marker.kind)).map(markerText);
		// An agent's mark is its icon or its letters; a count follows for the rest and for the other sessions.
		const { shown, hidden, others } = look.running;
		const marks = [...shown.map(mark => mark.initial), ...(hidden.count > 0 ? [`+${hidden.count}`] : []), ...(others > 0 ? [String(others)] : [])].filter(word => word !== "");
		return [look.name, ...at("branch"), look.lead.text, ...at("state"), ...at("pull-request"), ...marks, ...at("changes"), ...(push === null ? [] : [push])].join(" ");
	}

	test("each row's text is the desktop look's name, lead, shown markers and push control, over real repositories", () => {
		const sessions = [agent(worktreeOf("feature"), "s1", "Claude Code")];
		const markup = renderToStaticMarkup(<WorkspaceList {...props({ sessions })} />);
		for (const worktree of repository.worktrees) {
			const row = phoneRowLook(worktree, found(), sessions);
			// The desktop's own look, built the way its row builds it, with the sync controls the sidebar's row has.
			const desktop = describeWorktreeRow(withRowDefaults({ worktree, selected: false, onSelect: () => undefined, pullRequest: row.entry, pullRequestHost: "github", sessions: row.sessions, onSyncAction: () => undefined }));
			const push = desktop.syncControls.find(control => control.action === "push");
			expect(row.push?.control.text).toBe(push?.text);
			expect(attributes(rowMarkup(markup, worktree), "data-worktree-path")).toEqual([worktree.path]);
			const sessionWords = attributes(rowMarkup(markup, worktree), 'class="row-agent-button" data-session="[^"]*" aria-label');
			expect(sessionWords).toEqual(desktop.running.shown.map(mark => mark.words));
			// The pull control the sidebar shows beside a row's behind marker is not on the phone: its behind marker stays.
			const phoneReplaced = new Set(push === undefined ? [] : ["ahead"]);
			const phoneText = textOf(rowMarkup(markup, worktree));
			// Markup folds every kind of space, as a reader sees it: so does the expectation.
			const wanted = expectedText(desktop, phoneReplaced, push?.text ?? null).replace(/\s+/g, " ");
			expect(phoneText).toContain(wanted);
		}
		// The kinds, the local-only note, the uncommitted counts, and the push box really are in the rows.
		const [primary, linked, idled, goneRow] = ["main", "feature", "idle", "gone"].map(branch => textOf(rowMarkup(markup, worktreeOf(branch))));
		expect(primary).toContain("Primary checkout");
		expect(primary).toContain("1M 1U");
		expect(linked).toContain("PR #447");
		expect(linked).toContain("checks pass");
		expect(idled).toContain("local only");
		// What only the real loader reads: the base counts against a saved base, and an upstream that is gone.
		expect(worktreeOf("feature").baseCounts).toEqual({ kind: "counted", ahead: 1, behind: 1 });
		expect(linked).toContain("1 ahead, 1 behind base");
		expect(goneRow).toContain("upstream gone");
		// Reading and drawing leave every ref and every folder as they were.
		expect(fingerprint()).toEqual(before);
	});

	test("the Orchestration row counts a quick fix that needs you, by the dispatches read (issue 1233)", () => {
		const worktree = worktreeOf("feature");
		const session = { ...agent(worktree, "s1", "Claude Code"), status: { state: "blocked", kind: "permission", progress: null, app: null, title: null, message: null } } as TerminalSession;
		const fix = { branch: "feature", brief: "Do it", agent: "Claude Code", workflow: null, worktree: worktree.path };
		const state = { repository: mine, starting: [], failures: [], workers: [fix], queue: [], limit: 3, taken: 1, notOffered: [] };
		const row = (dispatches: WorkspaceListProps["dispatches"]) => renderToStaticMarkup(<WorkspaceList {...props({ sessions: [session], arenas: { [mine]: { state: "listed", arenas: [] } }, onOrchestration: () => undefined, dispatches })} />);
		expect(row({ [mine]: state })).toContain("Orchestration of mine, 1 needs you");
		expect(row({})).not.toContain("Orchestration of mine, 1 needs you");
	});

	test("the Landing row is last, under Orchestration or Issues, and says when the landing wants the person (issue 1549)", () => {
		const draw = (over: Partial<WorkspaceListProps>) => renderToStaticMarkup(<WorkspaceList {...props(over)} />);
		const rows = (markup: string) => attributes(markup, "data-repository-row");
		const landing = (phase: string) => ({ [mine]: { landing: { phase } } }) as unknown as NonNullable<WorkspaceListProps["landings"]>;
		const on = { onLanding: () => undefined, landings: landing("combining") };
		expect(rows(draw(on))).toEqual(["issues", "landing"]);
		expect(rows(draw({ ...on, onOrchestration: () => undefined }))).toEqual(["issues", "orchestration", "landing"]);
		expect(rows(draw({ onLanding: () => undefined }))).toEqual(["issues"]);
		expect(draw(on)).toContain('aria-label="Mass-merge of mine"');
		expect(draw({ ...on, landings: landing("ready") })).toContain("Mass-merge of mine, is ready for your approval");
		expect(draw({ ...on, landings: landing("stopped") })).toContain("Mass-merge of mine, is stopped");
	});

	test("the push box opens the Push sheet, and says Publish for a branch never published", () => {
		const [linked, unpublished, idled] = ["feature", "local", "idle"].map(worktreeOf);
		const box = (worktree: Worktree) => phoneRowLook(worktree, found(), []).push;
		expect(box(linked!)?.button.label).toBe("Push");
		expect(box(unpublished!)?.button.label).toBe("Publish");
		// The primary checkout moved its base by a commit that is not pushed: it has a Push box too.
		expect(box(worktreeOf("main"))?.control.text).toBe("1");
		// Never published and nothing to publish: only the note says so.
		expect(box(idled!)).toBeNull();
		const markup = renderToStaticMarkup(<WorkspaceList {...props()} />);
		expect(markup.match(/row-sync-button/g)).toHaveLength(3);
		expect(rowMarkup(markup, linked!)).toContain('aria-label="Push"');
		expect(rowMarkup(markup, unpublished!)).toContain('aria-label="Publish"');
	});

	test("pull requests that cannot be read show the desktop's problem text, on the header and on each row", () => {
		const list: PullRequestList = { ok: false, message: "Timber is not ready." };
		const markup = renderToStaticMarkup(<WorkspaceList {...props({ pullRequests: { [mine]: list } })} />);
		const header = describeRepositoryPullRequestProblem(list)!;
		expect(markup).toContain(`<span class="group-flag pulls-failed" title="${header.tooltip}">${header.text}</span>`);
		for (const worktree of repository.worktrees) {
			const problem = describeWorktreePullRequestProblem(list, null)!;
			expect(textOf(rowMarkup(markup, worktree))).toContain(problem.text);
		}
		// Read, and none found for a worktree: no problem.
		expect(renderToStaticMarkup(<WorkspaceList {...props()} />)).not.toContain("pulls-failed");
	});

	test("the header says what the desktop's does: the worktree count, a failed fetch, and Fetch for the repository", () => {
		const fetches = { [mine]: { repository: mine, fetching: false, lastFetched: 1000, failure: { kind: "offline" as const, message: "no route", at: 2000 } } };
		const now = 3000;
		const head = describeRepositoryHead({ repository, fetch: fetches[mine], pullRequests: found(), now, fetchAsked: false });
		const markup = renderToStaticMarkup(<WorkspaceList {...props({ fetches, now })} />);
		expect(markup).toContain(`<span class="group-count">${repository.worktrees.length}</span>`);
		expect(head.fetchMarker?.text).toBe("offline");
		expect(markup).toContain(`<span class="group-flag fetch-failed" title="${head.fetchMarker!.tooltip}">offline</span>`);
		expect(markup).toContain(`data-fetch="${mine}" aria-label="${head.fetchLabel}"`);
		const fetching = renderToStaticMarkup(<WorkspaceList {...props({ fetchAsked: new Set([mine]) })} />);
		expect(fetching).toContain('aria-busy="true" aria-disabled="true"');
		expect(renderToStaticMarkup(<WorkspaceList {...props({ connected: false })} />)).toContain('aria-disabled="true"');
		expect(renderToStaticMarkup(<WorkspaceList {...props({ repositories: [{ ...repository, available: false, worktrees: [] }] })} />)).toContain("unavailable");
	});

	test("the + comes after Fetch, says what the desktop's does, opens New worktree, and is off while not connected", () => {
		const head = describeRepositoryHead({ repository, fetch: undefined, pullRequests: found(), now: 3000, fetchAsked: false });
		const markup = renderToStaticMarkup(<WorkspaceList {...props()} />);
		expect(markup.indexOf("group-new")).toBeGreaterThan(markup.indexOf("group-fetch"));
		expect(markup).toContain(`data-new-worktree="${mine}" aria-label="${head.newWorktreeLabel}" title="${head.newWorktreeLabel}"`);
		expect(markup.match(/<button[^>]*group-new[^>]*>/)![0]).not.toContain("aria-haspopup");
		// A repository that is not there has neither button; one whose worktrees could not be listed keeps its +.
		const unavailable = renderToStaticMarkup(<WorkspaceList {...props({ repositories: [{ ...repository, available: false, worktrees: [] }] })} />);
		expect(unavailable).not.toContain("group-new");
		expect(unavailable).not.toContain("group-fetch");
		expect(renderToStaticMarkup(<WorkspaceList {...props({ repositories: [{ ...repository, failure: "x" }] })} />)).toContain("group-new");
		const off = renderToStaticMarkup(<WorkspaceList {...props({ connected: false })} />);
		expect(off).toContain(`data-new-worktree="${mine}" aria-label="${head.newWorktreeLabel}" title="Not connected to Timber, so no worktree can be made." aria-disabled="true"`);
		expect(markup).toContain('aria-disabled="false"');
		// Pressed: it opens that repository's New worktree, and while off it does nothing.
		const opened: string[] = [];
		const press = (over: Partial<WorkspaceListProps>) => (findElement(WorkspaceList(props({ onNewWorktree: path => opened.push(path), ...over })), each => each["data-new-worktree"] === mine)!.props.onClick as () => void)();
		press({});
		expect(opened).toEqual([mine]);
		press({ connected: false });
		expect(opened).toEqual([mine]);
	});

	describe("folding a repository (issue 861)", () => {
		/** An agent of the repository, in its worktree, with this status. */
		const inRepository = (id: string, state: string, children: unknown[] = []) => {
			const base = agent(worktreeOf("feature"), id, "Claude Code");
			return { ...base, repository: mine, status: { ...base.status!, state }, children } as unknown as TerminalSession;
		};
		const button = (markup: string) => markup.match(/<button[^>]*repository-fold[^>]*>/)![0];
		const foldButton = (markup: string) => markup.slice(markup.indexOf("<button type=\"button\" class=\"repository-fold\""), markup.indexOf("</button>") + "</button>".length);
		const blocked = { id: "sub/1", state: "blocked", kind: null, progress: null, app: null, title: null, message: null };

		test("the header's arrow and name are one button that says whether it is open, with the desktop's chevron turned down when open", () => {
			const open = renderToStaticMarkup(<WorkspaceList {...props()} />);
			expect(button(open)).toContain('aria-expanded="true"');
			expect(foldButton(open)).toContain('class="chevron open"');
			expect(foldButton(open)).toContain('<path d="M3.5 2 6.5 5 3.5 8"></path>');
			const folded = renderToStaticMarkup(<WorkspaceList {...props({ folded: [mine] })} />);
			expect(button(folded)).toContain('aria-expanded="false"');
			expect(foldButton(folded)).toContain('class="chevron"');
			expect(foldButton(folded)).not.toContain("chevron open");
			// Its name is the repository's: the text of the button is the name, and the arrow is hidden from a screen reader.
			expect(textOf(foldButton(open))).toBe(repository.name);
			expect(foldButton(open)).toContain('<svg class="chevron open" aria-hidden="true"');
			// The worktree count, Fetch, and + stay outside it.
			for (const outside of ["group-count", "group-fetch", "group-new"]) expect(foldButton(open)).not.toContain(outside);
		});

		test("an open repository shows no summary, and a folded one shows no worktree rows", () => {
			const sessions = [inRepository("s1", "needs-you")];
			const open = renderToStaticMarkup(<WorkspaceList {...props({ sessions })} />);
			expect(open).not.toContain("group-status");
			expect(open).not.toContain("Agents:");
			expect(button(open)).not.toContain("aria-describedby");
			expect(open).toContain("data-worktree-path=");
			const folded = renderToStaticMarkup(<WorkspaceList {...props({ sessions, folded: [mine] })} />);
			expect(folded).not.toContain("data-worktree-path=");
			expect(folded).not.toContain("worktree-row");
			// The header's count, Fetch and + remain.
			expect(folded).toContain(`<span class="group-count">${repository.worktrees.length}</span>`);
			expect(folded).toContain("group-fetch");
			expect(folded).toContain("group-new");
		});

		test("folded, it sums up the agents inside as the desktop does, in the color of the most urgent, and says so to a screen reader without it being the name", () => {
			const sessions = [inRepository("s1", "needs-you"), inRepository("s2", "working"), { ...inRepository("s3", "working"), repository: "/elsewhere" } as TerminalSession];
			const markup = renderToStaticMarkup(<WorkspaceList {...props({ sessions, folded: [mine] })} />);
			const words = summarizeStatuses(unseenStatuses(sessions.slice(0, 2), {}));
			expect(words).toBe("1 needs you, 1 working");
			expect(markup).toContain(`<span class="group-status status-needs-you" aria-hidden="true">${words}</span>`);
			// The name stays the repository's; the words are its description, in a hidden span tied to the button by id.
			expect(textOf(markup.slice(markup.indexOf("<button"), markup.indexOf("</button>"))).replace(words, "").trim()).toBe(repository.name);
			const id = button(markup).match(/aria-describedby="([^"]+)"/)![1]!;
			expect(markup).toContain(`<span id="${id}" hidden="">Agents: ${words}.</span>`);
			// A space would end the id, so a path with one is encoded.
			const spaced = { ...repository, path: "/work/my repo" };
			const spacedMarkup = renderToStaticMarkup(<WorkspaceList {...props({ repositories: [spaced], sessions: [{ ...sessions[0]!, repository: spaced.path }], folded: [spaced.path] })} />);
			expect(button(spacedMarkup).match(/aria-describedby="([^"]+)"/)![1]).not.toContain(" ");
			// The summary is outside the name.
			expect(markup).toContain(`<span class="repository-name">${repository.name}</span><span class="group-status`);
		});

		test("a child task that needs you counts as the agent needing you, and Done and Error stay counted while unread", () => {
			const withTask = renderToStaticMarkup(<WorkspaceList {...props({ sessions: [inRepository("s1", "working", [blocked])], folded: [mine] })} />);
			expect(withTask).toContain("1 needs you");
			expect(withTask).toContain("status-needs-you");
			const done = renderToStaticMarkup(<WorkspaceList {...props({ sessions: [inRepository("s1", "done"), inRepository("s2", "error")], folded: [mine] })} />);
			expect(done).toContain("1 error, 1 done");
			expect(done).toContain("status-error");
		});

		test("a Done or Error read on the desktop or a phone (`seen`) is left out of the folded summary, and its row's mark is quiet (issue 815)", () => {
			const read = { ...inRepository("s1", "done"), seen: "done" } as TerminalSession;
			const folded = renderToStaticMarkup(<WorkspaceList {...props({ sessions: [read, inRepository("s2", "error")], folded: [mine] })} />);
			expect(folded).toContain("1 error");
			expect(folded).not.toContain("done");
			// A task that needs you is never left out, even of a read Done.
			const withTask = { ...inRepository("s3", "done", [blocked]), seen: "done" } as TerminalSession;
			expect(renderToStaticMarkup(<WorkspaceList {...props({ sessions: [withTask], folded: [mine] })} />)).toContain("1 needs you");
			// A read mark of another state does not count: the agent is working again.
			const stale = { ...inRepository("s4", "working"), seen: "done" } as TerminalSession;
			expect(renderToStaticMarkup(<WorkspaceList {...props({ sessions: [stale], folded: [mine] })} />)).toContain("1 working");
			// Open, the row's mark draws quiet, with the desktop's words for it.
			const open = renderToStaticMarkup(<WorkspaceList {...props({ sessions: [read] })} />);
			expect(open).toMatch(/row-agent status-done[^"]* seen/);
			expect(open).toContain("Claude Code: Done, seen");
			const unread = renderToStaticMarkup(<WorkspaceList {...props({ sessions: [inRepository("s5", "done")] })} />);
			expect(unread).not.toMatch(/row-agent status-done[^"]* seen/);
		});

		test("a folded repository whose agents have nothing to sum up shows no summary", () => {
			const markup = renderToStaticMarkup(<WorkspaceList {...props({ folded: [mine] })} />);
			expect(markup).not.toContain("group-status");
			expect(markup).not.toContain("Agents:");
			expect(markup).not.toContain("summarized");
			expect(renderToStaticMarkup(<WorkspaceList {...props({ sessions: [inRepository("s1", "needs-you")], folded: [mine] })} />)).toContain('class="repository-head summarized"');
		});

		test("folded, a failure to list the worktrees is still said, and the missing-folder words are not; unavailable still has the button", () => {
			const failed = renderToStaticMarkup(<WorkspaceList {...props({ repositories: [{ ...repository, failure: "timber ls failed: boom" }], folded: [mine] })} />);
			expect(failed).toContain('<p class="repository-problem">timber ls failed: boom</p>');
			const missing = { ...repository, available: false, worktrees: [] };
			const gone = renderToStaticMarkup(<WorkspaceList {...props({ repositories: [missing], folded: [mine] })} />);
			expect(gone).not.toContain("repository-problem");
			expect(gone).toContain("unavailable");
			expect(button(gone)).toContain('aria-expanded="false"');
			// Open, it says why the folder shows nothing, and has the button too.
			const goneOpen = renderToStaticMarkup(<WorkspaceList {...props({ repositories: [missing] })} />);
			expect(goneOpen).toContain("The folder is missing");
			expect(button(goneOpen)).toContain('aria-expanded="true"');
			// A failed one that is open lists nothing but the failure, as before.
			expect(renderToStaticMarkup(<WorkspaceList {...props({ repositories: [{ ...repository, failure: "x" }] })} />)).toContain('<p class="repository-problem">x</p>');
		});

		test("a tap on the button calls onToggleFold with the repository's path and does nothing else, and the + still only opens New worktree", () => {
			const toggled: string[] = [];
			const opened: string[] = [];
			const handlers = { onToggleFold: (path: string) => toggled.push(path), onNewWorktree: (path: string) => opened.push(path) };
			(findElement(WorkspaceList(props(handlers)), each => each["data-fold"] === mine)!.props.onClick as () => void)();
			expect(toggled).toEqual([mine]);
			expect(opened).toEqual([]);
			(findElement(WorkspaceList(props(handlers)), each => each["data-new-worktree"] === mine)!.props.onClick as () => void)();
			expect(toggled).toEqual([mine]);
			expect(opened).toEqual([mine]);
		});

		test("a group folds by its header button, keyed apart from any repository path, and a folded group draws nothing inside", () => {
			const groups = { groups: [{ id: "g1", name: "Work", parent: null }], membership: { [mine]: "g1" } } as unknown as ReturnType<typeof emptyGroups>;
			const open = renderToStaticMarkup(<WorkspaceList {...props({ groups })} />);
			expect(open).toContain('data-fold="group:g1" aria-label="Group Work" aria-expanded="true"');
			expect(open).toContain("data-worktree-path=");
			const toggled: string[] = [];
			const handlers = { groups, onToggleFold: (path: string) => toggled.push(path) };
			(findElement(WorkspaceList(props(handlers)), each => each["data-fold"] === "group:g1")!.props.onClick as () => void)();
			expect(toggled).toEqual(["group:g1"]);
			const folded = renderToStaticMarkup(<WorkspaceList {...props({ groups, folded: ["group:g1"] })} />);
			expect(folded).toContain('data-fold="group:g1" aria-label="Group Work" aria-expanded="false"');
			expect(folded).not.toContain("data-repository=");
			expect(folded).not.toContain("data-worktree-path=");
			// The count stays, so a folded group still says how many repositories it holds.
			expect(folded).toContain('<span class="repository-group-count">1</span>');
		});

		test("a group's name stays a button of its own beside the arrow, which opens its sheet (issue 912)", () => {
			const groups = { groups: [{ id: "g1", name: "Work", parent: null }], membership: { [mine]: "g1" } } as unknown as ReturnType<typeof emptyGroups>;
			const markup = renderToStaticMarkup(<WorkspaceList {...props({ groups })} />);
			expect(markup).toContain('<div class="repository-group-header" data-press="group" data-press-group="g1"><button type="button" class="group-fold"');
			expect(markup).toContain('</button><button type="button" class="repository-group-name" data-group-color="g1" aria-label="Work, no color. Press to change it.">Work</button>');
		});

		test("a repository path that is a group's id does not fold the group", () => {
			const groups = { groups: [{ id: "g1", name: "Work", parent: null }], membership: { [mine]: "g1" } } as unknown as ReturnType<typeof emptyGroups>;
			expect(renderToStaticMarkup(<WorkspaceList {...props({ groups, folded: ["g1"] })} />)).toContain("data-worktree-path=");
		});

		test("a folded group sums up the agents inside it at any depth, as a folded repository does, in the status color of the most urgent", () => {
			const inner = { ...repository, path: `${mine}-inner`, name: "inner" };
			const groups = { groups: [{ id: "g1", name: "Work" }, { id: "g2", name: "Inner", parent: "g1" }], membership: { [mine]: "g1", [inner.path]: "g2" } } as unknown as ReturnType<typeof emptyGroups>;
			const waiting = { id: "s1", kind: "agent", name: "Claude Code", repository: inner.path, worktree: "x", path: inner.path, command: "", shell: "/usr/bin/claude", state: { kind: "running" }, status: { state: "needs-you", kind: null, progress: null, app: null, title: null, message: null }, children: [] } as unknown as TerminalSession;
			const markup = renderToStaticMarkup(<WorkspaceList {...props({ repositories: [repository, inner], groups, sessions: [waiting], folded: ["group:g1"] })} />);
			expect(markup).toContain('class="group-status status-needs-you"');
			expect(markup).toContain("1 needs you");
			expect(markup).toContain("Agents: 1 needs you.");
			// Open, there is no summary on the header.
			expect(renderToStaticMarkup(<WorkspaceList {...props({ repositories: [repository, inner], groups, sessions: [waiting] })} />)).not.toContain("group-status");
		});

		test("a folded group shows the desktop's check flag for a repository inside that is unavailable or failed, and an open one does not", () => {
			const groups = { groups: [{ id: "g1", name: "Work" }], membership: { [mine]: "g1" } } as unknown as ReturnType<typeof emptyGroups>;
			const broken = { ...repository, failure: "boom" };
			const folded = renderToStaticMarkup(<WorkspaceList {...props({ repositories: [broken], groups, folded: ["group:g1"] })} />);
			expect(folded).toContain('class="group-flag repository-group-check"');
			expect(folded).toContain("A repository in this group needs a look.");
			expect(renderToStaticMarkup(<WorkspaceList {...props({ repositories: [broken], groups })} />)).not.toContain("repository-group-check");
			expect(renderToStaticMarkup(<WorkspaceList {...props({ groups, folded: ["group:g1"] })} />)).not.toContain("repository-group-check");
		});
	});

	describe("More, for a screen reader and a keyboard (issue 913)", () => {
		const groups = { groups: [{ id: "g1", name: "Work" }], membership: { [mine]: "g1" } } as unknown as ReturnType<typeof emptyGroups>;

		test("every repository header, group header, and worktree row has one, named for what it opens, outside the header and any other button", () => {
			const markup = renderToStaticMarkup(<WorkspaceList {...props({ groups })} />);
			const buttons = [...markup.matchAll(/<button[^>]*data-move="([^"]+)"[^>]*>/g)];
			const kinds = buttons.map(match => match[1]!.split(":")[0]);
			expect(kinds.filter(kind => kind === "group")).toHaveLength(1);
			expect(kinds.filter(kind => kind === "repository")).toHaveLength(1);
			expect(kinds.filter(kind => kind === "worktree")).toHaveLength(repository.worktrees.length);
			for (const match of buttons) expect(match[0]).toContain('class="more-button"');
			for (const match of buttons) expect(match[0]).toContain('aria-haspopup="dialog"');
			expect(markup).toContain('aria-label="More for Work"');
			expect(markup).toContain(`aria-label="More for ${repository.name}"`);
			expect(markup).toContain(` in ${repository.name}"`);
			// No button is inside another, and a header ends before its More.
			expect(markup).not.toMatch(/<button(?:(?!<\/button>)[\s\S])*<button/);
			expect(markup).toMatch(new RegExp(`</div><button type="button" class="more-button" data-move="repository:${mine}"`));
		});

		test("a press opens the sheet of that thing, and says which button to give the focus back to", () => {
			const opened: unknown[] = [];
			const tree = WorkspaceList(props({ groups, onPress: (target, opener) => opened.push([target, opener]) }));
			const press = (attribute: string, value: string) => (findElement(tree, each => each[attribute] === value)!.props.onClick as (event: unknown) => void)({ currentTarget: value });
			press("data-move", "group:g1");
			press("data-move", `worktree:${mine}`);
			press("data-group-color", "g1");
			expect(opened).toEqual([
				[{ kind: "group", group: "g1" }, "group:g1"],
				[{ kind: "worktree", repository: mine, worktree: mine }, `worktree:${mine}`],
				[{ kind: "group", group: "g1" }, "g1"],
			]);
		});

		test("what a drag draws: the lifted thing and the mark of where it would land are on the sections and rows, as attributes", () => {
			const look = { lifted: { kind: "worktree" as const, repository: mine, path: mine }, mark: { on: "repository" as const, id: mine, drop: "before" as const } };
			const markup = renderToStaticMarkup(<WorkspaceList {...props({ look })} />);
			expect(markup).toContain(`data-repository="${mine}" data-drop="before"`);
			expect(markup).toMatch(new RegExp(`data-worktree-path="${mine}"[^>]*data-lifted="true"`));
			expect(renderToStaticMarkup(<WorkspaceList {...props()} />)).not.toContain("data-lifted");
		});
	});

	test("repositories sit under their groups with the desktop's count", () => {
		const other = { ...repository, path: `${mine}-other`, name: "other" };
		const groups = { groups: [{ id: "g1", name: "Work", parent: null }, { id: "g2", name: "Inner", parent: "g1" }], membership: { [mine]: "g1", [other.path]: "g2" } } as unknown as ReturnType<typeof emptyGroups>;
		const markup = renderToStaticMarkup(<WorkspaceList {...props({ repositories: [repository, other], groups })} />);
		expect(attributes(markup, "data-group")).toEqual(["g1", "g2"]);
		// The count is the repositories inside at any depth, as the sidebar's header says.
		expect(markup).toContain('>Work</button><span class="repository-group-count">2</span>');
		expect(markup).toContain('>Inner</button><span class="repository-group-count">1</span>');
		expect(markup.indexOf('data-group="g2"')).toBeGreaterThan(markup.indexOf(`data-repository="${mine}"`));
	});

	test("repositories in no group come after the groups, as in the sidebar (issue 759)", () => {
		const loose = { ...repository, path: `${mine}-loose`, name: "loose" };
		const groups = { groups: [{ id: "g1", name: "Work" }], membership: { [mine]: "g1" } };
		const markup = renderToStaticMarkup(<WorkspaceList {...props({ repositories: [loose, repository], groups })} />);
		expect(attributes(markup, "data-repository")).toEqual([mine, loose.path]);
		expect(markup.indexOf('data-group="g1"')).toBeLessThan(markup.indexOf(`data-repository="${loose.path}"`));
	});

	test("a worktree with files in conflict shows the desktop's red merge conflicts flag, with its sentence (issue 839)", () => {
		const conflicted = { ...worktreeOf("idle"), conflicts: { files: 2, operation: "rebase" as const } };
		const markup = renderToStaticMarkup(<WorkspaceList {...props({ repositories: [{ ...repository, worktrees: repository.worktrees.map(worktree => worktree.path === idle ? conflicted : worktree) }] })} />);
		const flag = phoneRowLook(conflicted, found(), []).look.shown.find(marker => marker.kind === "merge-conflicts")!;
		expect(flag.text).toBe("merge conflicts");
		expect(rowMarkup(markup, conflicted)).toContain(`<span class="row-flag failing" title="${flag.tooltip}" aria-hidden="true">merge conflicts</span>`);
		expect(rowMarkup(markup, worktreeOf("local"))).not.toContain("merge conflicts");
	});

	test("a worktree mid-rebase keeps its branch's name, with the desktop's rebasing flag (issue 1544)", () => {
		const rebasing = { ...worktreeOf("idle"), branch: null, detached: true, sync: null, rebasing: "idle" };
		const markup = renderToStaticMarkup(<WorkspaceList {...props({ repositories: [{ ...repository, worktrees: repository.worktrees.map(worktree => worktree.path === idle ? rebasing : worktree) }] })} />);
		const flag = phoneRowLook(rebasing, found(), []).look.shown.find(marker => marker.kind === "rebasing")!;
		expect(phoneRowLook(rebasing, found(), []).look.name).toBe("idle");
		expect(rowMarkup(markup, rebasing)).toContain(`<span class="row-flag" title="${flag.tooltip}" aria-hidden="true">rebasing</span>`);
		expect(rowMarkup(markup, rebasing)).not.toContain("detached");
	});

	test("a pull request that conflicts with its base shows the same flag on a worktree's row and the primary checkout's, naming the host (issue 1027)", () => {
		const list: PullRequestList = { ok: true, host: "github", worktrees: [{ path: feature, branch: "feature", outcome: "found", pullRequest: { ...pull(447), mergeable: "conflicting" } }, { path: mine, branch: "main", outcome: "found", pullRequest: { ...pull(12), mergeable: "conflicting" } }] };
		const markup = renderToStaticMarkup(<WorkspaceList {...props({ pullRequests: { [mine]: list } })} />);
		for (const worktree of [worktreeOf("feature"), worktreeOf("main")]) {
			const flag = phoneRowLook(worktree, list, []).look.shown.find(marker => marker.kind === "merge-conflicts")!;
			expect(flag.tooltip).toStartWith("GitHub says pull request #");
			expect(rowMarkup(markup, worktree)).toContain(`<span class="row-flag failing" title="${flag.tooltip}" aria-hidden="true">merge conflicts</span>`);
		}
		// The pull request's line on the Worktree screen keeps to the pull request's own words.
		expect(phonePullLine(phoneRowLook(worktreeOf("feature"), list, []))!.label).not.toContain("merge conflicts");
		expect(rowMarkup(renderToStaticMarkup(<WorkspaceList {...props()} />), worktreeOf("feature"))).not.toContain("merge conflicts");
	});

	test("the primary checkout's pull request is a button that opens it in the app, with no arrow, tooltip, or browser", () => {
		const markup = renderToStaticMarkup(<WorkspaceList {...props()} />);
		const primary = rowMarkup(markup, worktreeOf("main"));
		expect(primary).toContain('class="row-flag pr row-pull"');
		expect(primary).toContain('<button type="button" class="row-pull-link in-app" aria-label="Pull request #12">#12</button>');
		// No arrow follows the number, and the address is not in the row at all.
		expect(primary).not.toContain("#12<svg");
		expect(primary).not.toContain("pull/12");
	});

	test("another worktree's pull request leads its line as an in-app button, and a tap on it opens only the pull request", () => {
		const markup = renderToStaticMarkup(<WorkspaceList {...props()} />);
		const lead = rowMarkup(markup, worktreeOf("feature"));
		expect(lead).toContain('<button type="button" class="row-sub row-pull-link row-lead-link in-app" aria-label="Pull request #447">PR #447</button>');
		expect(lead).not.toContain("pull/447");
		expect(lead).not.toContain("_blank");
		// Pressing it calls onOpenPullRequest with the worktree's id and stops the click, so the line's own onClick does not open the worktree.
		const calls: string[] = [];
		const stopped: string[] = [];
		const over = { onOpen: (id: string) => void calls.push(`worktree ${id}`), onOpenPullRequest: (id: string) => void calls.push(`pull ${id}`) };
		const click = (label: string, className: string, id: string) => {
			const button = findElement(WorkspaceList(props(over)), each => each["aria-label"] === label && String(each.className).includes(className));
			expect(button).toBeDefined();
			(button!.props.onClick as (event: { stopPropagation: () => void }) => void)({ stopPropagation: () => void stopped.push(id) });
		};
		click("Pull request #447", "row-lead-link", worktreeOf("feature").id);
		click("Pull request #12", "row-pull-link", worktreeOf("main").id);
		expect(calls).toEqual([`pull ${worktreeOf("feature").id}`, `pull ${worktreeOf("main").id}`]);
		expect(stopped).toEqual([worktreeOf("feature").id, worktreeOf("main").id]);
	});

	test("what a touch screen cannot hover is written under the header: the failed fetch, the unreadable pull requests, a fetch that may still have run, and a fetch that runs", () => {
		const fetches = { [mine]: { repository: mine, fetching: false, lastFetched: 1000, failure: { kind: "offline" as const, message: "no route", at: 2000 } } };
		const list: PullRequestList = { ok: false, message: "Timber is not ready." };
		const markup = renderToStaticMarkup(<WorkspaceList {...props({ fetches, pullRequests: { [mine]: list }, fetchNotes: { [mine]: "The fetch may still have run on the desktop: busy" }, now: 3000 })} />);
		const written = [...markup.matchAll(/<p class="repository-note" data-note="repository">([^<]*)<\/p>/g)].map(found => found[1]!.replace(/&#x27;/g, "'"));
		expect(written).toEqual([
			describeRepositoryHead({ repository, fetch: fetches[mine], pullRequests: list, now: 3000, fetchAsked: false }).fetchMarker!.tooltip,
			describeRepositoryPullRequestProblem(list)!.tooltip,
			"The fetch may still have run on the desktop: busy",
		]);
		const fetching = renderToStaticMarkup(<WorkspaceList {...props({ fetchAsked: new Set([mine]) })} />);
		expect(fetching).toContain('class="group-flag fetching-word" role="status">fetching</span>');
		expect(fetching).toContain('class="icon-button group-fetch fetching"');
		expect(renderToStaticMarkup(<WorkspaceList {...props()} />)).not.toContain("repository-note");
	});

	test("the Push box is marked off, with its reason, while the phone is not connected", () => {
		const connected = rowMarkup(renderToStaticMarkup(<WorkspaceList {...props()} />), worktreeOf("feature"));
		expect(connected).not.toContain('aria-disabled="true"');
		const off = rowMarkup(renderToStaticMarkup(<WorkspaceList {...props({ connected: false })} />), worktreeOf("feature"));
		expect(off).toContain('aria-disabled="true"');
		expect(off).toContain('title="Not connected to Timber, so nothing can be pushed."');
	});

	test("an issue lead is still a link that opens in a new tab, only when it is a web link", () => {
		const linked = (url: string): Repository => ({ ...repository, worktrees: repository.worktrees.map(each => each.path === local ? { ...each, issue: { kind: "linked" as const, tracker: "github" as const, key: "41", url } } : each) });
		const safe = renderToStaticMarkup(<WorkspaceList {...props({ repositories: [linked("https://github.com/example/mine/issues/41")] })} />);
		expect(rowMarkup(safe, worktreeOf("local"))).toContain('href="https://github.com/example/mine/issues/41" target="_blank" rel="noopener noreferrer"');
		const unsafe = renderToStaticMarkup(<WorkspaceList {...props({ repositories: [linked("javascript:alert(1)")] })} />);
		expect(unsafe).not.toContain("javascript:");
		// A pull request's address is never drawn: it opens in the app.
		const odd: PullRequestList = { ok: true, host: "github", worktrees: [{ path: feature, branch: "feature", outcome: "found", pullRequest: { ...pull(5), url: "javascript:alert(1)" } }] };
		expect(renderToStaticMarkup(<WorkspaceList {...props({ pullRequests: { [mine]: odd } })} />)).not.toContain("javascript:");
	});

	test("the line under a worktree's header: found, primary, merged, a problem, and none", () => {
		const row = (worktree: Worktree, list: PullRequestList | undefined) => phoneRowLook(worktree, list, []);
		const found = phonePullLine(row(worktreeOf("feature"), props().pullRequests[mine]));
		expect(found).toMatchObject({ text: "PR #447", problem: null });
		expect(found!.markers.map(marker => marker.text)).toEqual(["checks pass", "review required"]);
		expect(found!.label).toBe("Pull request #447, checks pass, review required");
		// The primary checkout leads its row with its kind, and its line reads the same.
		const primary = phonePullLine(row(worktreeOf("main"), props().pullRequests[mine]));
		expect(primary).toMatchObject({ text: "PR #12" });
		expect(primary!.markers.map(marker => marker.text)).toEqual(["merged"]);
		expect(primary!.label).toBe("Pull request #12, merged");
		const failed: PullRequestList = { ok: true, host: "github", worktrees: [{ path: feature, branch: "feature", outcome: "failed", reason: "offline", diagnostic: "no route" }] };
		const problem = phonePullLine(row(worktreeOf("feature"), failed));
		expect(problem).toMatchObject({ text: null, markers: [], problem: "PRs offline", label: "Pull request, PRs offline" });
		expect(phonePullLine(row(worktreeOf("feature"), { ok: true, host: "github", worktrees: [{ path: feature, branch: "feature", outcome: "none" }] }))).toBeNull();
		expect(phonePullLine(row(worktreeOf("feature"), undefined))).toBeNull();
	});
});

describe("a new review round on a snoozed worktree's row (issue 1488)", () => {
	test("shows the chip beside snoozed, and only snoozed once it is seen", () => {
		const repository = sampleRepositories[0]!;
		const seen = repository.worktrees.find(worktree => !worktree.primary)!;
		const line = (worktree: Worktree) => {
			const markup = renderToStaticMarkup(<WorkspaceList
				repositories={[{ ...repository, worktrees: [worktree] }]} sessions={[]} tags={DEFAULT_TAGS} sidebarTags={emptySidebarTags()} pullRequests={{}} fetches={{}} arenas={{}} dispatches={{}} groups={emptyGroups()}
				asleep={{ [worktree.id]: { worktree: worktree.id, sessions: 2, snoozed: true } }} fetchAsked={new Set()} fetchNotes={{}} connected now={0} removals={[]} permissions={null} cleanUpAsked={null} folded={[]} theme={appearanceTheme("light", false)} look={NO_DRAG}
				onOpen={() => {}} onOpenArena={() => {}} onOpenPullRequest={() => {}} onOpenReview={() => {}} onPush={() => {}} onFetch={() => {}} onNewWorktree={() => {}} onIssues={() => {}} onCleanUp={() => {}} onToggleFold={() => {}} onPress={() => {}}
			/>);
			return markup.slice(markup.indexOf('<div class="row-parts">'));
		};
		const marked = line({ ...seen, newReview: { round: 3, by: "alice" } });
		expect(marked).toMatch(/<span class="row-new-review" title="New review round 3 by alice\."[^>]*><svg.*?<\/svg>review 3<\/span>/);
		expect(marked).toContain('<span class="row-asleep">snoozed</span>');
		expect(line(seen)).not.toContain("row-new-review");
		expect(line(seen)).toContain('<span class="row-asleep">snoozed</span>');
	});
});

describe("no row helper is copied into src/phone", () => {
	const names = ["describeRowMarkers", "describeChanges", "describeWorktreeKind", "describeBaseCounts", "describePullRequestMarkers", "describeWorktreePullRequestProblem", "describeWorktreeRow", "describeRowLead", "describeRowSessions", "describeSyncControls", "describeFetchMarker"];
	const files = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(join(folder, entry.name)) : [join(folder, entry.name)]);

	test("the phone defines none of the desktop's row helpers, it imports them", () => {
		for (const file of files(join(import.meta.dir, "..", "src", "phone")).filter(path => /\.tsx?$/.test(path))) {
			const source = readFileSync(file, "utf8");
			for (const name of names) expect(source).not.toMatch(new RegExp(`(function|const|let|var)\\s+${name}\\b`));
		}
	});
});
