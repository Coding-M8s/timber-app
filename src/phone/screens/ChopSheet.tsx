import { useRef, useState } from "react";
import type { ChopOptions, ListedChop } from "../../shared/chops";
import type { Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { TerminalSession } from "../../shared/terminal";
import { NEW_AGENT, type PromptPlaces, chopNotes, firstPlace, promptPlaces, runShownChop } from "../chops-view";
import { ActionSheet } from "./ActionSheet";

export interface ChopSheetProps {
	engine: PhoneEngine;
	repository: string;
	worktree: Worktree;
	sessions: readonly TerminalSession[];
	/** The chop as it was listed when its row was tapped. A later change of the list never changes the text under a finger. */
	chop: ListedChop;
	/** The repository's chops file. */
	path: string;
	options: ChopOptions | null;
	onCancel: () => void;
	/** Whether a run is under way, which the back gesture waits for. */
	onRunning: (running: boolean) => void;
	onStarted: (session: TerminalSession) => void;
	/** The desktop said the chop, or the agent it starts, is another now: read the chops again. */
	onChanged: () => void;
}

/** The chop the sheet shows, and running it: one run at a time, and a chop that changed meanwhile is shown instead of run. */
function useChopRun({ engine, repository, worktree, chop: listed, options, onRunning, onStarted, onChanged }: ChopSheetProps) {
	// `version` draws a new sheet for a chop that changed, so Run waits again before it takes a press.
	const [shown, setShown] = useState({ chop: listed, version: 0 });
	const [problem, setProblem] = useState<string | null>(null);
	const [running, setRunning] = useState(false);
	const busy = useRef(false);
	const mark = (now: boolean) => {
		busy.current = now;
		setRunning(now);
		onRunning(now);
	};
	// The default agent as this sheet names it.
	const agent = options?.newAgent.name ?? null;
	const run = async (session: string | null) => {
		if (busy.current) return;
		mark(true);
		setProblem(null);
		const result = await runShownChop(engine, { repository, worktree: worktree.path }, shown.chop, session, agent);
		mark(false);
		if (result.outcome === "started") return onStarted(result.session);
		if (result.outcome === "changed") {
			setShown(before => ({ chop: result.chop, version: before.version + 1 }));
			onChanged();
		}
		setProblem(result.message);
	};
	return { ...shown, problem, running, run };
}

/**
 * What a chop runs, before it runs (issue 916): its whole text, where it comes
 * from, and for a prompt, which agent gets it. The desktop runs it only while
 * it is still what this sheet shows; otherwise the sheet shows the new one.
 */
export function ChopSheet(props: ChopSheetProps) {
	const { chop, version, problem, running, run } = useChopRun(props);
	const { sessions, worktree, options } = props;
	const [first] = useState(() => firstPlace(sessions, worktree.id));
	const [tapped, setTapped] = useState<string | null>(null);
	const sheet = {
		name: "chop", title: chop.name, notes: chopNotes(chop, props.path), command: chop.text, running, onCancel: props.onCancel,
		outcome: problem === null ? null : { tone: "failed" as const, title: null, text: problem, files: [], link: null, shell: false },
	};
	if (chop.kind === "command") return <ActionSheet key={version} {...sheet} blocker={null} onRun={() => void run(null)} />;
	const places = promptPlaces(chop, sessions, worktree.id, options, first, tapped);
	return (
		<ActionSheet
			key={version}
			{...sheet}
			fields={<Places places={places} disabled={running} onTap={setTapped} />}
			commandLabel="Prompt"
			runLabel="Send"
			runningLabel="Sending…"
			blocker={places.blocker}
			onRun={() => void run(places.chosen === NEW_AGENT ? null : places.chosen)}
		/>
	);
}

/** "Send to": the worktree's running agents and a new one. */
function Places({ places, disabled, onTap }: { places: PromptPlaces; disabled: boolean; onTap: (id: string) => void }) {
	return (
		<>
			<div className="commit-label" id="chop-places">Send to</div>
			<div className="chips" role="group" aria-labelledby="chop-places">
				{places.choices.map(({ id, label, blocked }) => (
					<button key={id} type="button" className="chip chip-start" data-place={id === NEW_AGENT ? "new" : id} aria-pressed={places.chosen === id} disabled={disabled || blocked !== null} onClick={() => onTap(id)}>{label}</button>
				))}
			</div>
			{places.choices.map(({ id, blocked }) => blocked !== null && blocked !== places.blocker && <p key={id} className="commit-blocker">{blocked}</p>)}
			{places.warning !== null && <p className="commit-blocker" role="alert" data-warning="waits">{places.warning}</p>}
		</>
	);
}
