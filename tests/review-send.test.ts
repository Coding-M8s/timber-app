/**
 * Sending a review's decided findings to an agent for a phone (issue 1521):
 * what is sent, to what, and every reason nothing is. Both engines run
 * src/shared/review-send.ts; here its parts are pretend, so what was pasted
 * or started is seen.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REVIEW_WAITS_WARNING, noNewReviewAgent, reviewAlreadyWaiting, reviewTooLong } from "../src/mainview/review-format";
import { buildDecisionsMessage, splitDecisions } from "../src/mainview/review-artifact-format";
import { LOOK_AT_THE_AGENT, reviewPlaces, reviewSteps, sendRequest, endOfSend } from "../src/phone/review-send-view";
import { NEW_AGENT } from "../src/phone/agent-places";
import { writeUnknown } from "../src/phone/socket-engine";
import { type MockEngine, createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { MOCK_REVIEW_WORKTREE } from "../src/mainview/engine/mock-review-artifacts";
import { BEING_REMOVED_ALREADY, type RemovalRow } from "../src/shared/removals";
import type { StartPreview } from "../src/shared/sleeping-sessions";
import { type ReviewRecord, type ReviewRequest, readReviewRecord } from "../src/shared/review-artifact";
import {
	DECISIONS_CHANGED, NEW_AGENT_CHANGED, NOT_A_RUNNING_AGENT, type ReviewSendDependencies, type ReviewSendOffer, type SendReviewDecisionsResult, createReviewSend,
} from "../src/shared/review-send";
import { PASTE_TEXT_LIMIT, type PasteResult, type TerminalSession } from "../src/shared/terminal";

const PLACE: ReviewRequest = { repository: "/work/sample", worktree: "/work/sample-feat" };

const record = (): ReviewRecord => {
	const answer = readReviewRecord(readFileSync(join(import.meta.dir, "fixtures", "timber-app-review", "app-review-read.json"), "utf8"), "", 0, "/home/me/code/machine a", "read");
	if (!answer.ok) throw new Error(answer.message);
	return { ...answer.record, me: { login: "bob", name: null } };
};

const session = (id: string, rest: Partial<TerminalSession> = {}): TerminalSession => ({
	id, name: id, kind: "agent", repository: PLACE.repository, path: PLACE.worktree, worktree: "w1", state: { kind: "running" }, ...rest,
}) as TerminalSession;

const CLAUDE = { name: "Claude Code", command: "claude --verbose" };

/** A send over pretend parts, with what was pasted and started. */
function world() {
	const state = {
		record: record(),
		sessions: [session("one")] as TerminalSession[],
		saved: [CLAUDE] as { name: string; command: string }[],
		pasted: [] as [string, string][],
		started: [] as { agent?: string; review?: string }[],
		reviewReads: 0,
		listed: true,
		pasteAnswer: { outcome: "pasted" } as PasteResult,
		/** Runs while the review is being read, as anything may. */
		meanwhile: () => {},
		/** Whether the worktree waits to be removed or is being removed. */
		removing: false,
		/** Runs while a new agent starts, before its program does. */
		starting: () => {},
	};
	const deps: ReviewSendDependencies = {
		find: async () => state.listed ? { ok: true } : { ok: false, message: "Not listed." },
		review: async () => {
			state.reviewReads++;
			state.meanwhile();
			return { ok: true, record: state.record };
		},
		agents: async () => ({ saved: state.saved, locations: state.saved.map(agent => ({ ...agent, lookup: { state: "found" as const, path: "/bin/claude" } })), pick: null }),
		sessions: () => state.sessions,
		paste: (id, text) => {
			state.pasted.push([id, text]);
			return state.pasteAnswer;
		},
		removing: () => state.removing,
		open: async (request, gate) => {
			state.starting();
			// Asked right before the program starts, as the terminals do.
			const refusal = gate({} as StartPreview);
			if (refusal !== null) return { outcome: "failed", message: refusal };
			state.started.push(request);
			const opened = session("new", { prompt: { state: "pending", what: "review" } });
			state.sessions = [...state.sessions, opened];
			return { outcome: "opened", session: opened };
		},
		inTurn: (() => {
			let last: Promise<unknown> = Promise.resolve();
			return <Result>(_: string, task: () => Promise<Result>) => {
				const run = last.then(task);
				last = run.catch(() => {});
				return run;
			};
		})(),
	};
	const send = createReviewSend(deps);
	const offer = async () => {
		const read = await send.read(PLACE);
		if (!read.ok) throw new Error(read.message);
		return read;
	};
	return { state, send, offer };
}

