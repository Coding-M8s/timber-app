import { useCallback, useEffect, useRef, useState } from "react";
import { type ArenaInspection, type ArenaToolList, type InspectedAttempt, type PickArenaResult, type PickedAttempt, arenaInspectCommand, arenaLaunchCommand } from "../../shared/arenas";
import type { TimberFailure, Worktree } from "../../shared/model";
import type { TerminalSession } from "../../shared/terminal";
import {
	ARENA_BETA_NOTE, BETA, PICK_NOTE, PICK_NO_RENAME_NOTE, describeAttemptSession, describeCarried, pickFailure, pickRenameNote, pickRunningLabel, pickTakesArenaName, offersAttemptAgent, describeAttemptState, describeAttemptTool, describeAttemptComparison, describePickOutcome, describePicked, pickCommandFor, oneTurnAgentOf, startAgainNote,
} from "../arena-format";
import { useAppState, useStore } from "../store/react";
import { sessionsOf, sleepsAnAgent } from "../store/state";
import { OperationDialog } from "./OperationDialog";

/** One attempt's row: what Timber compared, and what the app knows of it. */
export interface CompareRow {
	attempt: InspectedAttempt;
	/** The listed worktree at the attempt's path, or null when it is gone. */
	worktree: Worktree | null;
	sessions: readonly TerminalSession[];
	/** Whether a chip of an agent sleeps in its worktree (`sleepsAnAgent`). */
	asleep: boolean;
	/** What the last pick did to it, or null. */
	outcome: PickedAttempt | null;
}

export interface ArenaCompareViewProps {
	arena: string;
	inspection: ArenaInspection | null;
	rows: readonly CompareRow[];
	/** The attempt the person chose to keep, so the dialog asks to confirm the pick. */
	choosing: string | null;
	/** The attempt whose one-turn agent the person asked to start, so the dialog asks first (issue 774). Never set together with `choosing`. */
	starting: { label: string; agent: string } | null;
	/** Whether Timber's tools are read: until then Start agent waits, as it may have to ask first. */
	toolsRead: boolean;
	/** The app's sessions in the other attempts than the one chosen, by name, which the pick ends first. */
	ending: readonly string[];
	/** The app's sessions in the chosen attempt, by name: they keep running, or, when it takes the arena's name, stop and start again in its new folder. */
	keeping: readonly string[];
	submission: { running: boolean; failure: TimberFailure | null };
	onChoose: (label: string | null) => void;
	onCompare: () => void;
	onPick: () => void;
	onOpenChanges: (worktree: Worktree) => void;
	onStartAgent: (row: CompareRow) => void;
	/** Start the agent `starting` names, once the person confirmed. */
	onConfirmStart: () => void;
	/** Leave the question `starting` asks, starting nothing. */
	onCancelStart: () => void;
	onClose: () => void;
}

/** The dialog's title, command, and button for what it is about to run: a pick, a one-turn agent's start, or a comparison. */
function compareAction(arena: string, choosing: string | null, starting: { label: string; agent: string } | null, takesName: boolean, keepsWinnerSessions: boolean) {
	if (choosing !== null) {
		return { title: `Keep ${choosing} of arena ${arena}? (${BETA})`, command: pickCommandFor(arena, choosing, takesName), submitLabel: `Keep ${choosing}`, runningLabel: pickRunningLabel(choosing, takesName && keepsWinnerSessions), failureTitle: "Timber did not finish the pick" };
	}
	if (starting !== null) {
		return { title: `Start ${starting.agent} again in ${starting.label}? (${BETA})`, command: arenaLaunchCommand(arena, starting.label), submitLabel: `Start ${starting.agent}`, runningLabel: `Starting ${starting.agent}`, failureTitle: `Could not start ${starting.agent}` };
	}
	return { title: `Compare attempts of arena ${arena} (${BETA})`, command: arenaInspectCommand(arena), submitLabel: "Compare again", runningLabel: "Comparing the attempts", failureTitle: "Could not compare the attempts" };
}

