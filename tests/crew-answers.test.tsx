import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CrewQuestionView } from "../src/mainview/components/card-addons/CrewQuestion";
import { CardCrewReport, NO_REPORT } from "../src/mainview/components/card-addons/CrewReport";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import { CrewQuestionCard } from "../src/phone/screens/CardQuestions";
import { type CrewQuestion, HELD_FOR_ORCHESTRATOR, PASSED_TO_YOU, reportText } from "../src/shared/crew";
import { PASS_WORDS, answererBoxes, readAnswer, withAnswerer } from "../src/shared/crew-answers";
import { type DispatchedWorker, dispatchesForPhone, readDispatchedWorkers, workerAnswer } from "../src/shared/dispatch";
import type { Repository } from "../src/shared/model";
import type { TerminalSession } from "../src/shared/terminal";
import { readPreferences } from "../src/shared/preferences";
import { manualClock } from "./support/clock";
import { until } from "./support/runtime";

/** Who answers workers' questions, and what comes back from a worker (issue 1242). */

describe("the setting", () => {
	test("is both until it says otherwise, and always has one box ticked", () => {
		expect(readPreferences({}).crewAnswerers).toBe("both");
		expect(readPreferences({ crewAnswerers: "nobody" }).crewAnswerers).toBe("both");
		expect(readPreferences({ crewAnswerers: "person" }).crewAnswerers).toBe("person");
		expect(withAnswerer("both", "person", false)).toBe("orchestrator");
		expect(withAnswerer("both", "orchestrator", false)).toBe("person");
		expect(withAnswerer("person", "orchestrator", true)).toBe("both");
		expect(withAnswerer("person", "person", false)).toBe("person");
		expect(withAnswerer("orchestrator", "orchestrator", false)).toBe("orchestrator");
		expect(answererBoxes("orchestrator")).toEqual({ orchestrator: true, person: false });
	});

	test("only the pass words alone pass a question on", () => {
		for (const words of [PASS_WORDS, " ask the person. ", "Ask the person!\n"]) expect(readAnswer(words)).toBe("pass");
		expect(readAnswer("ASK THE PERSON, they know.")).toBe("unclear");
		expect(readAnswer("Do not ask the person. Use 8080.")).toBe("answer");
	});
});

describe("what a worker said", () => {
	test("its report is trimmed, and an empty one is none", () => {
		expect(reportText(Buffer.from(" \n"), 2)).toBeNull();
		expect(reportText(Buffer.from("Done.\n"), 6)).toBe("Done.");
	});

	const worker: DispatchedWorker = { key: "12", tracker: "github", worktree: "/w/GH-12", agent: "Codex", workflow: null, delegated: "GH-12", report: "Port is 8080.", lastAnswer: workerAnswer({ id: "a", by: "orchestrator", question: "Which port?".repeat(40), text: "8080" }) };

	test("is kept with the worker, cut to fit, and never sent to a phone", () => {
		expect(worker.lastAnswer!.question.length).toBe(301);
		expect(readDispatchedWorkers(JSON.parse(JSON.stringify([worker])))).toEqual([worker]);
		const state = { repository: "/r", workers: [worker], queue: [], failures: [], limit: 3, elsewhere: null };
		const sent = dispatchesForPhone(state as never).workers[0]!;
		expect(sent).not.toHaveProperty("report");
		expect(sent).not.toHaveProperty("lastAnswer");
	});

	const { report: _report, lastAnswer: _answer, delegated, ...plain } = worker;
	const card = (change: Partial<DispatchedWorker>) => renderToStaticMarkup(<CardCrewReport worker={{ ...plain, delegated: delegated!, ...change }} />);

	test("shows on its card: the report and who answered", () => {
		const markup = card({ report: "Port is 8080.", lastAnswer: worker.lastAnswer! });
		expect(markup).toContain("Port is 8080.");
		expect(markup).toContain("Answered by the orchestrator: 8080");
		expect(card({ lastAnswer: { ...worker.lastAnswer!, by: "person" } })).toContain("Answered by you: 8080");
	});

	test("says there is no report only once a worker the orchestrator handed out has ended", () => {
		expect(card({})).toContain(NO_REPORT);
		expect(card({ place: true })).toBe("");
		expect(renderToStaticMarkup(<CardCrewReport worker={plain} />)).toBe("");
		expect(renderToStaticMarkup(<CardCrewReport worker={{ ...plain, delegated: delegated! }} failed />)).toBe("");
	});
});

