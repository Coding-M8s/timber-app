/*
 * One Orchestration for every repository (issue 1654): what counts as waiting,
 * that the row, the tabs, the cards, and the header agree on it, what is read
 * at launch, and the way back from a worktree.
 */
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { coverOf, onScreen, orchestrationShown, worktreeShown } from "../src/mainview/on-screen";
import { NOT_WORKERS_NOTE, PLAN_WAIT_WORDS, allOrchestration, orchestratorIn, repositoryOrchestration, waitingIn } from "../src/mainview/orchestration-state";
import type { AppState } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import type { CrewQuestion } from "../src/shared/crew";
import { type MergeRecord, mergeView } from "../src/shared/crew-merge";
import { type CrewPlanView, noCrewPlan } from "../src/shared/crew-plan";
import type { DispatchedWorker } from "../src/shared/dispatch";
import type { SavedDispatches } from "../src/shared/dispatch-queue";
import type { FollowUpView } from "../src/shared/follow-up";
import type { Repository } from "../src/shared/model";
import type { ReviewLoopCard } from "../src/shared/review-loop";
import { manualClock } from "./support/clock";

const [timber, api] = sampleRepositories as [Repository, Repository];
/** A third repository, where no agent runs and no worktree is a worker. */
const plain = { ...api.worktrees[0]!, id: "/work/docs-site/.git", path: "/work/docs-site" };
const notes = { ...plain, id: "/work/docs-site/.git/worktrees/notes", path: "/work/docs-site-notes", branch: "notes" };
const docs: Repository = { ...api, path: "/work/docs-site", name: "docs-site", worktrees: [plain, notes] };
const repositories = [timber, api, docs];
const [TIMBER, API, DOCS] = [timber.path, api.path, docs.path];

const settle = async () => {
	for (let round = 0; round < 12; round++) await Bun.sleep(0);
};

async function started(engine = createMockEngine(repositories)) {
	await engine.savePreferences({ showOrchestration: true });
	const store = createAppStore(engine, manualClock().schedule);
	store.start();
	await settle();
	return { engine, store };
}

const listed = (state: AppState, path: string) => state.repositories.find(repository => repository.path === path) as Repository;
const lookup = timber.worktrees.find(worktree => worktree.branch === "feat/github-issue-lookup")!;
const main = timber.worktrees.find(worktree => worktree.path === TIMBER)!;

/** The store with timber's orchestrator running, and a way for it to propose a plan. */
async function orchestrated() {
	const { engine, store } = await started();
	await store.locateAgents();
	await settle();
	await store.runOrchestrator(TIMBER, orchestratorIn(store.getState(), TIMBER).target!, null);
	await settle();
	const session = store.getState().terminals.find(one => one.orchestrator)!.id;
	const propose = async () => {
		const request = (await engine.crewCommand(session, { command: "propose", text: JSON.stringify({ tasks: [{ title: "Fix a typo", brief: "Fix it.", branch: "fix-typo" }] }) }))!;
		await engine.crewReply(request);
		await settle();
	};
	return { engine, store, propose };
}

