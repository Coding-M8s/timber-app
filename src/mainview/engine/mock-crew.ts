import { type CrewQuestion, whyNotAnswer } from "../../shared/crew";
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
}

/** The pretend crew folders (see ../../shared/crew.ts): the questions that wait, and their answers. */
export function createMockCrew(
	sessions: () => Promise<readonly TerminalSession[]>,
	tell: (questions: CrewQuestion[]) => void,
): Pick<Engine, "readCrewQuestions" | "answerCrewQuestion"> & CrewControls & { sessionChanged(change: TerminalChange): void } {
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
		// A session that ended or closed takes its questions with it, as its folder goes.
		sessionChanged({ id, session }) {
			if (session !== null && session.state.kind === "running") return;
			const left = questions.filter(question => question.session !== id);
			if (left.length === questions.length) return;
			questions = left;
			changed();
		},
	};
}
