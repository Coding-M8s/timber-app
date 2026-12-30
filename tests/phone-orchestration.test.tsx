import type { CrewPlanView } from "../src/shared/crew-plan";
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { limitOf, limitWords, queuedRows } from "../src/mainview/dispatch-queue-format";
import { OrchestrationBoardView } from "../src/mainview/components/OrchestrationBoard";
import { workersOf } from "../src/mainview/orchestration-format";
import { createDemoEngine } from "../src/phone/demo-engine";
import { type PhoneWorkerSources, boardLayout, describeCardFoot, describeMergedPull, describeQueuedWait, describeRowCount, lastLines, orchestrationOn, phoneBoard, phoneWorkers, readOrchestrationChoice, writeOrchestrationChoice } from "../src/phone/orchestration";
import { type OrchestrationEngine, createPhoneOrchestration } from "../src/phone/orchestration-reads";
import { type FollowSession, createScreenPool } from "../src/phone/screen-pool";
import { OrchestrationSwitch } from "../src/phone/screens/OrchestrationSwitch";
import { OrchestrationScreen } from "../src/phone/screens/OrchestrationScreen";
import { followLines } from "../src/phone/follow-lines";
import { sessionsIn } from "../src/phone/phone-format";
import { cardPlace, shiftOfCard } from "../src/phone/use-card-place";
import type { DispatchState } from "../src/shared/dispatch";
import type { IssueLookup } from "../src/shared/issues";
import type { Repository } from "../src/shared/model";
import { PHONE_METHODS, type PhoneEngine } from "../src/shared/phone/methods";
import { MAX_PATH_LENGTH } from "../src/shared/phone/action-params";
import type { CrewQuestion } from "../src/shared/crew";
import { dispatchesForPhone } from "../src/shared/dispatch";

/** The phone's Orchestration row, board, and switch (issue 1093), over the demo's own data, without a page. */

const TIMBER = "/work/timber";
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
/** Long enough for reads that answer at once, one after another, to end. */
const quiet = async () => {
	for (let turn = 0; turn < 10; turn += 1) await settle();
};

/** The demo's timber as the phone reads it, with fix/macos-portability's agent needing the person and one worktree merged. */
async function demo() {
	const engine = await createDemoEngine();
	const repository = (await engine.listRepositories()).find(each => each.path === TIMBER)!;
	const sources = {
		arenas: await engine.listArenas(TIMBER), pullRequests: await engine.readPullRequests(TIMBER),
		sessions: await engine.listTerminals(), sleeping: [], dispatches: await engine.readDispatches(TIMBER), issues: {},
	} satisfies PhoneWorkerSources;
	return { engine, repository, sources };
}

/** The same repository with the first worktree's pull request merged. */
const withMerged = (sources: Awaited<ReturnType<typeof demo>>["sources"], branch: string) => ({
	...sources,
	pullRequests: sources.pullRequests.ok ? { ...sources.pullRequests, worktrees: sources.pullRequests.worktrees.map(entry => entry.branch === branch && entry.outcome === "found" ? { ...entry, pullRequest: { ...entry.pullRequest, state: "merged" as const } } : entry) } : sources.pullRequests,
});

function render(engine: PhoneEngine, repository: Repository, sources: Awaited<ReturnType<typeof demo>>["sources"] & Pick<PhoneWorkerSources, "questions">, read = true, notice: string | null = null) {
	const board = createPhoneOrchestration(TIMBER);
	const state = { dispatches: read ? sources.dispatches : undefined, pullRequests: sources.pullRequests, issues: {}, notice, plan: null, offer: null, followUps: null };
	return renderToStaticMarkup(<OrchestrationScreen engine={engine} repository={repository} board={{ ...board, getState: () => state }} workspace={sources} status="demo" onBack={() => undefined} onOpen={() => undefined} onOpenArena={() => undefined} onDispatch={() => undefined} onPlan={() => undefined} onReview={() => undefined} planFolds={{ plans: {}, keep: () => undefined }} />);
}

/** Each group's name and count, in the order they are drawn. */
const groupsIn = (markup: string, heading: RegExp) => [...markup.matchAll(heading)].map(([, name, count]) => [name!.trim(), Number(count)]);

