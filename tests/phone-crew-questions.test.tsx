import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ORCHESTRATION_OFF } from "../src/bun/phone-dispatch";
import { CREW_LOST, sendCrewAnswer } from "../src/phone/crew-answer";
import { type PhoneWorkerSources, ORCHESTRATOR_CARD_KEY, boardLayout, describeRowCount, phoneBoard, phoneOrchestrator } from "../src/phone/orchestration";
import { createPhoneOrchestration } from "../src/phone/orchestration-reads";
import { type FollowSession, type LineScreen, createScreenPool } from "../src/phone/screen-pool";
import { type CardAsking, CrewQuestionCard, WorkerScreen } from "../src/phone/screens/CardQuestions";
import { OrchestratorCard } from "../src/phone/screens/OrchestratorCard";
import { NOT_CONNECTED, writeUnknown } from "../src/phone/socket-engine";
import type { WorkerTile } from "../src/mainview/orchestration-format";
import { type CrewQuestion, NOT_WAITING } from "../src/shared/crew";
import type { Repository, Worktree } from "../src/shared/model";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { defaultPreferences } from "../src/shared/preferences";
import type { TerminalSession } from "../src/shared/terminal";
import { quietTable } from "./support/phone-page";

/** The questions of `timber crew ask` on a phone (issue 1236): what the desktop takes from a phone, and the board, without a page. */

const R = "/work/timber";
const ID = "a".repeat(32);
const question = (over: Partial<CrewQuestion> = {}): CrewQuestion => ({ session: "s1", id: ID, repository: R, worktree: "id:primary", path: R, name: "Claude Code", text: "Which port?", askedAt: 1, waiting: null, ...over });

const primary: Worktree = {
	id: "id:primary", path: R, canonicalPath: R, branch: "main", head: "abc", primary: true, detached: false, locked: false, prunable: false, pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
};
const worker: Worktree = { ...primary, id: "id:worker", path: `${R}-worker`, canonicalPath: `${R}-worker`, branch: "work", primary: false };
const repository: Repository = { path: R, name: "timber", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [primary, worker] };
const session = (id: string, worktree: string, over: Record<string, unknown> = {}) =>
	({ id, worktree, repository: R, kind: "agent", name: "Claude Code", state: { kind: "running" }, ...over }) as unknown as TerminalSession;
const sources = (questions: CrewQuestion[], sessions: TerminalSession[] = []): PhoneWorkerSources => ({ arenas: { state: "listed", arenas: [] }, pullRequests: undefined, sessions, questions });

describe("what the desktop takes from a phone", () => {
	test("an answer is the session, the question's id, and words, and never who answers", () => {
		const answer = { session: "s1", id: ID, text: "3000" };
		expect(PHONE_METHODS.answerCrewQuestion.params(answer)).toEqual({ ok: true, value: answer });
		for (const bad of [
			null, [], { session: "s1", id: ID }, { ...answer, from: "orchestrator" }, { ...answer, session: "" }, { ...answer, session: "s".repeat(201) },
			{ ...answer, id: "a" }, { ...answer, text: "  " }, { ...answer, text: "x".repeat(16 * 1024 + 1) }, { ...answer, text: 7 },
		]) expect(PHONE_METHODS.answerCrewQuestion.params(bad)).toMatchObject({ ok: false });
		expect(PHONE_METHODS.readCrewQuestions.params()).toEqual({ ok: true, value: undefined });
		expect([PHONE_METHODS.readCrewQuestions.writes, PHONE_METHODS.answerCrewQuestion.writes, PHONE_METHODS.answerCrewQuestion.wait]).toEqual([false, true, "write"]);
	});

	test("while Orchestration is off a phone reads no question and answers none", async () => {
		const answered: unknown[] = [];
		const table = (showOrchestration: boolean) => quietTable({
			preferences: { load: async () => ({ ...defaultPreferences(), showOrchestration }), save: async () => ({ outcome: "failed", message: "not used" }) },
			crew: { questions: () => [question()], answer: async request => (answered.push(request), { outcome: "sent" }) },
		});
		const answer = { session: "s1", id: ID, text: "3000" };
		expect(await table(false).readCrewQuestions(undefined)).toEqual([]);
		expect(await table(false).answerCrewQuestion(answer)).toEqual({ outcome: "refused", message: ORCHESTRATION_OFF });
		expect(answered).toEqual([]);
		expect(await table(true).readCrewQuestions(undefined)).toEqual([question()]);
		expect(await table(true).answerCrewQuestion(answer)).toEqual({ outcome: "sent" });
		expect(answered).toEqual([answer]);
	});
});

describe("the board", () => {
	test("puts a worktree that asks in Needs you, and counts it on the Workspace row", () => {
		const asked = sources([question({ worktree: worker.id })]);
		const board = phoneBoard(repository, asked);
		expect(board.groups.map(group => group.group)).toEqual(["needs-you"]);
		expect(board.orchestrator).toEqual([]);
		expect(describeRowCount(repository, asked)).toBe("1 needs you");
		expect(describeRowCount(repository, sources([]))).toBe("");
	});

	test("shows what waits on the orchestrator on a card of its own, counted in no group", () => {
		const asked = sources([question()], [session("s1", primary.id, { orchestrator: true })]);
		const board = phoneBoard(repository, asked);
		expect(board.orchestrator).toEqual([question()]);
		expect(board.groups).toEqual([]);
		expect(describeRowCount(repository, asked)).toBe("");
		expect(boardLayout(board.groups, "s1")).toBe(`${ORCHESTRATOR_CARD_KEY}\0s1`);
	});
});

