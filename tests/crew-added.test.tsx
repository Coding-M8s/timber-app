import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { RunningWorkers } from "../src/mainview/components/PlanDialog";
import { CardPlanMembership } from "../src/mainview/components/card-addons/PlanMembership";
import { limitWords } from "../src/mainview/dispatch-queue-format";
import { MEMBERSHIP_TEXT, type Membership } from "../src/mainview/plan-membership-format";
import { ADD_EXPLANATION, type AddSources, NOT_ADDED, judgeAdd, keepingAdded, readCrewWorkersRequest, withAdded, withoutAdded } from "../src/shared/crew-added";
import { CREW_ROW_LIMIT, type CrewRow, readCrewPlanSaved, readRows } from "../src/shared/crew-plan";
import { type DispatchedWorker, readDispatchedWorkers } from "../src/shared/dispatch";
import type { TerminalSession } from "../src/shared/terminal";
import { REPOSITORY, issue, linked, pathOf, settle, setUp, unlinked } from "./support/dispatch-scene";

/** Who may be added to the orchestrator's plan while it runs, what is saved, and what the app says (issue 1341). */

const session = (path: string, change: object = {}) => ({ id: path, repository: REPOSITORY, path, kind: "agent", state: { kind: "running" }, status: null, ...change }) as unknown as TerminalSession;
const sources = (change: Partial<AddSources> = {}): AddSources => ({ repository: REPOSITORY, saved: { workers: [], queue: [] }, rows: [], sessions: [session(pathOf("12"))], asleep: false, arenas: undefined, ...change });
const why = (change: Partial<AddSources>, worktree = linked("12")) => {
	const judged = judgeAdd(sources(change), worktree);
	return judged.ok ? null : judged.why;
};
const record = (change: object = {}) => ({ tracker: "github", key: "12", agent: "Codex", workflow: null, worktree: pathOf("12"), ...change }) as DispatchedWorker;
const row = (id: number, key: string, change: Partial<CrewRow> = {}): CrewRow => ({ id, title: key, brief: "Do it.", issue: { kind: "use", tracker: "github", key }, agent: "Codex", ...change });

describe("who may be added", () => {
	test("a linked worktree with one agent, and a quick fix Dispatch made", () => {
		expect(judgeAdd(sources(), linked("12"))).toMatchObject({ ok: true, value: { worker: "GH-12", record: null } });
		const fix = { branch: "tidy", brief: "Tidy up.", agent: "Codex", workflow: null, worktree: "/w/tidy" } as DispatchedWorker;
		expect(judgeAdd(sources({ saved: { workers: [fix], queue: [] }, sessions: [session("/w/tidy")] }), unlinked("tidy"))).toMatchObject({ ok: true, value: { worker: "worker:tidy" } });
		expect(why({ saved: { workers: [{ ...fix, branch: "fix/tidy" } as DispatchedWorker], queue: [] }, sessions: [session("/w/tidy")] }, unlinked("tidy"))).toBe(NOT_ADDED.unnamed);
	});

	test("not the orchestrator's checkout, an arena's attempt, or one whose agents do not say one", () => {
		expect(why({ sessions: [session(pathOf("12"), { orchestrator: true })] })).toBe(NOT_ADDED.orchestrator);
		const attempt = record({ attempt: { arena: "gh-12", label: "codex-1" } });
		expect(why({ saved: { workers: [attempt], queue: [] } })).toBe(NOT_ADDED.arena);
		expect(why({ saved: { workers: [record({ attempt: { arena: "gh-12", label: "codex-1", kept: true } })], queue: [] } })).toBeNull();
		const arenas = { state: "listed", arenas: [{ name: "gh-12", outcome: "read", attempts: [{ path: pathOf("12"), git: "ok", branch: "arena/gh-12/codex-1" }] }] } as unknown as NonNullable<AddSources["arenas"]>;
		expect(why({ arenas })).toBe(NOT_ADDED.arena);
		expect(why({ arenas: { state: "failed", message: "Broke." } })).toBe(NOT_ADDED.arenas);
		expect(why({ sessions: [] })).toBe(NOT_ADDED.none);
		expect(why({ sessions: [], asleep: true })).toBe(NOT_ADDED.asleep);
		expect(why({ sessions: [session(pathOf("12")), session(pathOf("12"), { id: "two", kind: "terminal", typed: { program: "codex" } })] })).toBe(NOT_ADDED.several);
		expect(why({ sessions: [session(pathOf("12"), { kind: "terminal", typed: { program: "codex" } })] })).toBe(NOT_ADDED.typed);
		// A reviewer beside it is not its agent.
		expect(why({ sessions: [session(pathOf("12")), session(pathOf("12"), { id: "review", reviewer: true })] })).toBeNull();
	});

	test("not one in the plan already, queued, or with another worktree's name", () => {
		expect(why({ saved: { workers: [record({ delegated: "GH-12" })], queue: [] }, rows: [row(1, "12", { delegatedBy: "x" })] })).toBe(NOT_ADDED.inPlan);
		// Handed out under a plan that was cleared since.
		expect(why({ saved: { workers: [record({ delegated: "GH-12" })], queue: [] } })).toBeNull();
		expect(why({ saved: { workers: [record({ worktree: "/w/other" })], queue: [] } })).toBe("GH-12 is the worker in /w/other already.");
		expect(why({ saved: { workers: [], queue: [{ tracker: "github", key: "12", agent: "Codex", workflow: null, title: null, url: null, wait: null, unread: null }] } })).toBe("GH-12 is queued already.");
	});

	test("a full plan takes no more", () => {
		const rows = Array.from({ length: CREW_ROW_LIMIT }, (_, at) => row(at + 1, String(100 + at)));
		const saved = { workers: [], queue: [], limit: 3, crewPlan: { approved: { id: "p", goal: "", rows }, asks: [], replies: [], events: [], running: [], reported: [], pulls: [], asked: [], passed: [] } };
		const one = judgeAdd(sources(), linked("12"));
		expect(withAdded(saved, [{ ...(one as Extract<typeof one, { ok: true }>).value, agent: "Codex", pull: undefined, report: undefined }], () => "p")).toEqual({ ok: false, reason: NOT_ADDED.full });
	});
});