/** What the Compare dialog shows for a given state. It holds no state of its own. */
export function ArenaCompareView(props: ArenaCompareViewProps) {
	const { arena, inspection, rows, choosing, ending, keeping, submission, onChoose, onCompare, onPick, onOpenChanges, onStartAgent, onClose } = props;
	const starting = choosing === null ? props.starting : null;
	const confirming = choosing !== null;
	const asking = confirming || starting !== null;
	// Only a Timber whose help lists --take-name is asked to give the winner the arena's name (issue 530).
	const takesName = pickTakesArenaName(inspection);
	const others = rows.filter(row => row.attempt.label !== choosing && !row.attempt.removed).map(row => row.attempt.label);
	const action = compareAction(arena, choosing, starting, takesName, keeping.length > 0);
	return (
		<OperationDialog
			title={action.title}
			command={action.command}
			submission={submission}
			submitLabel={action.submitLabel}
			runningLabel={action.runningLabel}
			failureTitle={action.failureTitle}
			// Running the task again runs only from its own button, as a pick does: Enter does not start it.
			destructive={asking}
			cancelLabel="Close"
			onSubmit={confirming ? onPick : starting !== null ? props.onConfirmStart : onCompare}
			onClose={onClose}
		>
			<p className="dialog-note">{ARENA_BETA_NOTE}</p>
			{inspection?.state === "inspected" && inspection.base && (
				<p className="dialog-note">{`Counted against the arena's base, ${inspection.base.ref} @ ${inspection.base.commit.slice(0, 7)}. Untracked files are counted on their own.`}</p>
			)}
			{inspection?.state === "unsupported" && <p className="dialog-note">The Timber found cannot compare arena attempts. Install a newer Timber.</p>}
			{inspection?.state === "failed" && <p className="field-hint error" role="alert">{inspection.message}</p>}
			{rows.length > 0 && (
				<table className="arena-compare">
					<thead>
						<tr>
							<th scope="col">Attempt</th>
							<th scope="col">Agent</th>
							<th scope="col">Commits</th>
							<th scope="col">Committed</th>
							<th scope="col">Uncommitted</th>
							<th scope="col">Untracked</th>
							<th scope="col"><span className="visually-hidden">Actions</span></th>
						</tr>
					</thead>
					<tbody>
						{rows.map(row => {
							const { attempt, outcome } = row;
							const session = describeAttemptSession(row.sessions, row.asleep);
							const counts = attempt.comparison ? describeAttemptComparison(attempt.comparison) : null;
							return (
								<tr key={attempt.label} className={attempt.label === choosing ? "chosen" : undefined}>
									<th scope="row">
										<span className="arena-attempt-label">{attempt.label}</span>
										<span className="arena-attempt-tool">{describeAttemptTool(attempt)}</span>
										{outcome && <span className={outcome.outcome === "kept" || outcome.outcome === "partly-removed" ? "arena-outcome failing" : "arena-outcome"}>{describePickOutcome(outcome)}</span>}
									</th>
									<td>
										<span>{session.text}</span>
										<span className="arena-attempt-tool">{describeAttemptState(attempt.state)}</span>
									</td>
									{counts ? (
										<>
											<td>{counts.commits}</td>
											<td>{counts.committed}</td>
											<td>{counts.uncommitted}</td>
											<td>{counts.untracked}</td>
										</>
									) : (
										<td colSpan={4}>{attempt.removed ? "Removed" : attempt.reason ?? "Not compared"}</td>
									)}
									<CompareActions row={row} offersAgent={!asking && offersAttemptAgent(attempt, arena, session.running)} offersKeep={!asking && inspection?.state === "inspected" && inspection.winner === null} startWaits={!props.toolsRead} onOpenChanges={onOpenChanges} onStartAgent={onStartAgent} onChoose={onChoose} />
								</tr>
							);
						})}
					</tbody>
				</table>
			)}
			{starting !== null && (
				<div className="arena-confirm">
					<p className="dialog-note">{startAgainNote(starting.agent)}</p>
					<button type="button" className="text-button" onClick={props.onCancelStart}>Back to the comparison</button>
				</div>
			)}
			{confirming && (
				<PickConfirm arena={arena} others={others} ending={ending} keeping={keeping} takesName={takesName} inspected={inspection?.state === "inspected"} running={submission.running} onBack={() => onChoose(null)} />
			)}
		</OperationDialog>
	);
}

/** A row's actions: open its changes, start its agent, and keep it, each only where it can be done. */
function CompareActions(props: { row: CompareRow; offersAgent: boolean; offersKeep: boolean; startWaits: boolean } & Pick<ArenaCompareViewProps, "onOpenChanges" | "onStartAgent" | "onChoose">) {
	const { row, offersAgent, offersKeep, startWaits, onOpenChanges, onStartAgent, onChoose } = props;
	const { worktree } = row;
	if (worktree === null || row.attempt.removed) return <td className="arena-actions" />;
	return (
		<td className="arena-actions">
			<button type="button" className="text-button" onClick={() => onOpenChanges(worktree)}>Open in Changes</button>
			{offersAgent && <button type="button" className="text-button" disabled={startWaits} title={startWaits ? "Reading Timber's tools first" : undefined} onClick={() => onStartAgent(row)}>Start agent</button>}
			{offersKeep && <button type="button" className="text-button" onClick={() => onChoose(row.attempt.label)}>Keep this one</button>}
		</td>
	);
}