describe("the switch", () => {
	test("is off until the person turns it on, and the row shows only while both are on", () => {
		expect([null, "", "true", "off"].map(readOrchestrationChoice)).toEqual([false, false, false, false]);
		expect([true, false].map(on => readOrchestrationChoice(writeOrchestrationChoice(on)))).toEqual([true, false]);
		expect([orchestrationOn(true, true), orchestrationOn(true, false), orchestrationOn(true, null), orchestrationOn(false, true)]).toEqual([true, false, false, false]);
	});

	test("says to turn it on at the desktop only when the desktop said it is off", () => {
		const row = (desktop: boolean | null) => renderToStaticMarkup(<OrchestrationSwitch on={false} desktop={desktop} onChange={() => undefined} />);
		expect(row(false)).toContain("Turn it on there, in Settings, Orchestration.");
		for (const desktop of [true, null]) expect(row(desktop)).not.toContain("Turn it on there");
		expect(row(true)).toContain("Shows an Orchestration row in each repository on this phone. It must be on at the desktop too.");
		expect(row(true)).toContain('aria-checked="false"');
	});
});

test("what the phone sends is taken only in its exact shape, and neither call writes", () => {
	expect([PHONE_METHODS.readShowOrchestration.writes, PHONE_METHODS.readDispatches.writes]).toEqual([false, false]);
	expect(PHONE_METHODS.readShowOrchestration.params()).toEqual({ ok: true, value: undefined });
	expect(PHONE_METHODS.readDispatches.params("/r")).toEqual({ ok: true, value: "/r" });
	for (const bad of [undefined, null, "", 7, { repository: "/r" }, ["/r"], "x".repeat(MAX_PATH_LENGTH + 1)]) expect(PHONE_METHODS.readDispatches.params(bad)).toMatchObject({ ok: false });
});