const expected = (from: ReviewRecord) => buildDecisionsMessage({ record: from, review: from.review!, ...splitDecisions(from.decisions, "bob"), pending: {} })!;

describe("a phone's send of a review's decisions", () => {
	test("offers the window's own message and the default agent with its command", async () => {
		const { state, offer } = world();
		const read = await offer();
		expect(read.message).toBe(expected(state.record));
		expect(read.newAgent).toEqual({ name: "Claude Code", command: "claude --verbose", why: null });
		expect(read.digest).toMatch(/^[0-9a-f]{16}$/);
		expect(state.pasted).toEqual([]);
	});

	test("pastes that message into the running agent named, with no Enter of its own", async () => {
		const { state, send, offer } = world();
		const result = await send.send(sendRequest(PLACE, await offer(), "one"));
		expect(result).toMatchObject({ outcome: "sent", session: { id: "one" } });
		expect(state.pasted).toEqual([["one", expected(state.record)]]);
		expect(state.started).toEqual([]);
	});

	test("starts the default agent with it, and no second while that one still waits to paste", async () => {
		const { state, send, offer } = world();
		const request = sendRequest(PLACE, await offer(), NEW_AGENT);
		const [first, second] = await Promise.all([send.send(request), send.send(request)]);
		expect(first).toMatchObject({ outcome: "sent", session: { id: "new" } });
		expect(second).toEqual({ outcome: "refused", message: reviewAlreadyWaiting("new") });
		expect(state.started).toEqual([expect.objectContaining({ agent: "Claude Code", review: expected(state.record), repository: PLACE.repository, worktree: PLACE.worktree })]);
		expect(state.pasted).toEqual([]);
	});

	test.each([
		["waits on the person", { status: { state: "blocked" } }, REVIEW_WAITS_WARNING],
		["left only its shell", { kind: "terminal" }, NOT_A_RUNNING_AGENT],
		["has ended", { state: { kind: "exited" } }, NOT_A_RUNNING_AGENT],
		["is of another worktree", { path: "/work/other" }, NOT_A_RUNNING_AGENT],
		["is of another repository", { repository: "/work/other" }, NOT_A_RUNNING_AGENT],
	])("types nothing into an agent that %s, also when that came about while the review was read", async (_, change, message) => {
		const { state, send, offer } = world();
		const request = sendRequest(PLACE, await offer(), "one");
		state.meanwhile = () => {
			state.sessions = [session("one", change as Partial<TerminalSession>)];
		};
		expect(await send.send(request)).toEqual({ outcome: "refused", message });
		expect(state.pasted).toEqual([]);
	});

	test("says why the paste did not go, such as a question of a child of the agent", async () => {
		const { state, send, offer } = world();
		state.pasteAnswer = { outcome: "not-ready", message: "It asks something." };
		expect(await send.send(sendRequest(PLACE, await offer(), "one"))).toEqual({ outcome: "refused", message: "It asks something." });
	});

	test("sends nothing when the decisions or the new agent are another than the ones shown", async () => {
		const { state, send, offer } = world();
		const shown = await offer();
		state.saved = [{ name: "Claude Code", command: "claude --dangerously" }];
		expect(await send.send(sendRequest(PLACE, shown, NEW_AGENT))).toEqual({ outcome: "changed", message: NEW_AGENT_CHANGED });
		state.record = { ...state.record, round: 9 };
		expect(await send.send(sendRequest(PLACE, shown, "one"))).toEqual({ outcome: "changed", message: DECISIONS_CHANGED });
		expect([state.pasted, state.started]).toEqual([[], []]);
	});

	test("sends nothing for a phone that was removed while the review was read", async () => {
		const { state, send, offer } = world();
		let gone: string | null = null;
		const shown = await offer();
		state.meanwhile = () => {
			gone = "This phone was removed.";
		};
		for (const place of ["one", NEW_AGENT]) expect(await send.send(sendRequest(PLACE, shown, place), () => gone)).toEqual({ outcome: "refused", message: "This phone was removed. Nothing was sent." });
		expect([state.pasted, state.started]).toEqual([[], []]);
	});

	const BEING_REMOVED = { outcome: "refused" as const, message: `${BEING_REMOVED_ALREADY} Nothing was sent.` };

	test("sends nothing to a worktree that is being removed, and reads no review for it", async () => {
		const { state, send, offer } = world();
		const shown = await offer();
		state.removing = true;
		const reads = state.reviewReads;
		for (const place of ["one", NEW_AGENT]) expect(await send.send(sendRequest(PLACE, shown, place))).toEqual(BEING_REMOVED);
		expect([state.pasted, state.started, state.reviewReads]).toEqual([[], [], reads]);
	});

	test("sends nothing when a removal starts while the review is read", async () => {
		const { state, send, offer } = world();
		const shown = await offer();
		for (const place of ["one", NEW_AGENT]) {
			state.removing = false;
			state.meanwhile = () => {
				state.removing = true;
			};
			expect(await send.send(sendRequest(PLACE, shown, place))).toEqual(BEING_REMOVED);
		}
		expect([state.pasted, state.started]).toEqual([[], []]);
	});

	test.each([
		["a removal starts", BEING_REMOVED_ALREADY],
		["the phone is removed", "This phone was removed."],
	])("starts no agent when %s while it starts", async (what, reason) => {
		const { state, send, offer } = world();
		let gone: string | null = null;
		const shown = await offer();
		state.starting = () => {
			if (what === "a removal starts") state.removing = true;
			else gone = reason;
		};
		expect(await send.send(sendRequest(PLACE, shown, NEW_AGENT), () => gone)).toEqual({ outcome: "refused", message: `${reason} Nothing was sent.` });
		expect(state.started).toEqual([]);
	});

	test("reads and runs nothing for a worktree that is not listed", async () => {
		const { state, send } = world();
		state.listed = false;
		expect(await send.read(PLACE)).toEqual({ ok: false, message: "Not listed." });
		expect(await send.send({ ...PLACE, session: "one", digest: "0".repeat(16) })).toEqual({ outcome: "refused", message: "Not listed." });
		expect(state.reviewReads).toBe(0);
	});

	test("has nothing to send with nothing decided, and refuses a message longer than one paste takes", async () => {
		const { state, send, offer } = world();
		const full = state.record;
		state.record = { ...full, decisions: [] };
		const none = await offer();
		expect(none.message).toBeNull();
		expect((await send.send(sendRequest(PLACE, none, "one"))).outcome).toBe("refused");
		state.record = { ...full, review: { ...full.review!, findings: full.review!.findings.map(finding => ({ ...finding, problem: "x".repeat(PASTE_TEXT_LIMIT) })) } };
		const long = await offer();
		expect(await send.send(sendRequest(PLACE, long, "one"))).toEqual({ outcome: "refused", message: reviewTooLong(long.message!.length) });
		expect(state.pasted).toEqual([]);
	});

	test("says why no new agent can start", async () => {
		const { state, send, offer } = world();
		state.saved = [];
		const read = await offer();
		expect(read.newAgent).toEqual({ name: null, command: null, why: "none-saved" });
		expect(await send.send(sendRequest(PLACE, read, NEW_AGENT))).toEqual({ outcome: "refused", message: noNewReviewAgent("none-saved") });
	});
});

