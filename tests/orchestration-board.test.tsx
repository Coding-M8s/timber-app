import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { CrewQuestionView, type CrewQuestionViewProps } from "../src/mainview/components/card-addons/CrewQuestion";
import { FailingChecksView } from "../src/mainview/components/card-addons/FailingChecks";
import { FollowUpsView, type FollowUpsViewProps } from "../src/mainview/components/card-addons/FollowUp";
import { saveEdit } from "../src/mainview/components/card-addons/WaitingFollowUp";
import { NOT_WAITING } from "../src/shared/crew";
import { OrchestrationBoardView, type OrchestrationBoardViewProps } from "../src/mainview/components/OrchestrationBoard";
import { type OrchestrationDraft, OrchestrationSectionView } from "../src/mainview/components/settings/OrchestrationSection";
import { titleBarNames } from "../src/mainview/components/TitleBar";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { queuedRows } from "../src/mainview/dispatch-queue-format";
import { describeRowMarkers } from "../src/mainview/format";
import { boardShown, onScreen, orchestrationShown, sessionShown, worktreeShown } from "../src/mainview/on-screen";
import { type WorkerSources, type WorkerTile, describeWorkerChanges, describeWorkerDetail, needsYouCount, workersOf } from "../src/mainview/orchestration-format";
import type { IssueEntry } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { settingsSearch } from "../src/mainview/settings-search-format";
import { AGENTS } from "../src/shared/agent-registry";
import type { ArenaList } from "../src/shared/arenas";
import type { CrewQuestion } from "../src/shared/crew";
import type { IssueLink, Repository, Worktree } from "../src/shared/model";
import type { PullRequest, PullRequestList } from "../src/shared/pull-requests";
import type { TerminalSession } from "../src/shared/terminal";
import { manualClock } from "./support/clock";

/**
 * The Orchestration board (issue 1090): who is a worker, what each tile
 * says, the view, and how the store shows the board while Settings shows
 * Orchestration.
 */

const settle = async () => {
	for (let round = 0; round < 12; round++) await Bun.sleep(0);
};
const TIMBER = "/work/timber";

const linked = (key: string): IssueLink => ({ kind: "linked", tracker: "github", key, url: `https://github.com/example/timber/issues/${key}` });
const worktree = (path: string, fields: Partial<Worktree> = {}): Worktree => ({
	id: `id:${path}`, path, canonicalPath: path, branch: path.split("/").at(-1)!, head: null, primary: false, detached: false, locked: false, prunable: false, pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null, ...fields,
});
const session = (id: string, path: string, fields: Partial<TerminalSession> = {}): TerminalSession => ({
	id, repository: TIMBER, worktree: `id:${path}`, path, name: id, shell: "/bin/zsh", kind: "agent", state: { kind: "running" }, status: null, children: [], ...fields,
} as TerminalSession);
const pull = (number: number, fields: Partial<PullRequest> = {}): PullRequest => ({
	number, url: `https://github.com/example/timber/pull/${number}`, title: "", state: "open", baseBranch: "main",
	checks: { summary: "failing", passing: 1, failing: 1, pending: 0, runs: [] }, review: "changes-requested", reviewers: [], reviewersComplete: true, description: "", viewerIsAuthor: true, ...fields,
});
const pulls = (entries: Record<string, PullRequest>, host: "github" | "bitbucket" = "github"): PullRequestList => ({
	ok: true, host,
	worktrees: Object.entries(entries).map(([path, pullRequest]) => ({ path, branch: path.split("/").at(-1)!, outcome: "found" as const, pullRequest })),
});
const found = (key: string, title: string): IssueEntry => ({
	tracker: "github", key,
	lookup: { ok: true, outcome: "found", issue: { tracker: "github", key, url: `https://github.com/example/timber/issues/${key}`, title, status: { name: "Open", category: "open" }, assignee: null } },
});

function sources(fields: Partial<WorkerSources> & { sessions?: TerminalSession[] } = {}): WorkerSources {
	const { sessions = [], ...rest } = fields;
	return { arenas: undefined, pullRequests: undefined, issues: {}, dispatches: undefined, sessionsOf: listed => sessions.filter(candidate => candidate.path === listed.path), asleep: () => false, seen: {}, ...rest };
}
const repositoryOf = (worktrees: Worktree[]) => ({ worktrees, remotes: ["origin"] });

describe("who is a worker", () => {
	test("a worktree linked to an issue, the primary checkout too, and no other", () => {
		const workers = workersOf(repositoryOf([
			worktree("/w/main", { primary: true, issue: linked("1") }),
			worktree("/w/linked", { issue: linked("2") }),
			worktree("/w/plain", { issue: { kind: "none" } }),
			worktree("/w/old", { issue: null }),
			worktree("/w/broken", { issue: { kind: "invalid", reason: "malformed" } }),
		]), sources());
		expect(workers.map(worker => worker.worktree.path)).toEqual(["/w/main", "/w/linked"]);
	});

	test("an arena's attempt is never a worker, even when linked to an issue", () => {
		const arenas = {
			state: "listed",
			arenas: [{
				name: "demo", outcome: "read", base: { ref: "refs/heads/main", commit: "abc" }, createdAt: null, ticket: null, active: false, winner: null,
				attempts: [{ label: "codex-1", tool: "codex", preset: "codex", model: null, effort: null, branch: "arena/demo/codex-1", path: "/w/codex-1", state: "launched", stage: "launched", git: "ok", archive: null }],
			}],
		} as ArenaList;
		const workers = workersOf(repositoryOf([worktree("/w/codex-1", { issue: linked("3") }), worktree("/w/linked", { issue: linked("4") })]), sources({ arenas }));
		expect(workers.map(worker => worker.worktree.path)).toEqual(["/w/linked"]);
	});
});