describe("the board", () => {
	test("has the desktop board's groups, order, and counts, for the same data", async () => {
		const { engine, repository, sources: read } = await demo();
		for (const sources of [read, withMerged(read, "feat/github-issue-lookup")]) {
			const workers = workersOf(repository, { ...sources, sessionsOf: worktree => sessionsIn(sources.sessions, worktree), asleep: () => false, seen: {}, dispatches: sources.dispatches ?? undefined });
			const queued = queuedRows(sources.dispatches ?? undefined);
			const nothing = () => undefined;
			const desktop = renderToStaticMarkup(<OrchestrationBoardView name="timber" workers={workers} queued={queued} limit={limitOf(sources.dispatches!)} limitText={limitWords(sources.dispatches!)} onLimit={nothing} onStart={nothing} onRemove={nothing} onAgent={nothing} onScorecard={nothing} onDispatch={nothing} onOpen={nothing} onOpenPullRequest={nothing} onCopyBrief={nothing} onOpenArena={nothing} />);
			const phone = render(engine, repository, sources);
			const groups = groupsIn(phone, /class="worker-group-name">([^<]+)<span class="worker-group-count">(\d+)/g);
			expect(groups).toEqual(groupsIn(desktop, /class="orchestration-group-title">([^<]+)<span class="orchestration-group-count">(\d+)/g));
			expect(groups.map(([name]) => name)).toEqual(sources === read ? ["Needs you", "Pull request open", "Working", "Queued"] : ["Needs you", "Working", "Queued", "Merged"]);
			const summary = /class="orchestration-summary" role="status">([^<]+)/.exec(desktop)![1]!;
			expect(phone).toContain(`data-worker-summary="true">${summary}<`);
		}
	});

	test("has two buttons on a card with an open pull request, a highlighted card for a worker that needs you, and no field for the limit", async () => {
		const { engine, repository, sources } = await demo();
		const phone = render(engine, repository, sources);
		expect(phone.match(/data-buttons="2"/g)).toHaveLength(2);
		expect(phone.match(/worker-card highlighted/g)).toHaveLength(1);
		// The demo's race runs no workflow, so no one workflow is every worker's.
		expect(phone).toContain("At most 5 at once");
		expect(phone).toContain("Blocked in Jira");
		expect(phone).toContain("Waits for TIM-91");
		expect(phone).not.toContain("<select");
	});

	test("names the one workflow every dispatched worker runs, over the workers-at-once count", async () => {
		const { engine, repository, sources } = await demo();
		const dispatches = { ...sources.dispatches!, workers: sources.dispatches!.workers.filter(worker => worker.attempt === undefined) };
		expect(render(engine, repository, { ...sources, dispatches })).toContain("Workers run <code>implement</code>, at most 5 at once");
	});

	test("a queued card has the command it runs and Start now and Remove, off while it starts, and Dispatch is under the board (issue 1094)", async () => {
		const { engine, repository, sources } = await demo();
		const phone = render(engine, repository, sources);
		for (const { command, label } of queuedRows(sources.dispatches!)) {
			expect(phone).toContain(renderToStaticMarkup(<>{command}</>));
			for (const button of ["start", "remove"]) expect(new RegExp(`<button[^>]*data-queue-${button}="${label}"[^>]*>`).exec(phone)?.[0]).not.toContain("disabled");
		}
		expect(phone).toMatch(/class="form-foot"><button[^>]*class="button-main"[^>]*data-dispatch="true"[^>]*>Dispatch\u2026</);
		const [first, ...rest] = sources.dispatches!.queue;
		const starting = render(engine, repository, { ...sources, dispatches: { ...sources.dispatches!, queue: [{ ...first!, now: true }, ...rest] } });
		expect(/<button[^>]*data-queue-start="TIM-95"[^>]*>/.exec(starting)?.[0]).toContain("disabled");
		expect(/<button[^>]*data-queue-start="TIM-96"[^>]*>/.exec(starting)?.[0]).not.toContain("disabled");
	});

	test("says over the cards how a press went, and only then (issue 1094)", async () => {
		const { engine, repository, sources } = await demo();
		expect(render(engine, repository, sources)).not.toContain("data-worker-notice");
		expect(render(engine, repository, sources, true, "51 is not in the queue any more.")).toMatch(/role="alert"[^>]*>51 is not in the queue any more\.</);
		const board = createPhoneOrchestration(TIMBER);
		board.tell("why");
		expect(board.getState().notice).toBe("why");
		board.tell(null);
		expect(board.getState().notice).toBeNull();
	});

	test("says what is being read before it states a limit or that there are no workers", async () => {
		const { engine, repository, sources } = await demo();
		const empty = { ...repository, worktrees: repository.worktrees.filter(worktree => worktree.primary) };
		const reading = render(engine, empty, sources, false);
		expect(reading).toContain("Reading the queue.");
		expect(reading).not.toContain("at once");
		expect(reading).not.toContain("No workers yet");
		expect(render(engine, empty, { ...sources, dispatches: { ...sources.dispatches!, queue: [] } })).toContain("No workers yet");
		expect(phoneBoard(empty, { ...sources, dispatches: null }).notes).toEqual(["Where the queue stands could not be read."]);
		const being = phoneBoard(empty, { ...sources, pullRequests: undefined, dispatches: { ...sources.dispatches!, starting: [{ tracker: "jira", key: "TIM-95" }] } });
		expect(being.notes).toEqual(["Creating the worktree for TIM-95.", "Reading the pull requests."]);
	});

	test("counts who needs you on the row, once the arenas are known", async () => {
		const { repository, sources } = await demo();
		expect(describeRowCount(repository, sources)).toBe("1 needs you");
		expect(describeRowCount(repository, { ...sources, arenas: undefined })).toBe("");
		expect(describeRowCount(repository, { ...sources, sessions: [] })).toBe("");
	});

	test("a queued card its plan holds says why, and Start anyway is on (issue 1230)", async () => {
		const { engine, repository, sources } = await demo();
		const [first, ...rest] = sources.dispatches!.queue;
		const limit = { why: "Codex's 5-hour limit has 6% left.", resetsAt: null };
		const held = { ...sources.dispatches!, queue: [{ ...first!, wait: null, unread: null, limit }, ...rest] };
		const markup = render(engine, repository, { ...sources, dispatches: held });
		expect(markup).toContain("Codex&#x27;s 5-hour limit has 6% left.");
		const button = /<button[^>]*data-queue-start="TIM-95"[^>]*>[^<]*/.exec(markup)![0];
		expect(button).toContain("Start anyway");
		expect(button).not.toContain("disabled");
		const [unknown] = queuedRows({ ...held, queue: [{ ...first!, wait: null, unread: null, limitUnknown: true }] });
		expect(describeQueuedWait(unknown!)).toEndWith(". Plan limit unknown");
	});

	test("words a queued issue, a merged worker, and a card's foot", async () => {
		const { sources, repository } = await demo();
		const [line] = queuedRows(sources.dispatches!);
		expect(describeQueuedWait(line!)).toBe("Blocked in Jira");
		expect(describeQueuedWait({ ...line!, line: { ...line!.line, wait: null } })).toBe("Starts when a place is free");
		expect(describeQueuedWait({ ...line!, starting: true, note: "Starting in a new worktree" })).toBe("Starting in a new worktree");
		const pull = { number: 57, url: "", open: false, flags: ["#57", "merged"], sentence: "" };
		expect([describeMergedPull({ pull }), describeMergedPull({ pull: null })]).toEqual(["PR #57, merged", "Merged"]);
		expect(describeCardFoot({ pull, changes: ["2 ahead of base", "Clean"] })).toBe("2 ahead of base, Clean");
		expect(describeCardFoot({ pull: { ...pull, open: true, flags: ["#57", "checks fail"] }, changes: ["Clean"] })).toBe("#57 \u00b7 checks fail");
		const before = phoneBoard(repository, sources).groups;
		expect(boardLayout(before)).toBe(boardLayout(phoneBoard(repository, sources).groups));
		expect(boardLayout(phoneBoard(repository, { ...sources, sessions: [] }).groups)).not.toBe(boardLayout(before));
		expect(phoneWorkers(repository, { ...sources, sessions: [], sleeping: repository.worktrees.map(worktree => worktree.id) }).flatMap(worker => worker.race?.members.map(member => member.worker) ?? worker).every(worker => worker.words === "Asleep")).toBe(true);
	});

	test("draws a screen's last lines: down to the cursor or the last text, without the blank rows above", () => {
		expect(lastLines(0, ["", "", ""])).toBe("");
		expect(lastLines(1, ["", "one", "two", "", ""])).toBe("one\ntwo");
		expect(lastLines(3, ["one", "", "", "", ""])).toBe("one\n\n\n");
	});
});