describe("a send over the mock engine", () => {
	const repository = sampleRepositories[0]!;
	const path = repository.worktrees[1]!.path;
	const request = { repository: repository.path, worktree: path, session: null, digest: "0".repeat(16) };
	const row = { repository: repository.path, path, status: "waiting" as const };
	const removal = { outcome: "refused" as const, message: `${BEING_REMOVED_ALREADY} Nothing was sent.` };

	test.each([
		["the window's rows", (engine: MockEngine, rows: RemovalRow[]) => engine.reportRemovals(rows)],
		["a phone's rows", (engine: MockEngine, rows: RemovalRow[]) => engine.setPhoneRemovals(rows)],
	])("is refused for a worktree in %s, until it leaves them", async (_, say) => {
		const engine = createMockEngine();
		say(engine, [row]);
		expect(await engine.sendReviewDecisions(request)).toEqual(removal);
		say(engine, []);
		expect(await engine.sendReviewDecisions(request)).not.toEqual(removal);
	});

	test("starts no agent for a removal that begins while the agent starts", async () => {
		const review = sampleRepositories.find(each => each.worktrees.some(worktree => worktree.path === MOCK_REVIEW_WORKTREE))!;
		const place = { repository: review.path, worktree: MOCK_REVIEW_WORKTREE };
		const engine = createMockEngine(sampleRepositories, undefined, { terminalMilliseconds: 50 });
		// A decision of one's own, so the sample has something to send.
		await engine.decideReview({ ...place, decision: { kind: "finding", slug: "backoff-unbounded", pick: "fix", note: null } });
		const offer = await engine.readReviewSend(place);
		if (!offer.ok || offer.message === null) throw new Error("The sample review has nothing to send.");
		const sending = engine.sendReviewDecisions(sendRequest(place, offer, NEW_AGENT));
		// Everything before the start waits on promises only, so by now the start is waiting.
		await new Promise(resolve => setImmediate(resolve));
		engine.reportRemovals([{ ...row, repository: place.repository, path: place.worktree }]);
		expect(await sending).toEqual(removal);
		expect((await engine.listTerminals()).filter(each => each.path === place.worktree)).toEqual([]);
	});

	test("is refused while a Done of the worktree runs, and not after", async () => {
		const engine = createMockEngine();
		// A timer, so the Done cannot end before the send, which waits on nothing but promises, has looked.
		engine.setDoneDelay(1);
		const done = engine.applyDone({ repository: repository.path, path, preview: "none" });
		expect(await engine.sendReviewDecisions(request)).toEqual(removal);
		await done;
		expect(await engine.sendReviewDecisions(request)).not.toEqual(removal);
	});
});

