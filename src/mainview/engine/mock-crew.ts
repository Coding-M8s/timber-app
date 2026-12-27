import { type CrewAnswerRequest, type CrewAnswerResult, type CrewAnswerer, type CrewCommandRequest, type CrewQuestion, HELD_FOR_ORCHESTRATOR, NOT_ORCHESTRATOR, answeredAlready, crewRefusalFile, whyNotAnswer } from "../../shared/crew";
import type { CrewPlanRunner } from "../../shared/crew-plan-runner";
import { workerAnswer } from "../../shared/dispatch";
import type { DispatchRunner } from "../../shared/dispatch-runner";
import { isRunningOrchestrator } from "../../shared/orchestrator";
import type { Engine } from "../../shared/engine";
import type { TerminalChange, TerminalSession } from "../../shared/terminal";

/** What a test or the browser's console does in place of an agent that runs `timber crew ask`. */
export interface CrewControls {
	/**
	 * Ask a question from a running session, as `timber crew ask` there does,
	 * and answer it as the window is told it; null without such a session.
	 * `waiting` false is a question whose agent does not wait any more.
	 */
	askCrew(session: string, text: string, waiting?: boolean | null): Promise<CrewQuestion | null>;
	/** The answers given, oldest first. */
	crewAnswers(): { session: string; id: string; text: string }[];
	/**
	 * Run one of the orchestrator's commands from a running session, as `timber
	 * crew propose`, `delegate`, `wait` or `status` there does. Answers its
	 * request's id, or null without such a session.
	 */
	crewCommand(session: string, command: MockCrewCommand): Promise<string | null>;
	/** The reply to a command, as its reply file holds it, or null while there is none. Once read, the request is gone, as Timber removes it. */
	crewReply(id: string): Promise<Record<string, unknown> | null>;
	/** Write a report as the agent of a running session does; false without such a session. */
	reportCrew(session: string, text: string): Promise<boolean>;
}

type Runner = Pick<CrewPlanRunner, "command" | "present" | "judge">;
type Said = DispatchRunner["said"];

/** A command without the id the app's side of it gets. */
export type MockCrewCommand = CrewCommandRequest extends infer Each ? Each extends CrewCommandRequest ? Omit<Each, "id"> : never : never;