describe("what waits for the person", () => {
	const question = (held?: true) => ({ id: "q", session: "s", repository: TIMBER, worktree: lookup.id, path: lookup.path, name: "Claude", text: "Which parser?", askedAt: 0, waiting: true, ...(held ? { held } : {}) }) as CrewQuestion;
	const review = { worktree: lookup.path, words: "Two points are open.", notes: [], points: [], needsYou: true, actions: [] } as unknown as ReviewLoopCard;
	const message = (asks?: true) => ({ id: "f", worktree: lookup.path, from: "orchestrator", text: "Rebase first.", reason: "", send: "when-ready", held: false, sending: false, ...(asks ? { asks } : {}) }) as unknown as FollowUpView;
	const plan = (change: Partial<CrewPlanView>) => ({ repository: TIMBER, paused: false, deciding: false, proposed: null, approved: null, asks: [], ...change }) as CrewPlanView;
	const merge = { on: true, cards: [{ worker: "fix", worktree: lookup.path, words: "Waits for your merge.", needsYou: true, asks: true, held: false, merged: false }] } as unknown as NonNullable<CrewPlanView["merge"]>;
	const proposed = (heard: boolean) => ({ id: "p", revision: 1, rows: [{}, {}], heard }) as unknown as CrewPlanView["proposed"];

	const of = async (change: Partial<AppState>) => {
		const { store } = await started();
		const state = { ...store.getState(), crewQuestions: [], followUps: {}, reviewLoops: {}, crewPlans: {}, ...change };
		return repositoryOrchestration(state, listed(state, TIMBER));
	};

	test("each thing the app keeps for a worker puts it in Needs you, with why", async () => {
		expect((await of({})).waiting).toBe(0);
		for (const [change, words, subtitle] of [
			[{ crewQuestions: [question()] }, "Asks a question", "Which parser?"],
			[{ reviewLoops: { [TIMBER]: [review] } }, "Review waits", "Two points are open."],
			[{ followUps: { [TIMBER]: [message(true)] } }, "Message waits", "Rebase first."],
			[{ crewPlans: { [TIMBER]: plan({ merge }) } }, "Merge waits", "Waits for your merge."],
		] as const) {
			const repository = await of(change as Partial<AppState>);
			const row = repository.workers.find(each => each.worker.worktree.path === lookup.path)!;
			expect([repository.waiting, row.worker.group, row.waits, row.words, row.subtitle]).toEqual([1, "needs-you", true, words, subtitle]);
			expect(repository.workers[0]).toBe(row);
		}
	});

	test("a question first, and one worker counts once however much waits", async () => {
		const repository = await of({ crewQuestions: [question()], reviewLoops: { [TIMBER]: [review] }, followUps: { [TIMBER]: [message(true)] } });
		expect([repository.waiting, repository.workers.find(row => row.waits)!.words]).toEqual([1, "Asks a question"]);
	});

	test("a question the orchestrator answers and a message that waits for the agent do not count", async () => {
		expect((await of({ crewQuestions: [question(true)], followUps: { [TIMBER]: [message()] } })).waiting).toBe(0);
	});

	test("each plan decision counts, on the orchestrator's row, which then opens the board", async () => {
		const ask = { id: "a", session: "s", worker: "fix", brief: "", agent: "Claude Code", reason: "It needs a task." };
		const add = { id: "b", session: "s", from: "fix", worker: "more", brief: "", heard: true };
		const repository = await of({ crewPlans: { [TIMBER]: plan({ proposed: proposed(true), asks: [ask], adds: [add] as never }) } });
		expect([repository.waiting, repository.orchestrator!.words, repository.orchestrator!.subtitle, repository.orchestrator!.opens, repository.card])
			.toEqual([3, PLAN_WAIT_WORDS.plan, "A plan with 2 tasks waits for you", null, true]);
	});

	test("a plan no decision reaches does not count", async () => {
		expect((await of({ crewPlans: { [TIMBER]: plan({ proposed: proposed(false) }) } })).waiting).toBe(0);
	});

	test("a merge counts as its notification does, not for a line that only says why the app never merges it", async () => {
		const merging = (task: Partial<DispatchedWorker>, record?: Partial<MergeRecord>, paused?: true) => {
			const worker = { worktree: lookup.path, tracker: "github", key: "41", delegated: "GH-41", workflow: null, agent: "Codex", ...task } as DispatchedWorker;
			const row = { id: 1, title: "Look up", brief: "Do it.", issue: { kind: "use", tracker: "github", key: "41" }, agent: "Codex", delegatedBy: "request" } as const;
			const saved: SavedDispatches = {
				workers: [worker], queue: [], limit: 3,
				crewPlan: { ...noCrewPlan(), approved: { id: "p", goal: "Goal", rows: [row], merge: true }, ...(paused ? { paused } : {}) },
				...(record ? { merges: { pulls: [{ worktree: lookup.path, worker: "GH-41", pull: 1, url: "https://github.com/a/b/pull/1", since: 0, conflicts: 0, ...record }] } } : {}),
			};
			return of({ crewPlans: { [TIMBER]: plan({ merge: mergeView(saved, () => undefined) }) } });
		};
		const waits = { waits: { why: "A review asks for changes.", person: true } };
		for (const repository of [await merging({ approvedAlone: true }), await merging({ attempt: { arena: "a", label: "one" } }), await merging({}, waits, true)]) expect(repository.waiting).toBe(0);
		const counted = await merging({}, waits);
		expect([counted.waiting, counted.workers.find(row => row.waits)!.words]).toEqual([1, "Merge waits"]);
	});

	test("a question in the main checkout's orchestrator counts for the orchestrator", async () => {
		const asked = { ...question(), worktree: main.id, path: main.path };
		const { store } = await orchestrated();
		const state = { ...store.getState(), crewQuestions: [asked] };
		const repository = repositoryOrchestration(state, listed(state, TIMBER));
		expect([repository.waiting, repository.orchestrator?.words]).toEqual([1, "Asks a question"]);
	});

	test("a repository whose only agent is in a worktree that is no worker has a card that says so", async () => {
		const { store } = await started();
		expect(allOrchestration(store.getState()).find(each => each.path === DOCS)!.card).toBe(false);
		await store.openTerminal({ repository: DOCS, worktree: notes.path, cols: 80, rows: 24, agent: "Claude Code" });
		await settle();
		const card = allOrchestration(store.getState()).find(each => each.path === DOCS)!;
		expect([card.card, card.orchestrator, card.workers, card.note]).toEqual([true, null, [], NOT_WORKERS_NOTE]);
	});
});