/** What Keep is about to do, before it runs: what it removes and ends, and what becomes of the chosen attempt and its sessions. */
function PickConfirm(props: { arena: string; others: readonly string[]; ending: readonly string[]; keeping: readonly string[]; takesName: boolean; inspected: boolean; running: boolean; onBack: () => void }) {
	const { arena, others, ending, keeping, takesName, inspected, running, onBack } = props;
	return (
		<div className="arena-confirm">
			<p className="dialog-note">{takesName ? pickRenameNote(arena) : PICK_NOTE}</p>
			<p className="dialog-note">{others.length > 0 ? `Removed: ${others.join(", ")}.` : "No other attempt is left to remove."}</p>
			<p className="dialog-note">{ending.length > 0 ? `Ends these sessions first: ${ending.join(", ")}.` : "No session of the app is open in the other attempts."}</p>
			{takesName && <p className="dialog-note">{describeCarried(keeping)}</p>}
			{!takesName && keeping.length > 0 && <p className="dialog-note">{`Keeps open: ${keeping.join(", ")}.`}</p>}
			{!takesName && inspected && <p className="dialog-note">{PICK_NO_RENAME_NOTE}</p>}
			<button type="button" className="text-button" disabled={running} onClick={onBack}>Back to the comparison</button>
		</div>
	);
}

/**
 * What the dialog asks before starting a row's agent again: the row's
 * label and its agent's name, while the row still offers Start agent and
 * its tool ends after its task, or null.
 */
function startQuestion(row: CompareRow | undefined, arena: string, tools: ArenaToolList | null): { label: string; agent: string } | null {
	if (row === undefined || row.worktree === null || row.attempt.removed) return null;
	if (!offersAttemptAgent(row.attempt, arena, describeAttemptSession(row.sessions, row.asleep).running)) return null;
	const agent = oneTurnAgentOf(row.attempt.tool, tools);
	return agent === null ? null : { label: row.attempt.label, agent };
}

/**
 * Timber's tools, read once as the dialog opens, to tell whether an
 * attempt's tool ends after its task (issue 774), or null until read. A
 * read that fails answers `failed`, as the engine makes of one unanswered.
 */
function useArenaTools(repository: string): ArenaToolList | null {
	const store = useStore();
	const [list, setList] = useState<ArenaToolList | null>(null);
	useEffect(() => {
		let open = true;
		void store.listArenaTools(repository).then(read => {
			if (open) setList(read);
		});
		return () => {
			open = false;
		};
	}, [store, repository]);
	return list;
}

type CompareMode = { kind: "keep" | "start"; label: string } | null;

/**
 * Start agent in Compare. A tool Timber lists as ending after its task asks
 * first (`starting`). Until the tools are read Start agent cannot be
 * clicked (`toolsRead`), so it never runs the task again unasked. The
 * question goes away when its
 * row no longer offers Start agent, as when a session opened or a chip woke
 * meanwhile.
 */
function useStartAgain(props: { repository: string; arena: string; rows: readonly CompareRow[]; mode: CompareMode; setMode: (mode: CompareMode) => void; ask: () => void }) {
	const { repository, arena, rows, mode, setMode, ask } = props;
	const store = useStore();
	const tools = useArenaTools(repository);
	const startRow = mode?.kind === "start" ? rows.find(row => row.attempt.label === mode.label) : undefined;
	const starting = startQuestion(startRow, arena, tools);
	useEffect(() => {
		if (mode?.kind === "start" && starting === null) setMode(null);
	}, [mode, starting, setMode]);

	const start = (row: CompareRow) => {
		if (row.worktree === null) return;
		store.closeDialog();
		store.startAttemptAgent({ repository, worktree: row.worktree.path, arena, attempt: row.attempt.label });
	};
	return {
		starting,
		toolsRead: tools !== null,
		ask(row: CompareRow) {
			if (tools === null || mode !== null) return;
			if (oneTurnAgentOf(row.attempt.tool, tools) === null) {
				start(row);
				return;
			}
			ask();
			setMode({ kind: "start", label: row.attempt.label });
		},
		confirm() {
			if (startRow !== undefined && starting !== null) start(startRow);
		},
	};
}