describe("the phone's Send decisions sheet", () => {
	const offer = (rest: Partial<Extract<ReviewSendOffer, { ok: true }>> = {}): Extract<ReviewSendOffer, { ok: true }> => ({
		ok: true, message: "The message", digest: "d", newAgent: { name: "Claude Code", command: "claude", why: null }, ...rest,
	});
	const at = (sessions: TerminalSession[], tapped: string | null = null, shown = offer()) => reviewPlaces(shown, sessions, "w1", sessions.length === 0 ? NEW_AGENT : sessions.length === 1 ? "one" : null, tapped);

	test("picks as the desktop does: a new agent with none running, the only one, or none of several", () => {
		expect(at([]).places).toMatchObject({ chosen: NEW_AGENT, blocker: null });
		expect(at([session("one")]).places).toMatchObject({ chosen: "one", blocker: null });
		expect(at([session("one"), session("two")]).places).toMatchObject({ chosen: null, blocker: "Choose where the review goes." });
		expect(at([session("one"), session("two")], "two").places.chosen).toBe("two");
	});

	test("keeps Send off for an agent that waits on the person", () => {
		expect(at([session("one", { status: { state: "blocked" } as TerminalSession["status"] })], "one").places.blocker).toBe(REVIEW_WAITS_WARNING);
	});

	test("with no default agent says why, and offers no new one", () => {
		const none = offer({ newAgent: { name: null, command: null, why: "none-saved" } });
		const alone = at([], null, none);
		expect(alone.places).toMatchObject({ choices: [], chosen: null });
		expect(alone.places.blocker).toContain("none is saved in Settings, Agents");
		const missing = offer({ newAgent: { name: null, command: null, why: { name: "Codex", state: "not-found" } } });
		const beside = at([session("one")], null, missing);
		expect(beside.places.choices.map(choice => choice.id)).toEqual(["one"]);
		expect(beside.notes.join()).toContain("Codex, this repository's default agent, was not found");
	});

	test("turns New off while an agent still waits to paste a review", () => {
		const places = at([session("one", { prompt: { state: "pending", what: "review" } })], NEW_AGENT).places;
		expect(places.choices.find(choice => choice.id === NEW_AGENT)!.blocked).toBe(reviewAlreadyWaiting("one"));
		expect(places.chosen).toBeNull();
	});

	test("shows the new agent's command before the message, and only the message for a paste", () => {
		const { newAgent } = offer();
		expect(reviewSteps("The message", newAgent, NEW_AGENT).map(step => step.command)).toEqual(["claude", "The message"]);
		expect(reviewSteps("The message", newAgent, "one").map(step => step.command)).toEqual(["The message"]);
	});

	test("sends once, and says it may have been sent when no answer came", async () => {
		let asked = 0;
		const engine = {
			sendReviewDecisions: async () => {
				asked++;
				throw new Error(writeUnknown("the connection closed"));
			},
		};
		const ended = await endOfSend(engine, sendRequest(PLACE, offer(), "one"), () => expect.unreachable());
		expect(ended).toMatchObject({ outcome: { tone: "failed", unsure: true, text: expect.stringMatching(new RegExp(`${LOOK_AT_THE_AGENT}$`)) } });
		expect(asked).toBe(1);
	});

	test("answers the session it went to, and reads again for a message that changed", async () => {
		let read = 0;
		const end = (result: SendReviewDecisionsResult) => endOfSend({ sendReviewDecisions: async () => result }, sendRequest(PLACE, offer(), "one"), () => void read++);
		expect(await end({ outcome: "sent", session: session("one") })).toEqual({ session: session("one") });
		expect(await end({ outcome: "refused", message: "No." })).toMatchObject({ outcome: { text: "No." } });
		expect(read).toBe(0);
		const ended = await end({ outcome: "changed", message: DECISIONS_CHANGED });
		expect(ended).toMatchObject({ outcome: { text: DECISIONS_CHANGED } });
		expect((ended as { outcome: object }).outcome).not.toHaveProperty("unsure");
		expect(read).toBe(1);
	});
});