describe("the row, the tabs, the cards, and the header", () => {
	async function waiting() {
		const { engine, store } = await started();
		await store.openTerminal({ repository: TIMBER, worktree: lookup.path, cols: 80, rows: 24, agent: "Claude Code" });
		await settle();
		const session = store.getState().terminals.find(candidate => candidate.path === lookup.path)!;
		engine.agentStatus(session.id, "state=blocked:kind=permission");
		await settle();
		return { engine, store, session };
	}
	const badges = (markup: string, start: string) => [...markup.matchAll(new RegExp(`<button[^>]*class="${start}[\\s\\S]*?</button>`, "g"))].map(button => /class="count-badge"[^>]*>(\d+)</.exec(button[0])?.[1] ?? "0");

	test("agree on the count, across every repository", async () => {
		const { store } = await waiting();
		store.openOrchestration(null);
		const all = allOrchestration(store.getState());
		const total = waitingIn(all);
		expect(total).toBeGreaterThan(0);
		const markup = renderToStaticMarkup(<App store={store} />);
		const cards = all.filter(repository => repository.card);
		// The Issues row, before Orchestration's, has no badge.
		expect(badges(markup, "row global-row")).toEqual(["0", String(total)]);
		expect(badges(markup, "global-tab")).toEqual(["0", ...cards.map(repository => String(repository.waiting))]);
		expect(badges(markup, "repository-card-head")).toEqual(cards.map(repository => String(repository.waiting)));
		expect(markup).toContain(`${total} waiting for you \u00b7 ${cards.reduce((sum, each) => sum + each.workers.length, 0)} workers in ${cards.length} `);
		store.openOrchestration(TIMBER);
		const board = renderToStaticMarkup(<App store={store} />);
		const timber = all.find(repository => repository.path === TIMBER)!;
		expect(board).toContain(`${timber.waiting} waiting for you \u00b7 ${timber.workers.length} workers</p>`);
		expect(board).toContain(`Needs you<span class="orchestration-group-count">${timber.workers.filter(row => row.worker.group === "needs-you").length}</span>`);
	});

	test("counts a folded repository and one in a folded group", async () => {
		const { store } = await waiting();
		const before = waitingIn(allOrchestration(store.getState()));
		store.toggleGroup(TIMBER);
		const state = { ...store.getState(), repositoryGroups: { groups: [{ id: "g", name: "Clients", color: 1 }], membership: { [TIMBER]: "g" } } } as AppState;
		store.toggleRepositoryGroup("g");
		expect(waitingIn(allOrchestration({ ...state, layout: store.getState().layout }))).toBe(before);
		expect(renderToStaticMarkup(<App store={store} />)).toMatch(new RegExp(`class="row global-row[\\s\\S]*?class="count-badge"[^>]*>${before}<`));
	});

	test("repositories with no agents are named under the cards, and each opens its board with Start", async () => {
		const { store } = await started();
		store.openOrchestration(null);
		const quiet = allOrchestration(store.getState()).filter(repository => !repository.card);
		expect(quiet.map(repository => repository.path)).toContain(DOCS);
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain("No agents running:");
		for (const { name } of quiet) expect(markup).toContain(`aria-label="Open the Orchestration board of ${name}">${name}</button>`);
		store.openOrchestration(DOCS);
		const board = renderToStaticMarkup(<App store={store} />);
		expect(board).toContain('aria-label="Orchestration of ');
		expect(board).toMatch(/>Start<\/button>/);
		// Its tab is there while its board shows.
		expect(badges(board, "global-tab")).toHaveLength(allOrchestration(store.getState()).filter(each => each.card).length + 2);
	});
});

