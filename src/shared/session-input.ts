/**
 * Session input (issue 1334): what a session knows about its input, and the
 * one way text goes into it. It notices turns, keeps the input marks, says
 * why a follow-up cannot go now, and delivers: the paste, then Enter a moment
 * later, never into a question that came meanwhile.
 *
 * The main process (../bun/terminals.ts) and the mock engine each give it a
 * `SessionInputHost` for one session. Nothing here needs a pseudo terminal,
 * so the sequences are tested with a pretend host. The rules it applies are
 * in ./follow-up.ts, ./terminal-answer.ts, ./agent-prompt.ts, and ./terminal.ts.
 */
import { type DeliveredText, PROMPT_STILL_STARTING, promptAskedMessage, promptEndedMessage } from "./agent-prompt";
import { type AgentId, agentById } from "./agent-registry";
import {
	type AgentTurn, type FollowUpSession, type FollowUpSettled, type FollowUpTyped, type InputBlock, type InputMarks, NO_MARKS, TYPING_WHILE_ASKING,
	inputBlock, isReadyState, marksAfterAppText, marksAfterState, marksAfterTyping, pressOverrides,
} from "./follow-up";
import type { StatusRecords, StatusState } from "./program-status";
import { shellQuote } from "./shell-quote";
import { PASTE_NOT_READY, type PasteResult, type PromptDelivery, type TerminalSession, bracketedPaste, pasteBytes, pasteProblem, promptBytes } from "./terminal";
import { ANSWER_GONE, type AnswerTerminalRequest, type AnswerTerminalResult, NOTHING_TYPED, type TypedState, onlyReports, whyNoAnswer } from "./terminal-answer";

/**
 * What bytes written to a session are: keys a person or a chop typed, a
 * terminal's own report, text the app pasted, the Enter after it, or the key
 * that answers a question. A real program gets them all alike; the mock
 * engine's pretend one acts each out.
 */
export type InputKind = "keys" | "report" | "paste" | "enter" | "answer";

/** What the rules read of a session, as it is now. */
export interface SessionInputState {
	session: TerminalSession;
	/** The agent of the registry it runs, or null. */
	program: AgentId | null;
	records: Pick<StatusRecords, "root" | "children">;
	/** Whether its program asked for bracketed paste. */
	pasteOn: boolean;
	/** The prompt or review it was started with is not sent yet. */
	promptWaits: boolean;
	/** A command chop it was started with is not typed yet. */
	chopWaits: boolean;
}

/** One session, as an engine holds it. */
export interface SessionInputHost {
	state(): SessionInputState;
	/** The program that takes its input now, or null once the session is gone or ended. Another one, such as the shell after an agent, is another object. */
	recipient(): object | null;
	write(bytes: string, kind: InputKind): void;
	/** Something was typed, or the app is about to type: the session is in use. */
	active(): void;
	/** The marks changed. `marks` already answers the new ones. */
	marksChanged(): void;
	/** Its agent started a turn, or ended one. */
	turn(turn: Exclude<AgentTurn, "restored">): void;
	/** Run `task` a moment after a paste, once the program read it whole. */
	afterPaste(task: () => void): void;
	now(): number;
}

type NotPasted = Exclude<PasteResult, { outcome: "pasted" }>;

export interface SessionInput {
	marks(): InputMarks;
	/** Whether its agent runs, so text typed there reaches an agent and never a shell. */
	runsItsAgent(): boolean;
	/** Its agent ended a turn and has no text from the app left to start on. */
	atPrompt(): boolean;
	/** Whether its program says that it waits for the person. A child's question is not counted: see `followState`. */
	asks(): boolean;
	/** See whether a turn started or ended. Looked at as each report is applied, so a whole turn told in one change is still seen. */
	noteTurn(): void;
	/** The session printed something. */
	printed(): void;
	/** An agent that goes on may ask the same question again later. */
	forgetAnswered(): void;
	/** Another program took the session over: nothing is known of its input yet. */
	reset(): void;
	/** Pass on what came from the person's terminal. Ignored for a session that does not run. */
	write(data: string): void;
	/** Type what the app typed as keys, such as a command chop. */
	type(bytes: string): void;
	/**
	 * Write text into the session as a paste, and with `enter`, Enter a moment
	 * later. `onEntered` hears whether the Enter went, which it does not when
	 * the session ended, went on as another program, or began to ask.
	 */
	deliver(text: string, enter: boolean, onEntered?: (outcome: FollowUpSettled) => void): PasteResult;
	/**
	 * Deliver the prompt or review a new agent waited for. `pasted` is called
	 * once the text is in; `changed` then says how it stands: at once for a
	 * review, which gets no Enter, and after the Enter for any other. A paste
	 * that cannot go calls neither.
	 */
	deliverPrompt(text: string, what: DeliveredText, pasted: () => void, changed: (prompt: PromptDelivery) => void): PasteResult;
	/** Why the running session takes no text now, or null: an agent still waiting for the text it was started with may be on a first-run screen. */
	taking(): NotPasted | null;
	/** `TerminalSessions.paste`: deliver with no Enter. */
	paste(text: string): PasteResult;
	/** `TerminalSessions.sendPrompt`: deliver with Enter, to an agent of this worktree only. */
	sendPrompt(repository: string, worktreePath: string, text: string): PasteResult;
	/** `TerminalSessions.sendAttachments`. */
	attach(paths: string[], text: string, enter: boolean): PasteResult;
	/** `TerminalSessions.followUp`. */
	followUp(text: string, enter: boolean, settled?: (outcome: FollowUpSettled) => void): FollowUpTyped;
	/** What a follow-up sees of the session. `asks` counts a child's question too. */
	followState(): Pick<FollowUpSession, "block" | "state" | "worked" | "asks">;
	/** `TerminalSessions.answer`, `seq` being the last part of the session's output. */
	answer(request: AnswerTerminalRequest, seq: number): AnswerTerminalResult;
}