describe("a question the person may not answer now", () => {
	const question: CrewQuestion = { session: "s1", id: "a".repeat(32), repository: "/r", worktree: "w", path: "/w", name: "Codex", text: "Which port?\n1. 8080\n2. 3000", askedAt: 1, waiting: false };
	const view = (more: Partial<CrewQuestion>) => renderToStaticMarkup(<CrewQuestionView question={{ ...question, ...more }} asker={null} draft="" sending={false} failure={null} onDraft={() => {}} onPress={() => {}} onEnter={() => {}} />);

	test("has no answer controls on the card, and a passed one says why it is back", () => {
		expect(view({ held: true })).toContain(HELD_FOR_ORCHESTRATOR);
		expect(view({ held: true })).not.toContain("<textarea");
		expect(view({ passed: true })).toContain(PASSED_TO_YOU);
		expect(view({ passed: true })).toContain("<textarea");
	});

	test("has none on a phone either", () => {
		const phone = (more: Partial<CrewQuestion>) => renderToStaticMarkup(<CrewQuestionCard question={{ ...question, ...more }} asker={null} draft="" sending={false} connected onDraft={() => {}} onPress={() => {}} />);
		expect(phone({ held: true })).toContain(HELD_FOR_ORCHESTRATOR);
		expect(phone({ held: true })).not.toContain("<textarea");
		expect(phone({ passed: true })).toContain(PASSED_TO_YOU);
	});
});

describe("in the pretend app", () => {
	const REPOSITORY = (sampleRepositories[0] as Repository).path;

	/** An orchestrator whose approved plan has one task, whose worker runs and asks. */
	async function asking() {
		const engine = createMockEngine(sampleRepositories);
		const store = createAppStore(engine, manualClock().schedule);
		const stop = store.start();
		await store.savePreferences({ showOrchestration: true });
		await store.runOrchestrator(REPOSITORY, { kind: "new", agent: "Claude Code" }, null);
		const sessionWhere = async (wanted: (one: TerminalSession) => boolean) => {
			let found: TerminalSession | undefined;
			await until(async () => (found = (await engine.listTerminals()).find(wanted)) !== undefined);
			return found!;
		};
		const orchestrator = await sessionWhere(one => one.orchestrator === true);
		const run = async (command: Parameters<typeof engine.crewCommand>[1]) => (await engine.crewCommand(orchestrator.id, command))!;
		const proposal = await run({ command: "propose", text: JSON.stringify({ goal: "Fix it.", tasks: [{ title: "Fix a typo", brief: "Fix the typo.", branch: "fix-typo" }] }) });
		expect(await engine.crewReply(proposal)).toBeNull();
		const proposed = (await engine.readCrewPlan(REPOSITORY))!.proposed!;
		await engine.decideCrewPlan({ repository: REPOSITORY, planId: proposed.id, decision: "approve", revision: proposed.revision, rows: proposed.rows });
		await engine.crewReply(await run({ command: "delegate", worker: "worker:fix-typo", text: "Fix the typo." }));
		const task = () => engine.readDispatches(REPOSITORY).then(state => state!.workers[0]);
		await until(async () => (await task())?.worktree !== undefined);
		const { worktree } = (await task())!;
		const session = await sessionWhere(one => one.path === worktree && one.kind === "agent");
		const question = (await engine.askCrew(session.id, "Which port?"))!;
		const open = async () => (await engine.readCrewQuestions())[0];
		const person = () => engine.answerCrewQuestion({ session: session.id, id: question.id, text: "3000" });
		return { engine, store, stop, orchestrator, session, question, run, task, open, person };
	}

	test("a change of the setting applies to a question that already waits", async () => {
		const one = await asking();
		expect(await one.open()).not.toHaveProperty("held");
		await one.store.savePreferences({ crewAnswerers: "orchestrator" });
		expect(await one.open()).toMatchObject({ held: true });
		expect(await one.person()).toEqual({ outcome: "refused", message: HELD_FOR_ORCHESTRATOR });
		await one.store.savePreferences({ crewAnswerers: "both" });
		expect(await one.open()).not.toHaveProperty("held");
		expect(await one.person()).toEqual({ outcome: "sent" });
		expect((await one.task())!.lastAnswer).toMatchObject({ by: "person", text: "3000" });
		one.stop();
	});

	test("with the orchestrator alone and none running, the person answers", async () => {
		const one = await asking();
		await one.store.savePreferences({ crewAnswerers: "orchestrator" });
		await until(() => one.store.getState().crewQuestions[0]?.held === true);
		await one.engine.closeTerminal(one.orchestrator.id);
		// The window is told, without asking.
		expect(await until(() => one.store.getState().crewQuestions[0]?.held === undefined)).toBe(true);
		expect(await one.person()).toEqual({ outcome: "sent" });
		one.stop();
	});

	test("the orchestrator answers it, the card says so, and the person's answer then is refused", async () => {
		const one = await asking();
		const wait = await one.run({ command: "wait" });
		expect(await one.engine.crewReply(wait)).toMatchObject({ event: { type: "question", worker: "worker:fix-typo", questionId: one.question.id } });
		expect(await one.engine.crewReply(await one.run({ command: "send", worker: "worker:fix-typo", questionId: one.question.id, text: "8080" }))).toMatchObject({ outcome: "answered" });
		expect((await one.task())!.lastAnswer).toMatchObject({ by: "orchestrator", text: "8080" });
		expect(await one.person()).toEqual({ outcome: "refused", message: "The orchestrator answered this question first." });
		one.stop();
	});

	test("a worker's report shows on its card", async () => {
		const one = await asking();
		expect(await one.engine.reportCrew(one.session.id, "Fixed the typo.")).toBe(true);
		expect((await one.task())!.report).toBe("Fixed the typo.");
		one.stop();
	});
});