describe("a race on the board (issue 1324)", () => {
	const raceCard = (markup: string) => /<li class="worker-card race-card[\s\S]*?data-open-arena="[^"]*"[^>]*>[^<]*<\/button>/.exec(markup)?.[0] ?? "";

	test("is one card with each agent's state, what the orchestrator recommends, and its arena", async () => {
		const { engine, repository, sources } = await demo();
		const phone = render(engine, repository, sources);
		expect(phone.match(/data-race="retry-backoff"/g)).toHaveLength(1);
		const card = raceCard(phone);
		expect(card).toContain("2 agents racing");
		expect([...card.matchAll(/data-racer="([^"]+)"/g)].map(([, label]) => label)).toEqual(["claude-1", "codex-1"]);
		expect(card).toContain("Done");
		expect(card).toContain("Working");
		expect(card).toContain("The orchestrator recommends claude-1: It tests the backoff it added.");
		expect(card.match(/data-open-worker=/g)).toHaveLength(2);
		expect(card).toContain('data-open-arena="retry-backoff"');
		// Its agents have no cards of their own.
		expect(phone.match(/data-worker="[^"]*arena-retry-backoff/g)).toBeNull();
	});

	test("shows what one of its agents asks under that agent, to be answered there", async () => {
		const { engine, repository, sources } = await demo();
		const asker = repository.worktrees.find(worktree => worktree.path.endsWith("retry-backoff-codex-1"))!;
		const session = sources.sessions.find(each => each.path === asker.path)!;
		const questions = [{ id: "0".repeat(32), session: session.id, worktree: asker.id, name: "Codex", text: "Keep the old delay?", choices: [], held: false }] as unknown as CrewQuestion[];
		const card = raceCard(render(engine, repository, { ...sources, questions }));
		const codex = /data-racer="codex-1"[\s\S]*$/.exec(card)![0];
		expect(codex).toContain("Keep the old delay?");
		expect(card.split('data-racer="codex-1"')[0]).not.toContain("Keep the old delay?");
	});

	test("is told to a phone with its recommendation, and still without what workers reported", () => {
		const attempt = { arena: "a", label: "codex-1", recommended: { label: "codex-1", reason: "Smaller." } };
		const state = { repository: TIMBER, starting: [], failures: [], queue: [], limit: 3, taken: 0, notOffered: [], workers: [{ tracker: "github", key: "1", workflow: null, agent: null, worktree: "/w", attempt, report: "secret", lastAnswer: { id: "1", by: "person", question: "q", text: "t" } }] } as DispatchState;
		expect(dispatchesForPhone(state).workers).toEqual([{ tracker: "github", key: "1", workflow: null, agent: null, worktree: "/w", attempt }]);
	});
});

describe("what the board reads", () => {
	const found = (key: string): IssueLookup => ({ ok: true, outcome: "found", issue: { tracker: "github", key, url: "", title: `Title ${key}`, status: { name: "Open", category: "open" }, assignee: null } });
	const worktree = (id: string, key: string) => ({ id, path: `/w/${id}`, issue: { kind: "linked", tracker: "github", key, url: "" } });
	const repositoryOf = (...worktrees: object[]) => ({ path: "/r", worktrees }) as unknown as Repository;
	const state = (limit: number, repository = "/r"): DispatchState => ({ repository, starting: [], failures: [], workers: [], queue: [], limit, taken: 0, notOffered: [] });

	function engine(over: Partial<OrchestrationEngine> = {}) {
		const asked: string[] = [];
		let tell: (next: DispatchState) => void = () => {};
		const made: OrchestrationEngine = {
			readDispatches: async () => state(3),
			readCrewPlan: async () => null,
			onCrewPlanChanged: () => () => undefined,
			readFollowUps: async () => null,
			onFollowUpsChanged: () => () => undefined,
			readOrchestrator: async () => null,
			onSleepingSessionsChanged: () => () => undefined,
			onAgentsChanged: () => () => undefined,
			onDispatchesTold: listener => {
				tell = listener;
				return () => void (tell = () => {});
			},
			readIssue: async ({ worktree }) => {
				asked.push(worktree);
				return found(worktree.slice(-1));
			},
			...over,
		};
		return { made, asked, tell: (next: DispatchState) => tell(next) };
	}

	test("the titles are read one after another, once each, and again for an issue linked since", async () => {
		let now = 0;
		let most = 0;
		const { made, asked } = engine();
		const slow = { ...made, readIssue: async (request: Parameters<OrchestrationEngine["readIssue"]>[0]) => {
			most = Math.max(most, now += 1);
			await settle();
			now -= 1;
			return made.readIssue(request);
		} };
		const board = createPhoneOrchestration("/r");
		board.listed(repositoryOf(worktree("a1", "1"), worktree("a2", "2")), undefined);
		board.open(slow);
		await quiet();
		board.listed(repositoryOf(worktree("a1", "1"), worktree("a2", "2")), undefined);
		await quiet();
		expect([asked, most]).toEqual([["/w/a1", "/w/a2"], 1]);
		// The worktree links another issue now: its title is read, and an answer about the old one is not taken for it.
		board.listed(repositoryOf(worktree("a1", "9")), undefined);
		await quiet();
		expect(asked).toEqual(["/w/a1", "/w/a2", "/w/a1"]);
		expect(board.getState().issues.a1).toMatchObject({ key: "9", lookup: { ok: false } });
	});

	test("a state told while the read runs is newer, another repository's is not this one's, and a failed read keeps what was read", async () => {
		const answers: ((value: DispatchState | null) => void)[] = [];
		const { made, tell } = engine({ readDispatches: () => new Promise(resolve => answers.push(resolve)) });
		const board = createPhoneOrchestration("/r");
		const close = board.open(made);
		tell(state(9, "/other"));
		expect(board.getState().dispatches).toBeUndefined();
		tell(state(5));
		answers[0]!(state(1));
		await settle();
		expect(board.getState().dispatches?.limit).toBe(5);
		close();
		board.open(made);
		answers[1]!(null);
		await settle();
		expect(board.getState().dispatches?.limit).toBe(5);
		const unread = createPhoneOrchestration("/r");
		unread.open(engine({ readDispatches: () => Promise.reject(new Error("busy")) }).made);
		await settle();
		expect(unread.getState().dispatches).toBeNull();
	});

	test("a plan told beats a read begun before it, a failed read keeps the last one, and a new connection reads again", async () => {
		const answers: { resolve: (value: CrewPlanView | null) => void; reject: (error: Error) => void }[] = [];
		let hear: (next: CrewPlanView) => void = () => {};
		const { made } = engine({
			readCrewPlan: () => new Promise((resolve, reject) => answers.push({ resolve, reject })),
			onCrewPlanChanged: listener => {
				hear = listener;
				return () => undefined;
			},
		});
		const view = (paused: boolean, repository = "/r"): CrewPlanView => ({ repository, proposed: null, approved: null, asks: [], paused, deciding: false });
		const board = createPhoneOrchestration("/r");
		const close = board.open(made);
		hear(view(true, "/other"));
		expect(board.getState().plan).toBeUndefined();
		hear(view(true));
		answers[0]!.resolve(view(false));
		await settle();
		expect(board.getState().plan?.paused).toBe(true);
		close();
		board.open(made);
		answers[1]!.reject(new Error("busy"));
		await settle();
		expect(board.getState().plan?.paused).toBe(true);
		const again = board.rereadPlan();
		answers[2]!.resolve(view(false));
		await again;
		expect(board.getState().plan?.paused).toBe(false);
	});

	test("the pull requests last read are kept while a new connection has none yet", () => {
		const board = createPhoneOrchestration("/r");
		const list = { ok: true as const, worktrees: [] };
		board.listed(repositoryOf(), list);
		board.listed(repositoryOf(), undefined);
		expect(board.getState().pullRequests).toBe(list);
	});
});

describe("the card a board holds", () => {
	/** Cards 100 long with 10 between them, on a board scrolled this far whose view starts at 50. */
	const at = (scrolled: number, sideways = false) => ({ sideways, scrolled, start: 50, cards: ["a", "b", "c"].map((key, index) => ({ key, top: 50 + index * 110 - scrolled, bottom: 150 + index * 110 - scrolled })) });

	test("is the first in view, and none at the board's start", () => {
		expect(cardPlace(at(0))).toBeNull();
		expect(cardPlace(at(130))).toEqual({ kind: "row", key: "b", offset: -20, sideways: false });
		expect(cardPlace({ ...at(130), cards: [] })).toBeNull();
	});

	test("comes back where it was, at the start of the view after a turn, and is let go once it is gone", () => {
		const held = cardPlace(at(130))!;
		expect(shiftOfCard(at(200), held)).toBe(-70);
		expect(shiftOfCard(at(0, true), held)).toBe(110);
		expect(shiftOfCard(at(200), null)).toBe(-200);
		expect(shiftOfCard({ ...at(200), cards: [] }, held)).toBeNull();
	});
});

describe("which sessions are followed", () => {
	function pool(limit: number) {
		const log: string[] = [];
		const begun = new Map<string, () => void>();
		let rested: (() => void) | null = null;
		const follow: FollowSession = (id, _draw, ready) => {
			log.push(`+${id}`);
			begun.set(id, ready);
			return () => void log.push(`-${id}`);
		};
		const made = createScreenPool({ limit, follow, draw: () => undefined, later: act => {
			rested = act;
			return () => void (rested = null);
		} });
		return { made, log, begin: (id: string) => begun.get(id)!(), rest: () => rested?.() };
	}

	test("nothing before the board rests, then one after another, never more than the limit", () => {
		const { made, log, begin, rest } = pool(4);
		made.show(["a"]);
		made.show(["a", "b", "c", "d", "e"]);
		expect(log).toEqual([]);
		rest();
		expect(log).toEqual(["+a"]);
		for (const id of ["a", "b", "c", "d"]) begin(id);
		expect(log).toEqual(["+a", "+b", "+c", "+d"]);
		// The first card left the view, so the fifth gets its place.
		made.show(["b", "c", "d", "e"]);
		rest();
		expect(log).toEqual(["+a", "+b", "+c", "+d", "-a", "+e"]);
	});

	test("a card that moved keeps its place, and all end at once with the screen, also one still starting", () => {
		const { made, log, begin, rest } = pool(4);
		made.show(["a", "b"]);
		rest();
		begin("a");
		made.show(["b", "a"]);
		rest();
		expect(log).toEqual(["+a", "+b"]);
		made.show(["c"]);
		made.stop();
		rest();
		begin("b");
		expect(log).toEqual(["+a", "+b", "-a", "-b"]);
	});
});

test("a card counts emoji as the desktop's setting says, so its lines break where the desktop's do (issue 1124)", async () => {
	const frames = globalThis.requestAnimationFrame;
	globalThis.requestAnimationFrame = run => Number(setTimeout(run, 0, 0));
	using _frames = { [Symbol.dispose]: () => void (globalThis.requestAnimationFrame = frames) };
	const family = "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}";
	const drawnWith = async (more: { graphemes?: true }) => {
		const engine = {
			onTerminalOutput: () => () => undefined, onTerminalSize: () => () => undefined, onShownAsked: () => () => undefined,
			// Eight columns: the letters fit after two cells, not after six.
			subscribeTerminal: async () => ({ outcome: "subscribed", data: `${family}abcd`, seq: 1, cols: 8, rows: 4, ...more }),
			unsubscribeTerminal: () => undefined,
		} as unknown as Parameters<typeof followLines>[0];
		const drawn = Promise.withResolvers<string>();
		const stop = followLines(engine)("a", drawn.resolve, () => undefined);
		const text = await drawn.promise;
		stop();
		return text;
	};
	expect(await drawnWith({})).toBe(`${family}ab\ncd`);
	expect(await drawnWith({ graphemes: true })).toBe(`${family}abcd`);
});

test("following a card's session draws its last lines, says it was not seen, and stops with one unsubscribe", async () => {
	type Output = (part: { id: string; seq: number; data: string }) => void;
	type Asked = (asked: { id: string; ask: number }) => void;
	const listeners: { output?: Output; asked?: Asked } = {};
	const said: unknown[] = [];
	// Bun has no frames: each is drawn a turn later.
	const frames = globalThis.requestAnimationFrame;
	globalThis.requestAnimationFrame = run => Number(setTimeout(run, 0, 0));
	using _frames = { [Symbol.dispose]: () => void (globalThis.requestAnimationFrame = frames) };
	const engine = {
		onTerminalOutput: (listener: Output) => (listeners.output = listener, () => void delete listeners.output),
		onTerminalSize: () => () => undefined,
		onShownAsked: (listener: Asked) => (listeners.asked = listener, () => void delete listeners.asked),
		subscribeTerminal: async () => ({ outcome: "subscribed", data: "one\r\n", seq: 1, cols: 40, rows: 10 }),
		unsubscribeTerminal: (id: string) => void said.push(["unsubscribe", id]),
		answerShown: (ask: number, seen: boolean) => void said.push(["shown", ask, seen]),
	} as unknown as Parameters<typeof followLines>[0];
	const drawn = Promise.withResolvers<void>();
	const texts: string[] = [];
	const begun = Promise.withResolvers<void>();
	const stop = followLines(engine)("a", text => {
		texts.push(text);
		if (text.endsWith("two")) drawn.resolve();
	}, begun.resolve);
	await begun.promise;
	listeners.output!({ id: "other", seq: 2, data: "not this one" });
	listeners.output!({ id: "a", seq: 2, data: "two" });
	await drawn.promise;
	expect(texts.at(-1)).toBe("one\ntwo");
	listeners.asked!({ id: "a", ask: 7 });
	stop();
	expect(said).toEqual([["shown", 7, false], ["unsubscribe", "a"]]);
	expect(listeners).toEqual({});
});