describe("a worker's tile in words", () => {
	test("its issue's key and title, or the key alone when the title was not read or answers for another link", () => {
		const issues: Record<string, IssueEntry> = {
			"id:/w/a": found("1", "Fix the thing"),
			"id:/w/b": { tracker: "github", key: "2", lookup: { ok: true, outcome: "failed", reason: "offline", diagnostic: "offline" } },
			"id:/w/c": found("9", "Another issue"),
		};
		const workers = workersOf(repositoryOf([worktree("/w/a", { issue: linked("1") }), worktree("/w/b", { issue: linked("2") }), worktree("/w/c", { issue: linked("3") })]), sources({ issues }));
		expect(workers.map(worker => [worker.key, worker.title])).toEqual([["#1", "Fix the thing"], ["#2", null], ["#3", null]]);
	});

	test("the agent's state in the arena dashboard's words, its name, and the worktree's name", () => {
		const workers = workersOf(repositoryOf([worktree("/w/a", { issue: linked("1") }), worktree("/w/b", { issue: linked("2") }), worktree("/w/c", { issue: linked("3") })]), sources({
			sessions: [session("s1", "/w/a", { program: "codex", status: { state: "blocked", kind: "permission" } as TerminalSession["status"] })],
			asleep: listed => listed.path === "/w/b",
		}));
		expect(workers.map(worker => [worker.words, worker.agent, worker.name, worker.group])).toEqual([
			["Needs you: approval", "Codex", "a", "needs-you"],
			["Asleep", null, "b", "idle"],
			["Not started", null, "c", "idle"],
		]);
		expect(workers[2]!.note).toBe("No agent runs in this worktree.");
	});

	test("a worker Dispatch made names its workflow, and its agent while no session says it", () => {
		const dispatched = (path: string, key: string, workflow: string | null, agent: string | null) => ({ worktree: path, tracker: "github" as const, key, workflow, agent });
		const workers = workersOf(repositoryOf([worktree("/w/a", { issue: linked("1") }), worktree("/w/b", { issue: linked("2") }), worktree("/w/c", { issue: linked("3") }), worktree("/w/d", { issue: linked("4") })]), sources({
			sessions: [session("s1", "/w/a", { program: "codex" })],
			// The last one was made for another issue, at a path used again.
			dispatches: { repository: TIMBER, starting: [], failures: [], workers: [dispatched("/w/a", "1", "implement", null), dispatched("/w/b", "2", "review", "Claude Code"), dispatched("/w/d", "9", "implement", "Codex")], queue: [], limit: 3, taken: 0, notOffered: [] },
		}));
		expect(workers.map(describeWorkerDetail)).toEqual(["Codex \u00b7 implement workflow \u00b7 a", "Claude Code \u00b7 review workflow \u00b7 b", "c", "d"]);
	});

	test("a subagent that needs you puts the worker in Needs you, as the sidebar counts it", () => {
		const children = [{ id: "review", path: ["review"], title: "review", state: "blocked", kind: "permission", message: null, progress: null }] as unknown as TerminalSession["children"];
		const [worker] = workersOf(repositoryOf([worktree("/w/a", { issue: linked("1") })]), sources({
			sessions: [session("s1", "/w/a", { status: { state: "working" } as TerminalSession["status"], children })],
		}));
		expect(worker!.group).toBe("needs-you");
	});

	test("its changes in the sidebar's words: commits ahead of its base, then modified and untracked files", () => {
		const ahead = worktree("/w/a", { base: { kind: "assigned", ref: "refs/remotes/origin/main" }, baseCounts: { kind: "counted", ahead: 4, behind: 1 }, changes: { kind: "known", modified: ["x", "y"], untracked: ["z"] } });
		expect(describeWorkerChanges(ahead, ["origin"])).toEqual(["4\u00a0ahead, 1\u00a0behind\u00a0base", "2 modified, 1 untracked"]);
		expect(describeWorkerChanges(worktree("/w/b"))).toEqual(["Clean"]);
	});

	test("its pull request's number, checks, and review match the sidebar row's flags, on GitHub and on Bitbucket", () => {
		for (const host of ["github", "bitbucket"] as const) {
			const listed = worktree("/w/a", { issue: linked("1") });
			const list = pulls({ "/w/a": pull(38, { review: "review-required" }) }, host);
			const [worker] = workersOf(repositoryOf([listed]), sources({ pullRequests: list }));
			const row = describeRowMarkers(listed, list.ok ? list.worktrees[0]! : null, null, host).filter(marker => marker.place === "pull-request");
			expect(worker!.pull?.flags).toEqual(row.map(marker => marker.text));
			expect(worker!.pull?.flags).toEqual(["#38", "checks fail", "review required"]);
			expect(worker!.pull?.sentence).toContain(host === "bitbucket" ? "waits for its reviewers" : "needs an approving review");
		}
	});

	test("a closed pull request is in neither pull request group, and a draft is open", () => {
		const workers = workersOf(repositoryOf([worktree("/w/a", { issue: linked("1") }), worktree("/w/b", { issue: linked("2") }), worktree("/w/c", { issue: linked("3") })]), sources({
			pullRequests: pulls({ "/w/a": pull(1, { state: "closed" }), "/w/b": pull(2, { state: "draft" }), "/w/c": pull(3, { state: "merged" }) }),
		}));
		expect(workers.map(worker => [worker.group, worker.pull?.open])).toEqual([["idle", false], ["pull-request", true], ["merged", false]]);
	});

	test("a repository whose pull requests could not be read still groups its workers by their agents", () => {
		const workers = workersOf(repositoryOf([worktree("/w/a", { issue: linked("1") })]), sources({
			pullRequests: { ok: false, reason: "offline", message: "offline" } as unknown as PullRequestList,
			sessions: [session("s1", "/w/a", { status: { state: "working" } as TerminalSession["status"] })],
		}));
		expect(workers.map(worker => [worker.group, worker.pull])).toEqual([["working", null]]);
	});

	test("the row's count is the number of workers in Needs you", () => {
		expect(needsYouCount([{ group: "needs-you" }, { group: "merged" }, { group: "needs-you" }])).toBe(2);
		expect(needsYouCount([])).toBe(0);
	});
});