/** The Compare dialog of one arena, from its header in the sidebar. */
export function ArenaCompareDialog({ request }: { request: { repository: string; arena: string } }) {
	const store = useStore();
	const state = useAppState();
	const { repository, arena } = request;
	const [inspection, setInspection] = useState<ArenaInspection | null>(null);
	// What the dialog asks to confirm, if anything: keeping an attempt, or starting a one-turn agent's task again. One at a time.
	const [mode, setMode] = useState<CompareMode>(null);
	const choosing = mode?.kind === "keep" ? mode.label : null;
	const [outcomes, setOutcomes] = useState<readonly PickedAttempt[]>([]);
	const [submission, setSubmission] = useState<{ running: boolean; failure: TimberFailure | null }>({ running: false, failure: null });
	const asking = useRef(0);

	const compare = useCallback(async () => {
		const ticket = ++asking.current;
		setSubmission(current => ({ ...current, running: true }));
		const answer = await store.inspectArena({ repository, arena });
		if (ticket !== asking.current) return;
		setInspection(answer);
		setSubmission(current => ({ ...current, running: false }));
	}, [store, repository, arena]);

	useEffect(() => {
		void compare();
	}, [compare]);

	const listed = state.repositories.find(candidate => candidate.path === repository)?.worktrees ?? [];
	const attempts = inspection?.state === "inspected" ? inspection.attempts : [];
	const rows: CompareRow[] = attempts.map(attempt => {
		const worktree = listed.find(candidate => candidate.path === attempt.path) ?? null;
		return { attempt, worktree, sessions: worktree ? sessionsOf(state, worktree.id) : [], asleep: worktree !== null && sleepsAnAgent(state, worktree.id), outcome: outcomes.find(outcome => outcome.label === attempt.label) ?? null };
	});
	// As the main process does: every session in the other attempts ends, and the chosen one's stay.
	const chosenPath = attempts.find(attempt => attempt.label === choosing)?.path;
	const otherPaths = attempts.filter(attempt => attempt.label !== choosing).map(attempt => attempt.path);
	const inRepository = state.terminals.filter(session => session.repository === repository);
	const ending = choosing === null ? [] : inRepository.filter(session => otherPaths.includes(session.path)).map(session => session.name);
	const keeping = inRepository.filter(session => session.path === chosenPath).map(session => session.name);

	const startAgain = useStartAgain({ repository, arena, rows, mode, setMode, ask: () => setSubmission({ running: false, failure: null }) });

	const choose = (label: string | null) => {
		setSubmission({ running: false, failure: null });
		setMode(label === null ? null : { kind: "keep", label });
		// The comparison is read again before the person confirms, so they keep what is there now.
		if (label !== null) void compare();
	};
	// What the pick came to: the attempts' outcomes, and a toast once it worked or the failure in the dialog.
	const settlePick = (result: PickArenaResult, winner: string) => {
		if (result.outcome === "picked") {
			setOutcomes(result.pick.attempts);
			setSubmission({ running: false, failure: null });
			store.showToast(describePicked(winner, result.pick.rename));
		} else {
			setOutcomes(result.pick?.attempts ?? []);
			setSubmission({ running: false, failure: pickFailure(result) });
		}
	};
	const pick = async () => {
		if (choosing === null || submission.running) return;
		const winner = choosing;
		setSubmission({ running: true, failure: null });
		// The command shown is the one that runs: --take-name only when this Timber's help lists it.
		const result = await store.pickArena({ repository, arena, winner, takeName: pickTakesArenaName(inspection) });
		setMode(null);
		settlePick(result, winner);
		void compare();
	};

	return (
		<ArenaCompareView
			arena={arena}
			inspection={inspection}
			rows={rows}
			choosing={choosing}
			starting={startAgain.starting}
			ending={ending}
			keeping={keeping}
			submission={submission}
			onChoose={choose}
			onCompare={() => void compare()}
			onPick={() => void pick()}
			onOpenChanges={worktree => {
				store.closeDialog();
				store.select(worktree.id);
				store.showSidePanel("changes");
			}}
			toolsRead={startAgain.toolsRead}
			onStartAgent={startAgain.ask}
			onConfirmStart={startAgain.confirm}
			onCancelStart={() => setMode(null)}
			onClose={() => store.closeDialog()}
		/>
	);
}
