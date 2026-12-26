import { type CrewCommandRequest, type CrewQuestion, NOT_ORCHESTRATOR, crewRefusalFile, whyNotAnswer } from "../../shared/crew";
import type { CrewPlanRunner } from "../../shared/crew-plan-runner";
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
}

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
	/** What answers the commands, once it is made, and whether Orchestration is on. */
	answers(runner: Pick<CrewPlanRunner, "command" | "present">, enabled: () => boolean): void;
} {
	let runner: Pick<CrewPlanRunner, "command" | "present"> | null = null;
	let shows = () => false;
	const commands = new Map<string, { session: string; repository: string; request: CrewCommandRequest; orchestrator: boolean }>();
	const ended = new Set<string>();
	const seen = new Set<string>();
	let questions: CrewQuestion[] = [];
	const answers: { session: string; id: string; text: string }[] = [];
	let asked = 0;
	const changed = () => tell(structuredClone(questions));
	const running = async (id: string) => (await sessions()).find(session => session.id === id && session.state.kind === "running") ?? null;

	return {
		readCrewQuestions: async () => structuredClone(questions),
		async answerCrewQuestion({ session, id, text }) {
			const why = whyNotAnswer(text) ?? (await running(session) === null ? "The session has ended, so nobody waits for this answer." : null);
			if (why !== null) return { outcome: "refused", message: why };
			const open = questions.find(question => question.session === session && question.id === id);
			if (!open) return { outcome: "refused", message: answers.some(answer => answer.id === id) ? "This question was answered already." : "The agent no longer asks this question." };
			answers.push({ session, id, text: text.trim() });
			questions = questions.filter(question => question !== open);
			changed();
			return { outcome: "sent" };
		},
		async askCrew(id, text, waiting = true) {
			const session = await running(id);
			if (session === null) return null;
			asked += 1;
			const question: CrewQuestion = {
				session: id, id: asked.toString(16).padStart(32, "0"), repository: session.repository, worktree: session.worktree, name: session.name,
				text, askedAt: asked, waiting,
			};
			questions = [...questions, question];
			changed();
			return structuredClone(question);
		},
		crewAnswers: () => structuredClone(answers),
		questions: () => structuredClone(questions),
		has: session => seen.has(session) && !ended.has(session),
		answers(made, enabled) {
			runner = made;
			shows = enabled;
		},
		async crewCommand(id, command) {
			const session = await running(id);
			if (session === null || !shows()) return null;
			asked += 1;
			const request = { ...command, id: asked.toString(16).padStart(32, "0") } as CrewCommandRequest;
			seen.add(id);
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
			if (session !== null && session.state.kind === "running") return;
			ended.add(id);
			const left = questions.filter(question => question.session !== id);
			if (left.length === questions.length) return;
			questions = left;
			changed();
		},
	};
}