/** The pretend crew folders (see ../../shared/crew.ts): the questions that wait, and their answers. */
export function createMockCrew(
	sessions: () => Promise<readonly TerminalSession[]>,
	tell: (questions: CrewQuestion[]) => void,
): Pick<Engine, "readCrewQuestions" | "answerCrewQuestion"> & CrewControls & {
	sessionChanged(change: TerminalChange): void;
	questions(): CrewQuestion[];
	has(session: string): boolean;
	/** Answer a question as the person or the orchestrator. */
	answer(request: CrewAnswerRequest, from: CrewAnswerer): Promise<CrewAnswerResult>;
	/** Tell the questions again, as a change of who may answer them needs. */
	retell(): void;
	/** What answers the commands, once it is made, whether Orchestration is on, and what keeps a worker's words. */
	answers(runner: Runner, enabled: () => boolean, said: Said): void;
} {
	let runner: Runner | null = null;
	let said: Said | null = null;
	const answeredBy = new Map<string, CrewAnswerer>();
	let shows = () => false;
	const commands = new Map<string, { session: string; repository: string; request: CrewCommandRequest; orchestrator: boolean }>();
	const ended = new Set<string>();
	const seen = new Set<string>();
	/** The repository of each session that sent a command. */
	const repositories = new Map<string, string>();
	let questions: CrewQuestion[] = [];
	const answers: { session: string; id: string; text: string }[] = [];
	let asked = 0;
	const judged = async (question: CrewQuestion) => ({ ...question, ...await runner?.judge(question) });
	const shown = async () => structuredClone(await Promise.all(questions.map(judged)));
	const changed = async () => tell(await shown());
	const running = async (id: string) => (await sessions()).find(session => session.id === id && session.state.kind === "running") ?? null;

	/** What a folder held as it went: the requests whose reply was not read (issue 1249). */
	function tellLast(session: string): void {
		const left = [...commands].filter(([, command]) => command.session === session);
		const repository = left[0]?.[1].repository ?? repositories.get(session);
		if (repository !== undefined) void runner?.present({ session, repository }, new Set(left.map(([id]) => id)));
	}

	async function answer({ session, id, text }: CrewAnswerRequest, from: CrewAnswerer): Promise<CrewAnswerResult> {
		const refused = (message: string): CrewAnswerResult => ({ outcome: "refused", message });
		const why = whyNotAnswer(text) ?? (await running(session) === null ? "The session has ended, so nobody waits for this answer." : null);
		if (why !== null) return refused(why);
		const asked = questions.find(question => question.session === session && question.id === id);
		if (asked && from === "person" && (await judged(asked)).held) return refused(HELD_FOR_ORCHESTRATOR);
		const open = questions.find(question => question.session === session && question.id === id);
		if (!open) return refused(answeredBy.has(id) ? answeredAlready(answeredBy.get(id)) : "The agent no longer asks this question.");
		answers.push({ session, id, text: text.trim() });
		answeredBy.set(id, from);
		questions = questions.filter(question => question !== open);
		await changed();
		await said?.(open.repository, open.path, { lastAnswer: workerAnswer({ id, by: from, question: open.text, text: text.trim() }) });
		return { outcome: "sent" };
	}

	return {
		readCrewQuestions: shown,
		answerCrewQuestion: request => answer(request, "person"),
		answer,
		retell() {
			if (questions.length > 0) void changed();
		},
		async reportCrew(id, text) {
			const session = await running(id);
			if (session === null || said === null) return false;
			await said(session.repository, session.path, { report: text });
			return true;
		},
		async askCrew(id, text, waiting = true) {
			const session = await running(id);
			if (session === null) return null;
			asked += 1;
			const question: CrewQuestion = {
				session: id, id: asked.toString(16).padStart(32, "0"), repository: session.repository, worktree: session.worktree, path: session.path, name: session.name,
				text, askedAt: asked, waiting,
			};
			questions = [...questions, question];
			await changed();
			return judged(structuredClone(question));
		},
		crewAnswers: () => structuredClone(answers),
		questions: () => structuredClone(questions),
		has: session => seen.has(session) && !ended.has(session),
		answers(made, enabled, keep) {
			runner = made;
			shows = enabled;
			said = keep;
		},
		async crewCommand(id, command) {
			const session = await running(id);
			if (session === null || !shows()) return null;
			asked += 1;
			const request = { ...command, id: asked.toString(16).padStart(32, "0") } as CrewCommandRequest;
			seen.add(id);
			repositories.set(id, session.repository);
			commands.set(request.id, { session: id, repository: session.repository, request, orchestrator: isRunningOrchestrator(session) && session.path === session.repository });
			return request.id;
		},
		async crewReply(id) {
			const known = commands.get(id);
			if (known === undefined || runner === null) return null;
			const { session, repository, request, orchestrator } = known;
			const text = orchestrator ? await runner.command({ session, repository }, request) : crewRefusalFile(id, NOT_ORCHESTRATOR);
			if (text === null) return null;
			commands.delete(id);
			runner.present({ session, repository }, new Set([...commands].filter(([, other]) => other.session === session).map(([each]) => each)));
			return JSON.parse(text) as Record<string, unknown>;
		},
		// A session that ended or closed takes its questions with it, as its folder goes.
		sessionChanged({ id, session }) {
			const gone = session === null || session.state.kind !== "running";
			if (gone && !ended.has(id)) tellLast(id);
			const had = questions.length;
			if (gone) {
				ended.add(id);
				questions = questions.filter(question => question.session !== id);
			}
			// An orchestrator that ended, closed, or left a shell changes who may answer the rest.
			if (had > 0 && (gone || session.orchestrator)) void changed();
		},
	};
}