describe("what is saved", () => {
	test("the mark of an added worker is read back from the settings, and never from a window", () => {
		expect(readDispatchedWorkers([record({ delegated: "GH-12", added: "outside" })])).toMatchObject([{ added: "outside" }]);
		const rows = [row(1, "12", { delegatedBy: "added", added: { before: row(1, "12") } })];
		expect(readCrewPlanSaved({ approved: { id: "p", goal: "", rows } })!.approved!.rows).toEqual(rows);
		const sent = readRows(rows);
		expect(sent.ok && sent.value[0]!.added === undefined).toBe(true);
	});

	test("an added task stays under an id of its own", () => {
		expect(keepingAdded([row(1, "20"), row(2, "21")], [row(1, "12", { added: {} })]).rows.map(one => one.id)).toEqual([1, 2, 3]);
	});

	const adding = (change: object = {}) => {
		const judged = judgeAdd(sources(), linked("12"));
		return { ...(judged as Extract<typeof judged, { ok: true }>).value, agent: "Codex", pull: undefined, report: undefined, ...change };
	};
	const saved = (change: object = {}) => ({ workers: [], queue: [], limit: 3, ...change });
	const added = (next: ReturnType<typeof withAdded>) => (next as Extract<typeof next, { ok: true }>).value;

	test("Do not merge this one stays on an added worker's task, also in the next plan (issue 1554)", () => {
		const first = added(withAdded(saved(), [adding({ hold: true })], () => "p"));
		expect(first.crewPlan!.approved!.rows[0]!.noMerge).toBe(true);
		expect(keepingAdded([row(1, "20")], first.crewPlan!.approved!.rows).rows.at(-1)!.noMerge).toBe(true);
		expect(readCrewPlanSaved(first.crewPlan)!.approved!.rows[0]!.noMerge).toBe(true);
		// Removed, a task the plan held before keeps the choice the person made on it.
		const plan = { approved: { id: "p", goal: "", rows: [row(1, "12", { noMerge: true })] }, asks: [], replies: [], events: [], running: [], reported: [], pulls: [], asked: [], passed: [] };
		const again = added(withAdded(saved({ crewPlan: plan }), [adding()], () => "p"));
		expect(withoutAdded(again, "GH-12").crewPlan!.approved!.rows[0]!.noMerge).toBe(true);
	});

	test("Remove after a later plan puts no task of the replaced one back", () => {
		const plan = { approved: { id: "p", goal: "", rows: [row(1, "12")] }, asks: [], replies: [], events: [], running: [], reported: [], pulls: [], asked: [], passed: [] };
		const first = added(withAdded(saved({ crewPlan: plan }), [adding()], () => "p"));
		const { rows } = keepingAdded([row(1, "20")], first.crewPlan!.approved!.rows);
		const second = { ...first, crewPlan: { ...first.crewPlan!, approved: { id: "q", goal: "", rows } } };
		const left = withoutAdded(second, "GH-12").crewPlan!;
		expect(left.approved!.rows).toEqual([row(1, "20")]);
		expect(readCrewPlanSaved(left)!.approved!.rows).toHaveLength(1);
	});

	test("an end told of another worker by this name does not silence its own", () => {
		const plan = { asks: [], replies: [], events: [], running: [], reported: ["GH-12"], pulls: [], asked: [], passed: [] };
		expect(added(withAdded(saved({ crewPlan: plan }), [adding()], () => "p")).crewPlan!.reported).toEqual([]);
		// One handed out itself was told of, and is not told of twice.
		const own = saved({ crewPlan: plan, workers: [record({ delegated: "GH-12" })] });
		expect(added(withAdded(own, [adding()], () => "p")).crewPlan!.reported).toEqual(["GH-12"]);
		// What was seen of its pull request is kept with it, and of no one else's.
		const pulls = [{ worker: "GH-12" }];
		expect(added(withAdded({ ...own, crewPlan: { ...plan, pulls } }, [adding()], () => "p")).crewPlan!.pulls).toEqual(pulls);
		expect(added(withAdded(saved({ crewPlan: { ...plan, pulls } }), [adding()], () => "p")).crewPlan!.pulls).toEqual([]);
	});

	test("the record saved by then is kept, not the one judged before the press was done", () => {
		const newer = saved({ workers: [record({ report: "Done.", place: undefined })] });
		expect(added(withAdded(newer, [adding({ record: record() })], () => "p")).workers).toMatchObject([{ report: "Done.", added: "dispatch" }]);
	});

	test("a change is read, or nothing is done", () => {
		expect(readCrewWorkersRequest({ repository: "/r", change: { kind: "add", worktrees: ["/w", "/w"] } })).toEqual({ repository: "/r", change: { kind: "add", worktrees: ["/w"] } });
		expect([{ kind: "add", worktrees: [] }, { kind: "remove", worker: "no worker" }, { kind: "other" }].map(change => readCrewWorkersRequest({ repository: "/r", change }))).toEqual([null, null, null]);
	});

	test("a worker Dispatch did not make names no workflow in the board's header", () => {
		expect(limitWords({ workers: [record({ workflow: "implement" }), record({ added: "outside" })] }).workflow).toBe("implement");
	});
});