describe("before any board was opened", () => {
	test("what the count reads is read for every repository at launch", async () => {
		const { store } = await started();
		const read = () => (["dispatches", "crewPlans", "followUps", "reviewLoops"] as const).map(kind => Object.keys(store.getState()[kind]).sort());
		const every = [TIMBER, API, DOCS].sort();
		for (const paths of read()) expect(paths).toEqual(expect.arrayContaining(every));
		expect(store.getState().main).toBeNull();
	});

	test("turning Orchestration on reads every repository again", async () => {
		const engine = createMockEngine(repositories);
		let asked: string[] = [];
		for (const name of ["readDispatches", "readCrewPlan", "readFollowUps", "readReviewLoops"] as const) {
			const read = engine[name].bind(engine) as (repository: string) => Promise<never>;
			engine[name] = repository => {
				asked.push(`${name} ${repository}`);
				return read(repository);
			};
		}
		const { store } = await started(engine);
		await store.savePreferences({ showOrchestration: false });
		await settle();
		asked = [];
		await store.savePreferences({ showOrchestration: true });
		await settle();
		expect(new Set(asked).size).toBe(4 * repositories.length);
	});

	test("a plan that waits is counted by a window opened after it was proposed", async () => {
		const { engine, propose } = await orchestrated();
		await propose();
		const later = await started(engine);
		await settle();
		expect(repositoryOrchestration(later.store.getState(), listed(later.store.getState(), TIMBER)).waiting).toBe(1);
	});
});

describe("the dashboard on screen", () => {
	test("covers the worktree, holds back no board's notices, and survives the list being read again", async () => {
		const { engine, store } = await started();
		store.openOrchestration(null);
		const on = () => onScreen(store.getState());
		expect([coverOf(on()), orchestrationShown(on())]).toEqual([{ kind: "orchestration", repository: null }, null]);
		engine.setRepositories([timber, api]);
		await store.refresh();
		await settle();
		expect(on()).toEqual({ kind: "orchestration", repository: null });
	});

	test("a click on a crew notice opens its repository's board, though another one shows", async () => {
		const { engine, store, propose } = await orchestrated();
		store.openOrchestration(API);
		await propose();
		const notice = engine.notices().find(each => each.title === "A plan waits for your approval")!;
		engine.clickNotice(notice.session);
		await settle();
		expect(orchestrationShown(onScreen(store.getState()))).toBe(TIMBER);
	});
});

describe("the way back from a worktree", () => {
	const header = (markup: string) => markup.includes(">Back to Orchestration</button>");
	const other = api.worktrees[0]!;

	test("goes to the dashboard or board the worktree was opened from, and stays while moving between worktrees", async () => {
		for (const from of [null, TIMBER]) {
			const { store } = await started();
			expect(header(renderToStaticMarkup(<App store={store} />))).toBe(false);
			store.openOrchestration(from);
			store.select(lookup.id);
			expect(worktreeShown(onScreen(store.getState()))).not.toBeNull();
			store.select(other.id);
			expect(header(renderToStaticMarkup(<App store={store} />))).toBe(true);
			store.returnToView();
			expect(onScreen(store.getState())).toEqual({ kind: "orchestration", repository: from });
			store.select(lookup.id);
			store.openBoard(TIMBER);
			expect(store.getState().viewReturn).toBeNull();
			store.select(lookup.id);
			expect(header(renderToStaticMarkup(<App store={store} />))).toBe(false);
		}
	});

	test("a session opened from a card or a tile has it too", async () => {
		const { store } = await started();
		await store.openTerminal({ repository: TIMBER, worktree: lookup.path, cols: 80, rows: 24, agent: "Claude Code" });
		await settle();
		const session = store.getState().terminals.find(candidate => candidate.path === lookup.path)!;
		store.openOrchestration(null);
		store.revealSession(session.id, true);
		await settle();
		expect(store.getState().viewReturn).toEqual({ view: "orchestration", repository: null });
	});

	test("is hidden while Orchestration is off, and goes to the dashboard once the repository left the list", async () => {
		const { engine, store } = await started();
		store.openOrchestration(API);
		store.select(lookup.id);
		await store.savePreferences({ showOrchestration: false });
		expect(header(renderToStaticMarkup(<App store={store} />))).toBe(false);
		await store.savePreferences({ showOrchestration: true });
		engine.setRepositories([timber, docs]);
		await store.refresh();
		await settle();
		store.returnToView();
		expect(onScreen(store.getState())).toEqual({ kind: "orchestration", repository: null });
	});
});