describe("a worktree whose agent asks (issue 1235)", () => {
	const question = (path: string, fields: Partial<CrewQuestion> = {}): CrewQuestion => ({
		session: "s1", id: "a".repeat(32), repository: TIMBER, worktree: `id:${path}`, path, name: "Codex", text: "Which port?\n1. 8080\n2. 3000", askedAt: 1, waiting: true, ...fields,
	});
	const working = { status: { state: "working" } as TerminalSession["status"] };

	test("is in Needs you and says it asks, whatever its agent and pull request say", () => {
		const [worker] = workersOf(repositoryOf([worktree("/w/a", { issue: linked("1") })]), sources({
			sessions: [session("s1", "/w/a", working)], pullRequests: pulls({ "/w/a": pull(3, { state: "merged" }) }), questions: [question("/w/a")],
		}));
		expect([worker!.group, worker!.words, worker!.status, worker!.questions.length]).toEqual(["needs-you", "Asks a question", { kind: "needs-you", reason: null }, 1]);
	});

	test("has a card with no issue linked, and as an arena's attempt, by its name", () => {
		const arenas = {
			state: "listed",
			arenas: [{
				name: "demo", outcome: "read", base: { ref: "refs/heads/main", commit: "abc" }, createdAt: null, ticket: null, active: false, winner: null,
				attempts: [{ label: "codex-1", tool: "codex", preset: "codex", model: null, effort: null, branch: "arena/demo/codex-1", path: "/w/codex-1", state: "launched", stage: "launched", git: "ok", archive: null }],
			}],
		} as ArenaList;
		const listed = repositoryOf([worktree("/w/plain"), worktree("/w/quiet"), worktree("/w/codex-1")]);
		const workers = workersOf(listed, sources({ arenas, questions: [question("/w/plain"), question("/w/codex-1", { id: "b".repeat(32) })] }));
		expect(workers.map(worker => [worker.key, worker.group])).toEqual([["plain", "needs-you"], ["codex-1", "needs-you"]]);
		expect(workersOf(listed, sources({ arenas }))).toEqual([]);
	});

	test("is no worker while the orchestrator holds it, whose tile has the question", () => {
		const listed = repositoryOf([worktree("/w/main", { primary: true })]);
		expect(workersOf(listed, sources({ questions: [question("/w/main")], held: () => true }))).toEqual([]);
	});

	test("a card's follow-ups show each message, why it waits, and only what can be done with it now (issue 1239)", () => {
		const waiting = (more: Partial<FollowUpsViewProps["waiting"][number]>) => ({ id: "f1", worktree: "/w/a", from: "person" as const, text: "Fix the check.", reason: "You are holding it.", send: "send" as const, held: true, sending: false, ...more });
		const view = (more: Partial<FollowUpsViewProps>) => renderToStaticMarkup(
			<FollowUpsView waiting={[]} canWrite open={false} draft="" busy={false} failure={null} onOpen={() => {}} onDraft={() => {}} onAdd={() => {}} onChange={async () => ({ outcome: "done" })} {...more} />,
		);
		expect(view({})).toContain(">Follow up</button>");
		expect(view({ canWrite: false })).not.toContain(">Follow up</button>");
		const held = view({ waiting: [waiting({})] });
		expect(held).toContain("Fix the check.");
		expect(held).toContain("You are holding it.");
		expect(held).toContain(">Send now</button>");
		expect(held).not.toContain(">Hold</button>");
		const over = view({ waiting: [waiting({ held: false, send: "paste", from: "orchestrator", reason: "Something is typed." })] });
		expect(over).toContain("From the orchestrator. Something is typed.");
		expect(over).toContain(">Type without Enter</button>");
		expect(over).toContain(">Hold</button>");
		expect(view({ waiting: [waiting({ send: "again" })] })).toContain(">Send again</button>");
		const going = view({ waiting: [waiting({ held: false, send: null, sending: true })] });
		expect(going).not.toContain(">Send now</button>");
		expect(going).toMatch(/disabled="">Remove<\/button>/);
		const writing = view({ open: true, draft: "", failure: "That worker's worktree is not there any more." });
		expect(writing).toContain('aria-label="Follow-up"');
		expect(writing).toMatch(/disabled="">Send<\/button>/);
		expect(writing).toContain("not there any more.");
	});

	test("a card says what happens with failing checks, and its button names the command it runs (issue 1246)", () => {
		const view = (canSend: boolean, more: Partial<Parameters<typeof FailingChecksView>[0]> = {}) => renderToStaticMarkup(
			<FailingChecksView view={{ worktree: "/w/a", words: "1 check fails. 3 tries left.", canSend, command: canSend ? "timber __app-pr log --url https://x --json" : "" }} canPress busy={false} failure={null} onSend={() => {}} {...more} />,
		);
		expect(view(true)).toContain("1 check fails. 3 tries left.");
		expect(view(true)).toContain(">Send failing checks</button>");
		expect(view(true)).toContain("Runs: timber __app-pr log --url https://x --json");
		expect(view(true)).toContain('title="timber __app-pr log --url https://x --json"');
		expect(view(false)).not.toContain("<button");
		expect(view(true, { canPress: false })).not.toContain("<button");
		expect(view(true, { busy: true })).toContain('disabled=""');
		expect(view(true, { failure: "Sent 3 times already." })).toContain("Sent 3 times already.");
	});

	test("leaving a follow-up's field releases it only once its new words are saved (issue 1239)", async () => {
		const free = { text: "Fix it.", held: false };
		const asked: string[] = [];
		const change = (outcome: "done" | "refused"): FollowUpsViewProps["onChange"] => async one => {
			asked.push(one.kind);
			return outcome === "done" ? { outcome } : { outcome, message: "Too long." };
		};
		expect(await saveEdit("f1", free, "Fix both.", change("done"))).toBe(true);
		expect(asked.splice(0)).toEqual(["edit", "hold"]);
		expect(await saveEdit("f1", free, "Fix both.", change("refused"))).toBe(false);
		expect(asked.splice(0)).toEqual(["edit"]);
		expect(await saveEdit("f1", free, null, change("done"))).toBe(true);
		expect(asked.splice(0)).toEqual(["hold"]);
		expect(await saveEdit("f1", { ...free, held: true }, "Fix it.", change("done"))).toBe(true);
		expect(asked).toEqual([]);
	});

	test("its card shows the words, the choices, a field, and which session asked when it is not the screen's", () => {
		const view = (more: Partial<CrewQuestionViewProps>) => renderToStaticMarkup(
			<CrewQuestionView question={question("/w/a")} asker={null} draft="" sending={false} failure={null} onDraft={() => {}} onPress={() => {}} onEnter={() => {}} {...more} />,
		);
		const markup = view({});
		expect(markup).toContain("Which port?");
		expect(markup.match(/class="card-answer"/g)).toHaveLength(2);
		expect(markup).toContain('aria-label="Your answer"');
		expect(markup).toMatch(/crew-question-send" disabled=""/);
		expect(markup).not.toContain("Asked by");
		expect(markup).not.toContain(NOT_WAITING);
		const other = view({ asker: "Codex 2", question: question("/w/a", { waiting: false }), draft: "8080", failure: "This question was answered already." });
		expect(other).toContain("Asked by Codex 2");
		expect(other).toContain(NOT_WAITING);
		expect(other).toContain("This question was answered already.");
		expect(other).not.toMatch(/crew-question-send" disabled=""/);
		// Where the app cannot tell, it says nothing about waiting.
		expect(view({ question: question("/w/a", { waiting: null }) })).not.toContain(NOT_WAITING);
	});

	test("the store has the questions asked before and after it started, and keeps what was written until it is sent", async () => {
		const engine = createMockEngine(sampleRepositories);
		const sample = (sampleRepositories[0] as Repository).worktrees[1]!;
		const opened = await engine.openTerminal({ repository: TIMBER, worktree: sample.path, cols: 80, rows: 24 });
		if (opened.outcome !== "opened") throw new Error("not opened");
		const id = opened.session.id;
		const early = (await engine.askCrew(id, "Early?"))!;
		const store = createAppStore(engine, manualClock().schedule);
		const stop = store.start();
		await settle();
		expect(store.getState().crewQuestions).toEqual([early]);
		const late = (await engine.askCrew(id, "Late?"))!;
		expect(store.getState().crewQuestions.map(each => each.text)).toEqual(["Early?", "Late?"]);
		store.keepCrewDraft(early.id, "  ");
		expect(await store.answerCrewQuestion({ session: id, id: early.id, text: "  " })).toEqual({ outcome: "refused", message: "Write an answer first." });
		expect(store.crewDraft(early.id)).toBe("  ");
		store.keepCrewDraft(late.id, "yes");
		expect(await store.answerCrewQuestion({ session: id, id: late.id, text: "yes" })).toEqual({ outcome: "sent" });
		expect(store.crewDraft(late.id)).toBe("");
		expect(await store.answerCrewQuestion({ session: id, id: late.id, text: "no" })).toEqual({ outcome: "refused", message: "This question was answered already." });
		expect(store.getState().crewQuestions).toEqual([early]);
		stop();
	});
});

describe("the board's view", () => {
	const tile = (fields: Partial<WorkerTile>): WorkerTile => ({
		worktree: worktree("/w/a"), questions: [], key: "#1", title: "Fix the thing", session: null, status: null, seen: false, words: "Not started", agent: null, workflow: null, brief: null, name: "a",
		note: "No agent runs in this worktree.", changes: ["Clean"], pull: null, group: "idle", waits: null, said: null, ...fields,
	});
	const view = (workers: WorkerTile[], more: Partial<OrchestrationBoardViewProps> = {}) => renderToStaticMarkup(<OrchestrationBoardView workers={workers} limit={3} limitText={{ workflow: null, before: "At most" }} onLimit={() => {}} onStart={() => {}} onRemove={() => {}} onAgent={() => {}} onCopyBrief={() => {}} onOpenArena={() => {}} {...more} onOpen={() => {}} onOpenPullRequest={() => {}} />);

	test("with no workers, says so and names Start work on the Issues board", () => {
		const markup = view([]);
		expect(markup).toContain("No workers yet");
		expect(markup).toContain("Use Dispatch to start several, or Start work on an issue on the Issues board to start one.");
	});

	test("draws the groups in order with their counts, leaves out empty ones, and a merged worker on one line", () => {
		const open = { number: 38, url: "https://github.com/example/timber/pull/38", open: true, flags: ["#38", "checks fail"], sentence: "Checks fail." };
		const merged = { number: 57, url: "https://github.com/example/timber/pull/57", open: false, flags: ["#57 merged"], sentence: "Merged." };
		const markup = view([
			tile({ worktree: worktree("/w/m"), group: "merged", key: "#5", title: "Old", pull: merged }),
			tile({ worktree: worktree("/w/n"), group: "needs-you", words: "Needs you", pull: open, name: "n" }),
		]);
		expect([...markup.matchAll(/<h3[^>]*>([^<]*)<span class="orchestration-group-count">(\d+)/g)].map(match => `${match[1]} ${match[2]}`)).toEqual(["Needs you 1", "Merged 1"]);
		expect(markup).toContain('<article class="screen-tile highlighted"');
		expect(markup).toContain("#38 · checks fail");
		expect(markup).toContain('aria-label="Open pull request #38"');
		expect(markup).toContain(">Open pull request</button>");
		expect(markup).toContain('aria-label="Open n"');
		expect(markup).toContain(">Open pull request #57</button>");
	});

	test("a queued issue is one line between Working and Idle, with its command, Start now, and Remove", () => {
		const state = {
			repository: TIMBER, starting: [], queue: [
				{ tracker: "github" as const, key: "51", workflow: "implement", agent: "Codex", title: "Fix it", url: null, wait: null, unread: null, now: false },
				{ tracker: "github" as const, key: "52", workflow: null, agent: "Codex", title: "Next", url: null, wait: { on: "label" as const }, unread: null, now: true },
			],
		};
		const markup = view([tile({ worktree: worktree("/w/w"), group: "working" }), tile({ worktree: worktree("/w/i") })], { queued: queuedRows(state), limitText: { workflow: "implement", before: "at most" } });
		expect([...markup.matchAll(/<h3[^>]*>([^<]*)<span class="orchestration-group-count">(\d+)/g)].map(match => `${match[1]} ${match[2]}`)).toEqual(["Working 1", "Queued 2", "Idle 1"]);
		expect(markup).toContain("Workers run <code>implement</code>, at most ");
		expect(markup).toContain("Codex, implement, when a place is free");
		expect(markup).toMatch(/<code[^>]*>timber new[^<]*github:51<\/code>/);
		expect(markup).toContain('aria-label="Start now #51">');
		expect(markup).toContain('aria-label="Start now #52" disabled="">');
		expect(markup).toContain("Starting in a new worktree, though labeled blocked");
		expect(view([], { queued: queuedRows(state) })).not.toContain("No workers yet");
	});

	test("a queued issue its plan holds says why, and its button starts it anyway (issue 1230)", () => {
		const line = { tracker: "github" as const, key: "51", workflow: null, agent: "Codex", title: "Fix it", url: null, wait: null, unread: null, now: false, limit: { why: "Codex's 5-hour limit has 6% left.", resetsAt: null } };
		const markup = view([], { queued: queuedRows({ repository: TIMBER, starting: [], queue: [line] }) });
		expect(markup).toContain("Codex. Codex&#x27;s 5-hour limit has 6% left.");
		expect(markup).toContain('aria-label="Start anyway #51">Start anyway<');
		expect(markup).not.toContain("Pick an agent");
	});

	test("a held queued issue says why, has Start now off, and offers another agent (issue 1232)", () => {
		const held = { tracker: "github" as const, key: "51", workflow: null, agent: "Cursor", title: "Fix it", url: null, wait: null, unread: null, now: false, held: "Dispatch does not start Cursor." };
		const queued = queuedRows({ repository: TIMBER, starting: [], queue: [held] });
		const markup = view([], { queued, agents: [{ name: "Codex", label: "Codex" }] });
		expect(markup).toContain("Cursor. Dispatch does not start Cursor.");
		expect(markup).toContain('aria-label="Start now #51" disabled="">');
		expect(markup).toContain('aria-label="Remove #51 from the queue">');
		expect(markup).toContain('aria-label="Pick an agent for #51"');
		expect(markup).toContain('aria-label="Give it another agent: #51" disabled="">');
		expect(view([], { queued, agents: [] })).toContain("No other agent in Settings, Agents can take it.");
	});
});

describe("Settings, Orchestration", () => {
	const below: OrchestrationDraft = { landing: { shown: false, view: "list", checks: {} }, shown: false, place: "beside", answerers: "both", agentFollowUpsOff: [], agentSignInKinds: {}, floor: 10, reserve: 10, rounds: 3, mergeUnreviewed: false, crews: { crews: [], default: "", repositories: {} } };
	const section = (change: Partial<OrchestrationDraft> = {}, saved: OrchestrationDraft = below) => renderToStaticMarkup(<OrchestrationSectionView draft={{ ...below, ...change }} saved={saved} save={{ state: "idle" }} onEdit={() => {}} onSave={() => {}} onOpenLink={() => {}} />);
	/** One agent's card. */
	const card = (markup: string, name: string) => markup.split('<li class="settings-card">').slice(1).find(one => one.includes(`>${name}</h5>`))!;
	const switchOf = (markup: string, name: string) => card(markup, name).match(/<input type="checkbox" role="switch"[^>]*>/)![0];

	test("places the row beside Issues or under it, and only while the switch is on", () => {
		const choice = (markup: string) => markup.match(/<fieldset[^>]*><legend class="field-label">Orchestration row<\/legend>.*?<\/fieldset>/)![0];
		expect(choice(section())).toMatch(/^<fieldset[^>]* disabled=""/);
		const on = choice(section({ shown: true, place: "below" }));
		expect(on).not.toContain("disabled");
		expect(on.match(/<input[^>]*checked=""[^>]*>/g)).toEqual([expect.stringContaining('value="below"')]);
		expect(on).toContain("Beside Issues");
		expect(on).toContain("Under Issues");
	});

	test("has the board's group with the switch, its hint, and what turning it off does not do", () => {
		const markup = section();
		expect(markup).toContain("Orchestration board");
		expect(markup).toContain("Show Orchestration");
		expect(markup).toContain("Adds an Orchestration row at the top of the sidebar, for every repository.");
		expect(markup).toContain("it stops no agent and removes no worktree.");
	});

	test("says who answers workers' questions, and keeps the only ticked box", () => {
		const boxes = (answerers: OrchestrationDraft["answerers"]) => section({ answerers }).split("Who answers workers&#x27; questions")[1]!.split("</fieldset>")[0]!.match(/<input type="checkbox"[^>]*>/g)!
			.map(box => [box.includes('checked=""'), box.includes('disabled=""')]);
		expect(boxes("both")).toEqual([[true, false], [true, false]]);
		expect(boxes("orchestrator")).toEqual([[true, true], [false, false]]);
		expect(boxes("person")).toEqual([[false, false], [true, true]]);
		expect(section({ answerers: "person" })).not.toContain('aria-disabled="true"');
		expect(settingsSearch("who answers")!.map(result => result.label)).toContain("Who answers workers' questions");
	});

	test("Save waits for a change from what is saved, of any choice", () => {
		expect(section()).toContain('aria-disabled="true"');
		for (const change of [{ shown: true }, { floor: 0 }, { reserve: 30 }, { agentFollowUpsOff: ["codex"] }, { agentSignInKinds: { opencode: "own" } }] as const) {
			expect(section(change)).toContain('aria-disabled="false"');
		}
	});

	test("has the two amounts kept of a plan, each with its choices (issue 1230)", () => {
		const markup = section({ floor: 0, reserve: 30 });
		expect(markup).toContain("Keep back of each plan");
		expect(markup).toContain("Keep back more for the orchestrator");
		expect(markup).toContain("Added to the amount above");
		expect(markup).toContain('<option value="0" selected="">Nothing</option>');
		expect(markup).toContain('<option value="30" selected="">30%</option>');
	});

	test("lists every agent the app knows with its rule, why, source and date (issue 1227)", () => {
		const markup = section();
		expect(markup).toContain("Provider rules");
		expect(markup).toContain("as your bots start agents.");
		for (const agent of AGENTS) {
			expect(switchOf(markup, agent.name)).toBeDefined();
			expect(card(markup, agent.name)).toContain(`Automatic follow-ups for ${agent.name}`);
			expect(card(markup, agent.name)).toContain(renderToStaticMarkup(<p>{agent.terms?.why ?? "No terms are recorded for it."}</p>).slice("<p>".length, -"</p>".length));
			if (agent.terms !== null) expect(card(markup, agent.name)).toContain(`>${agent.terms.source.replace("https://", "").replace(/\/$/, "")}</button> \u00b7 `);
			// A screen reader hears the rule and why with the switch, such as why it is disabled.
			const described = switchOf(markup, agent.name).match(/aria-describedby="([^"]*)"/)![1]!.split(" ");
			for (const id of described) expect(card(markup, agent.name)).toContain(`<p id="${id}"`);
		}
		expect(card(markup, "Claude Code")).toContain("May start and follow up by itself, inside a plan you approve");
		expect(card(markup, "Claude Code")).toContain(">code.claude.com/docs/en/legal-and-compliance</button> \u00b7 read 2026-12-26");
		expect(card(markup, "Grok Build")).toContain("By hand only");
		expect(card(markup, "Grok Build")).toContain("not read, tried 2026-12-26");
		expect(card(markup, "Qwen Code")).toContain("No terms are recorded for it.");
		expect(card(markup, "Qwen Code")).not.toContain("<button");
	});

	test("the switch is on where Timber may start the agent, and off and disabled where it may not", () => {
		const markup = section();
		const may = AGENTS.filter(agent => !switchOf(markup, agent.name).includes("disabled")).map(agent => agent.id);
		expect(may).toEqual(["claude", "codex", "antigravity"]);
		expect(AGENTS.filter(agent => switchOf(markup, agent.name).includes("checked")).map(agent => agent.id)).toEqual(may);
	});

	test("a switch turned off says the agent still starts, with no follow-ups", () => {
		const markup = section({ agentFollowUpsOff: ["codex"] });
		expect(switchOf(markup, "Codex")).not.toContain("checked");
		expect(switchOf(markup, "Codex")).not.toContain("disabled");
		expect(card(markup, "Codex")).toContain("May start by itself inside a plan you approve. No automatic follow-ups.");
	});

	test("OpenCode asks how it signs in, and its rule follows what is chosen before Save", () => {
		expect(card(section(), "OpenCode")).toContain("How OpenCode signs in");
		expect(card(section(), "OpenCode")).toContain("Timber cannot tell how it signs in.");
		const own = section({ agentSignInKinds: { opencode: "own" } });
		expect(switchOf(own, "OpenCode")).toContain("checked");
		expect(switchOf(own, "OpenCode")).not.toContain("disabled");
		const claude = section({ agentSignInKinds: { opencode: "claude" } });
		expect(card(claude, "OpenCode")).toContain("Never by itself with this sign-in");
		expect(switchOf(claude, "OpenCode")).toContain("disabled");
	});
});

describe("showing the Orchestration board", () => {
	async function started(shown = true) {
		const engine = createMockEngine(sampleRepositories);
		const store = createAppStore(engine, manualClock().schedule);
		store.start();
		await settle();
		if (shown) await store.savePreferences({ showOrchestration: true });
		return { store, engine };
	}
	const sampleWorktree = (branch: string) => (sampleRepositories[0] as Repository).worktrees.find(candidate => candidate.branch === branch)!;

	/** The sidebar's one Orchestration row, or nothing. The Issues row (issue 1655) is beside it. */
	const rows = (markup: string) => (markup.match(/<button[^>]*class="row global-row[^"]*"[\s\S]*?<\/button>/g) ?? []).filter(row => row.includes("orchestration-row-icon"));

	test("off at first: no row in the sidebar, and neither a board nor the dashboard opens", async () => {
		const { store } = await started(false);
		expect(rows(renderToStaticMarkup(<App store={store} />))).toEqual([]);
		store.openOrchestration(null);
		store.openOrchestration(TIMBER);
		expect(store.getState().main).toBeNull();
	});

	test("one row sits above the filter, and none under a repository (issue 1654)", async () => {
		const { store } = await started();
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(rows(markup)).toHaveLength(1);
		expect(markup.indexOf('class="row global-row')).toBeLessThan(markup.indexOf('class="sidebar-tools"'));
		expect(markup).toContain('<nav class="sidebar-global beside" aria-label="All repositories">');
	});

	test("the row opens the dashboard in place of the selected worktree, and a board has the title and tab of its repository", async () => {
		const { store } = await started();
		const selected = store.getState().selection;
		store.openOrchestration(null);
		let state = store.getState();
		expect(onScreen(state)).toEqual({ kind: "orchestration", repository: null });
		expect(orchestrationShown(onScreen(state))).toBeNull();
		expect(state.selection).toEqual(selected);
		expect(sessionShown(onScreen(state))).toBeNull();
		expect([titleBarNames(state).repository?.name, titleBarNames(state).branch]).toEqual(["Orchestration", null]);
		let markup = renderToStaticMarkup(<App store={store} />);
		expect(rows(markup)[0]).toContain('class="row global-row selected" aria-current="true"');
		expect(markup).toContain('class="workspace orchestration-board" aria-label="Orchestration"');
		expect(markup).toContain(">Open board</span>");

		store.openOrchestration(TIMBER);
		state = store.getState();
		expect([titleBarNames(state).repository?.name, titleBarNames(state).branch]).toEqual(["Orchestration", "timber"]);
		markup = renderToStaticMarkup(<App store={store} />);
		expect(rows(markup)[0]).toContain("row global-row selected");
		expect(markup).toContain('aria-label="Orchestration of timber"');
		expect(markup).toContain("#41 Look up GitHub issues by number: Not started");
	});

	test("a worker moves to Needs you when its agent asks, with no reload, whatever its pull request says, and the row counts it", async () => {
		const { store, engine } = await started();
		store.openOrchestration(TIMBER);
		const lookup = sampleWorktree("feat/github-issue-lookup");
		await store.openTerminal({ repository: TIMBER, worktree: lookup.path, cols: 80, rows: 24, agent: "Claude Code" });
		await settle();
		const agent = store.getState().terminals.find(candidate => candidate.path === lookup.path)!;
		let markup = renderToStaticMarkup(<App store={store} />);
		expect(rows(markup)[0]).not.toContain("count-badge");
		engine.agentStatus(agent.id, "state=blocked:kind=permission");
		await settle();
		markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain("1 waiting for you \u00b7 ");
		expect(rows(markup)[0]).toMatch(/class="count-badge"[^>]*>1</);
		expect(markup).toContain("#41 Look up GitHub issues by number: Needs you: approval");
	});

	test("a worker moves between groups when its pull request changes, with no reload", async () => {
		const { store, engine } = await started();
		const lookup = sampleWorktree("feat/github-issue-lookup");
		const groupOf = () => renderToStaticMarkup(<App store={store} />).includes('Pull request open<span class="orchestration-group-count">2');
		store.openOrchestration(TIMBER);
		engine.announcePullRequestsChange(TIMBER);
		await settle();
		expect(groupOf()).toBe(true);
		engine.setPullRequests(TIMBER, { ok: true, host: "github", worktrees: [{ path: lookup.path, branch: lookup.branch!, outcome: "found", pullRequest: pull(42, { state: "merged" }) }] });
		engine.announcePullRequestsChange(TIMBER);
		await settle();
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain(">Open pull request #42</button>");
		expect(markup).toContain('Merged<span class="orchestration-group-count">1');
		expect(markup).not.toContain("Pull request open<span");
	});

	test("turning Orchestration off shows the selected worktree again and hides the row; on again brings the row back", async () => {
		const { store } = await started();
		store.openOrchestration(null);
		await store.savePreferences({ showOrchestration: false });
		expect(worktreeShown(onScreen(store.getState()))).not.toBeNull();
		expect(rows(renderToStaticMarkup(<App store={store} />))).toEqual([]);
		await store.savePreferences({ showOrchestration: true });
		expect(rows(renderToStaticMarkup(<App store={store} />))).toHaveLength(1);
	});

	test("choosing a worktree or the issues board puts the board away", async () => {
		const { store } = await started();
		store.openOrchestration(TIMBER);
		store.select(store.getState().selection!.worktree);
		expect(worktreeShown(onScreen(store.getState()))).not.toBeNull();
		store.openOrchestration(TIMBER);
		store.openBoard(TIMBER);
		expect(boardShown(onScreen(store.getState()))).toBe(TIMBER);
		store.openOrchestration("/work/not-listed");
		expect(boardShown(onScreen(store.getState()))).toBe(TIMBER);
	});
});

describe("a race's card (issue 1244)", () => {
	const repository = repositoryOf([worktree("/w/claude", { issue: linked("12") }), worktree("/w/codex", { issue: linked("12") }), worktree("/w/other", { issue: linked("2") })]);
	const arenas = {
		state: "listed",
		arenas: [{
			name: "gh-12", outcome: "read", base: { ref: "refs/heads/main", commit: "abc" }, createdAt: null, ticket: "github:12", active: false, winner: null,
			attempts: ["claude", "codex"].map(tool => ({ label: `${tool}-1`, tool, preset: tool, model: null, effort: null, branch: `arena/gh-12/${tool}-1`, path: `/w/${tool}`, state: "launched", stage: "launched", git: "ok", archive: null })),
		}],
	} as ArenaList;
	const dispatched = (attempt: Record<string, unknown> = {}) => ({
		repository: TIMBER, queue: [], starting: [], failures: [], limit: 3, taken: 2, notOffered: [], paused: false,
		workers: ["claude", "codex"].map(tool => ({ tracker: "github", key: "12", worktree: `/w/${tool}`, agent: tool === "claude" ? "Claude Code" : "Codex", workflow: null, place: true, attempt: { arena: "gh-12", label: `${tool}-1`, ...attempt } })),
	}) as unknown as NonNullable<WorkerSources["dispatches"]>;
	const read = (fields: Partial<WorkerSources> & { sessions?: TerminalSession[] } = {}) => workersOf(repository, sources({ arenas, dispatches: dispatched(), ...fields }));
	const working = ["claude", "codex"].map(tool => session(tool, `/w/${tool}`, { status: { state: "working" } as TerminalSession["status"] }));

	test("one card stands for every agent, counted once, and it needs you when one does", () => {
		const [race, other, ...rest] = read({ sessions: working });
		expect(rest).toEqual([]);
		expect(other!.key).toBe("#2");
		expect([race!.key, race!.words, race!.group, race!.name]).toEqual(["#12", "2 agents racing", "working", "Arena gh-12"]);
		expect(race!.race!.members.map(member => [member.label, member.worker.worktree.path])).toEqual([["claude-1", "/w/claude"], ["codex-1", "/w/codex"]]);
		const [asking] = read({ sessions: [working[0]!, session("codex", "/w/codex", { status: { state: "blocked", kind: "permission" } as TerminalSession["status"] })] });
		expect([asking!.group, needsYouCount([asking!])]).toEqual(["needs-you", 1]);
	});

	test("once every agent stopped it asks the person to pick, with what the orchestrator recommends", () => {
		const [race] = read({ dispatches: dispatched({ stopped: true, recommended: { label: "codex-1", reason: "Its tests pass." } }) });
		expect([race!.words, race!.group]).toEqual(["Pick a winner", "needs-you"]);
		const markup = renderToStaticMarkup(<OrchestrationBoardView workers={[race!]} limit={3} limitText={{ workflow: null, before: "At most" }} onLimit={() => {}} onStart={() => {}} onRemove={() => {}} onAgent={() => {}} onCopyBrief={() => {}} onOpenArena={() => {}} onOpen={() => {}} onOpenPullRequest={() => {}} />);
		expect(markup).toContain("Open arena");
		expect(markup).toContain("claude-1 \u00b7 Claude Code");
		expect(markup).toContain("The orchestrator recommends codex-1: Its tests pass.");
		expect(markup.match(/<article/g)).toHaveLength(1);
	});

	test("the kept attempt is a worker as any other, though its arena is still listed", () => {
		const state = dispatched();
		state.workers = state.workers.slice(1).map(worker => ({ ...worker, attempt: { arena: "gh-12", label: "codex-1", kept: true } }));
		expect(read({ dispatches: state }).map(worker => [worker.worktree.path, worker.race])).toEqual([["/w/codex", undefined], ["/w/other", undefined]]);
	});
});