/** The text typed with a phone's files and each path's paste, or why nothing can be typed. */
function attachmentPastes(paths: string[], text: string): { pastes: string[] } | { refused: string } {
	const blank = text.trim() === "";
	const problem = blank ? null : pasteProblem(text);
	if (problem !== null) return { refused: problem };
	const pastes = paths.map(path => `${shellQuote(path)} `);
	for (const paste of pastes) {
		const refused = pasteProblem(paste);
		if (refused !== null) return { refused };
	}
	return { pastes: blank ? pastes : [...pastes, text] };
}

const asking: NotPasted = { outcome: "not-ready", message: TYPING_WHILE_ASKING };
const noPaste: NotPasted = { outcome: "not-ready", message: PASTE_NOT_READY };
const starting: NotPasted = { outcome: "not-ready", message: PROMPT_STILL_STARTING };
/** What a paste answers for a session that is gone or ended. */
export const SESSION_GONE = { outcome: "gone", message: ANSWER_GONE } as const;

/** The input of one session. `from` is what is known of one taken over. */
export function createSessionInput(host: SessionInputHost, from: { marks?: InputMarks; turnState?: StatusState | null } = {}): SessionInput {
	let marks = from.marks ?? NO_MARKS;
	/** The root record's state as last looked at, to tell when a turn starts and ends. */
	let turnState = from.turnState ?? null;
	/** What was typed last, by the window, a phone, or the app (issue 1163). */
	let typedLast: TypedState = NOTHING_TYPED;
	/** How many times something was typed, which tells a step of an answer whether it was the last (issue 1209). */
	let inputs = 0;
	/** The question a phone answered, until the agent says it goes on. */
	let answered: string | null = null;

	const running = () => host.state().session.state.kind === "running";
	const asks = () => host.state().records.root()?.state === "blocked";
	const childAsks = () => host.state().records.children().some(child => child.state === "blocked");
	/** Whether the session's program, or a child of it, says that it asks something: what is typed into a question may be taken as its answer. */
	const asksAnything = () => asks() || childAsks();
	const runsItsAgent = () => {
		const { session } = host.state();
		return session.kind === "agent" && session.endedAgent === undefined && session.state.kind === "running";
	};

	function setMarks(next: InputMarks): void {
		if ((Object.keys(next) as (keyof InputMarks)[]).every(name => marks[name] === next[name])) return;
		marks = next;
		host.marksChanged();
	}

	/** Write what a person or the app types. An answer to a question waits until what came of it is drawn. */
	function type(bytes: string, kind: InputKind = "keys"): void {
		typedLast = { at: host.now(), heard: false };
		inputs += 1;
		setMarks(marksAfterTyping(marks, bytes, asks()));
		host.write(bytes, kind);
	}

	/** The app typed text for the agent to start on. */
	function awaitTurn(): void {
		if (runsItsAgent()) setMarks(marksAfterAppText(marks, host.state().records.root()?.state));
	}

	/**
	 * Enter a moment after a paste. It belongs to the program that got the
	 * paste, not to a shell that took the session over, and it never answers a
	 * question that came meanwhile.
	 */
	function pressEnter(enter: string, onEntered?: (outcome: FollowUpSettled) => void): void {
		const target = host.recipient();
		host.afterPaste(() => {
			const outcome = target === null || host.recipient() !== target ? "ended" : asksAnything() ? "asked" : "entered";
			if (outcome === "entered") type(enter, "enter");
			onEntered?.(outcome);
		});
	}

	function deliver(text: string, enter: boolean, onEntered?: (outcome: FollowUpSettled) => void): PasteResult {
		const problem = pasteProblem(text);
		if (problem !== null) return { outcome: "refused", message: problem };
		if (asksAnything()) return asking;
		const bytes = promptBytes(text, host.state().pasteOn);
		if (bytes === null) return noPaste;
		host.active();
		awaitTurn();
		type(bytes.paste, "paste");
		if (enter) pressEnter(bytes.enter, onEntered);
		return { outcome: "pasted" };
	}

	function taking(): NotPasted | null {
		if (!running()) return SESSION_GONE;
		return host.state().promptWaits ? starting : null;
	}

	/** Type each paste at the cursor, with no Enter. An agent that has not asked for bracketed paste is on a screen of its own, not at its prompt. */
	function insertPastes(pastes: string[]): PasteResult {
		const { session, pasteOn } = host.state();
		const runsAgent = session.kind === "agent" && session.endedAgent === undefined;
		const writes = pastes.map(paste => pasteBytes(paste, pasteOn));
		if ((runsAgent && !pasteOn) || writes.includes(null)) return noPaste;
		host.active();
		for (const bytes of writes) if (bytes !== null) type(bytes, "paste");
		return { outcome: "pasted" };
	}

	/** Why a running agent session cannot take a follow-up now, or null. */
	function block(): InputBlock | null {
		const { program, records, pasteOn, promptWaits, chopWaits } = host.state();
		const status = program === null ? null : agentById(program).status;
		return inputBlock({
			starting: promptWaits || chopWaits, status: records.root(), childAsks: childAsks(),
			pasteOn, marks, idleMayAsk: status?.source === "osc-7501" && status.idleMayAsk === true,
		});
	}

	return {
		marks: () => marks,
		runsItsAgent,
		atPrompt: () => isReadyState(turnState ?? undefined) && !marks.awaiting,
		asks,
		noteTurn() {
			const state = host.state().records.root()?.state ?? null;
			if (state === turnState) return;
			turnState = state;
			const after = marksAfterState(marks, state ?? undefined);
			setMarks(after.marks);
			if (after.turn !== null) host.turn(after.turn);
		},
		printed() {
			typedLast = { ...typedLast, heard: true };
		},
		forgetAnswered() {
			if (!asks()) answered = null;
		},
		reset() {
			marks = NO_MARKS;
			turnState = null;
		},
		write(data) {
			if (!running() || typeof data !== "string" || data === "") return;
			host.active();
			if (onlyReports(data)) host.write(data, "report");
			else type(data);
		},
		type: bytes => type(bytes),
		deliver,
		deliverPrompt(text, what, pasted, changed) {
			const review = what === "review";
			const name = () => host.state().session.name;
			// A review is pasted with no Enter, so no outcome of one comes for it.
			const result = deliver(text, !review, outcome => changed(outcome === "entered" ? { state: "sent" } : { state: "not-sent", message: outcome === "asked" ? promptAskedMessage(name()) : promptEndedMessage(name()) }));
			if (result.outcome !== "pasted") return result;
			pasted();
			if (review) changed({ state: "sent", what: "review" });
			return result;
		},
		taking,
		paste: text => taking() ?? deliver(text, false),
		sendPrompt(repository, worktreePath, text) {
			if (!running()) return SESSION_GONE;
			const { session, promptWaits } = host.state();
			if (session.kind !== "agent" || session.path !== worktreePath || session.repository !== repository) return { outcome: "not-agent", message: "That session is not an agent of this worktree." };
			return promptWaits ? starting : deliver(text, true);
		},
		attach(paths, text, enter) {
			const refused = taking();
			if (refused !== null) return refused;
			const typed = attachmentPastes(paths, text);
			if ("refused" in typed) return { outcome: "refused", message: typed.refused };
			if (!enter) return insertPastes(typed.pastes);
			if (host.state().session.kind !== "agent") {
				const line = [...(text.trim() === "" ? [] : [text]), ...paths.map(shellQuote)].join(" ");
				return deliver(line, true);
			}
			if (!host.state().pasteOn) return noPaste;
			if (asksAnything()) return asking;
			host.active();
			awaitTurn();
			for (const paste of typed.pastes) type(bracketedPaste(paste), "paste");
			pressEnter("\r");
			return { outcome: "pasted" };
		},
		followUp(text, enter, settled) {
			if (!runsItsAgent()) return { outcome: "waits", block: "gone" };
			const why = block();
			if (why !== null && (enter || !pressOverrides(why))) return { outcome: "waits", block: why };
			return deliver(text, enter, settled).outcome === "pasted" ? { outcome: "typed" } : { outcome: "waits", block: "no-paste" };
		},
		followState: () => ({ block: block(), state: host.state().records.root()?.state ?? null, worked: marks.worked, asks: asksAnything() }),
		answer(request, seq) {
			const refused = whyNoAnswer({
				running: running(), blocked: asks(), expectsText: host.state().chopWaits,
				seq, typed: typedLast, inputs, answered, now: host.now(),
			}, request);
			if (refused !== null) return refused;
			host.active();
			if (request.step !== true) answered = request.question;
			type(request.key, "answer");
			return request.step === true ? { outcome: "sent", input: inputs } : { outcome: "sent" };
		},
	};
}