const asking = (engine: CardAsking["engine"] = null): CardAsking => ({ engine, board: createPhoneOrchestration(R), agentFailed: () => undefined, crewFailed: () => undefined });
const tile = (over: Partial<WorkerTile>) => ({ key: "#61", title: null, brief: null, session: null, questions: [], note: "No session runs.", ...over }) as unknown as WorkerTile;

describe("a card", () => {
	test("shows each question with the choices its text lists, who asked, and that nobody waits", () => {
		const markup = renderToStaticMarkup(<CrewQuestionCard question={question({ text: "Which?\n1. Red\n2. Blue", waiting: false })} asker="Codex" draft="" sending={false} connected onDraft={() => undefined} onPress={() => undefined} />);
		expect(markup).toContain("Asked by Codex");
		expect(markup).toContain(NOT_WAITING);
		expect(markup.match(/class="answer"/g)).toHaveLength(2);
		const card = (sending: boolean, connected: boolean) => renderToStaticMarkup(<CrewQuestionCard question={question()} asker={null} draft="yes" sending={sending} connected={connected} onDraft={() => undefined} onPress={() => undefined} />);
		const away = card(false, false);
		expect(away).not.toContain("Asked by");
		expect(away).not.toContain(NOT_WAITING);
		expect(away).toMatch(/<button[^>]*disabled=""[^>]*>Send/);
		// The field takes words while the connection is away, and not while they are on their way.
		expect(away).not.toMatch(/<textarea[^>]*disabled/);
		expect(card(true, true)).toMatch(/<textarea[^>]*disabled=""/);
	});

	test("shows a question also with no agent session, and its note with none", () => {
		const draw = (worker: WorkerTile) => renderToStaticMarkup(<WorkerScreen worker={worker} lines={undefined} drawing={null} asking={asking()} />);
		expect(draw(tile({}))).toContain("No session runs.");
		const asked = draw(tile({ questions: [question({ name: "Terminal" })] }));
		expect(asked).toContain("Which port?");
		expect(asked).toContain("Asked by Terminal");
		expect(asked).not.toContain("No session runs.");
	});

	test("shows its last lines until something asks, hidden from a screen reader only until then", () => {
		const draw = (questions: CrewQuestion[]) => renderToStaticMarkup(<WorkerScreen worker={tile({ session: session("s1", worker.id), questions })} lines="at work" drawing={null} asking={asking()} />);
		expect(draw([])).toBe('<div class="worker-screen" data-screen-of="s1" aria-hidden="true"><pre>at work</pre></div>');
		expect(draw([question()])).toStartWith('<div class="worker-screen worker-asks" data-screen-of="s1"><div class="card-crew"');
	});

	test("shows what waits on the orchestrator on its card, in place of its screen", () => {
		const draw = (questions: CrewQuestion[]) => renderToStaticMarkup(<OrchestratorCard orchestrator={phoneOrchestrator(repository, sources(questions), null)} offer={null} questions={questions} lines={undefined} drawing={null} asking={asking()} wakes={false} onOpen={() => undefined} onPlan={() => undefined} />);
		expect(draw([])).toContain(`data-card="${ORCHESTRATOR_CARD_KEY}"`);
		expect(draw([])).not.toContain("Which port?");
		expect(draw([question()])).toContain("Which port?");
		expect(draw([question()])).toContain("Asks a question");
	});
});

test("an answer says why it did not arrive, or that nobody heard", async () => {
	const send = (answer: () => Promise<unknown>) => sendCrewAnswer({ answerCrewQuestion: answer as never }, { session: "s1", id: ID, text: "yes" });
	expect(await send(async () => ({ outcome: "sent" }))).toBeNull();
	expect(await send(async () => ({ outcome: "refused", message: "This question was answered already." }))).toBe("This question was answered already.");
	expect(await send(async () => Promise.reject(new Error(NOT_CONNECTED)))).toBe(`${NOT_CONNECTED} Nothing was sent.`);
	expect(await send(async () => Promise.reject(new Error(writeUnknown(NOT_CONNECTED))))).toBe(CREW_LOST);
	expect(await send(async () => Promise.reject(new Error("Timber is busy.")))).toBe("Timber is busy.");
});

test("what was written for a question is kept on the board until it is taken away", () => {
	const board = createPhoneOrchestration(R);
	expect(board.draft("q")).toBe("");
	board.keepDraft("q", "half a word");
	expect(board.draft("q")).toBe("half a word");
	board.keepDraft("q", "");
	expect(board.draft("q")).toBe("");
});

test("a session no longer followed has no screen to read a question from", () => {
	const screens: [string, LineScreen | null][] = [];
	const drawing = {} as LineScreen;
	const follow: FollowSession = (_id, _draw, _begun, offer) => {
		offer?.(drawing);
		return () => undefined;
	};
	let rested = () => {};
	const pool = createScreenPool({ limit: 4, follow, draw: () => undefined, screen: (id, screen) => screens.push([id, screen]), later: act => {
		rested = act;
		return () => undefined;
	} });
	pool.show(["a"]);
	rested();
	pool.stop();
	expect(screens).toEqual([["a", drawing], ["a", null]]);
});