describe("places", () => {
	test("a worker Dispatch did not start holds none, and one it did keeps its own", async () => {
		const scene = setUp({ limit: 1 });
		const worker = record({ place: true });
		const taken = async (added: "outside" | "dispatch") => {
			await scene.parts.saved.change(REPOSITORY, saved => ({ ...saved, workers: [{ ...worker, added }] }));
			await scene.dispatch(issue("13"));
			await settle();
			const started = scene.saved().workers.some(each => "key" in each && each.key === "13");
			await scene.parts.saved.change(REPOSITORY, saved => ({ ...saved, workers: [], queue: [] }));
			return !started;
		};
		scene.sessions.push(session(pathOf("12")));
		expect(await taken("outside")).toBe(false);
		scene.sessions.splice(0, scene.sessions.length, session(pathOf("12")));
		expect(await taken("dispatch")).toBe(true);
	});
});

describe("what the app says", () => {
	const card = (membership: Membership) => renderToStaticMarkup(<CardPlanMembership membership={membership} name="GH-12" busy={false} failure={null} merges={false} onAdd={() => {}} onRemove={() => {}} />);

	test("on a card: the button, why there is none, or that it is in the plan", () => {
		expect(card({ kind: "addable" })).toContain(`aria-label="${MEMBERSHIP_TEXT.add}: GH-12"`);
		expect(card({ kind: "not", why: NOT_ADDED.several })).toContain(NOT_ADDED.several);
		expect(card({ kind: "not", why: NOT_ADDED.several })).toContain("disabled");
		expect(card({ kind: "added", worker: "GH-12" })).toContain(MEMBERSHIP_TEXT.remove);
	});

	test("in the Plan box: a tick for each, why one has none, and what adding means", () => {
		const html = renderToStaticMarkup(<RunningWorkers busy={false} failure={null} merges={false} onAdd={() => {}} workers={[
			{ path: "/a", label: "#12", name: "GH-12", membership: { kind: "addable" } },
			{ path: "/b", label: "#13", name: "GH-13", membership: { kind: "not", why: NOT_ADDED.none } },
		]} />);
		expect(html).toContain(NOT_ADDED.none);
		expect(html).toContain(ADD_EXPLANATION.replaceAll("'", "&#x27;"));
		expect(html.match(/type="checkbox"/g)).toHaveLength(2);
		expect(html.match(/type="checkbox" disabled=""/g)).toHaveLength(1);
	});
});

test("adding to a plan that merges says so, and Do not merge this one holds it from the start (issue 1554)", async () => {
	const html = renderToStaticMarkup(<RunningWorkers busy={false} failure={null} merges onAdd={() => {}} workers={[{ path: "/a", label: "#12", name: "GH-12", membership: { kind: "addable" } }]} />);
	expect(html).toContain("merge when ready");
	expect(html).toContain("Do not merge this one");
	expect(readCrewWorkersRequest({ repository: "/r", change: { kind: "add", worktrees: ["/a"], hold: true } })).toEqual({ repository: "/r", change: { kind: "add", worktrees: ["/a"], hold: true } });
	expect(readCrewWorkersRequest({ repository: "/r", change: { kind: "add", worktrees: ["/a"], hold: "yes" } })!.change).not.toHaveProperty("hold");
});
