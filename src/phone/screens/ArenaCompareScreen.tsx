import { useCallback, useEffect, useMemo, useState } from "react";
import type { ArenaList } from "../../shared/arenas";
import type { FileChangesResult, FileChangeTarget } from "../../shared/file-changes";
import type { Repository } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import { BETA, groupArenaRows } from "../../mainview/arena-format";
import { type Choice, type CompareRow, type OpenedFile, type ReadSide, type Side, attemptChoices, choosePair, comparisonNotes, describeSideChange, firstPair, joinChanges, keepPair, notChangedNote, openedIsGone, otherSide, rowAt, rowNeighbors, sideListOf, sideRead, sideToOpen, targetIn } from "../arena-compare";
import { type Read, useRead, useReadAgain } from "../use-read";
import { DiffNav } from "./DiffNav";
import { DiffScreen } from "./DiffScreen";
import { Chevron, ConnectionStatus, HeaderButtons, type Status } from "./parts";

export interface ArenaCompareScreenProps {
	engine: PhoneEngine;
	repository: Repository;
	arena: string;
	arenas: ArenaList | undefined;
	status: Status;
	/** Goes up whenever the app reads the workspace again. Both lists are read again with it. */
	reloadTick: number;
	onBack: () => void;
}

/** One attempt's changes since the arena's base: read when it is chosen and again, quietly, with the workspace. */
function useSideRead(engine: PhoneEngine, repository: string, choice: Choice | null, reloadTick: number): Read<FileChangesResult> {
	const worktree = choice?.worktree ?? null;
	const run = useCallback(
		async (): Promise<ReadSide> => ({ worktree, result: worktree === null ? null : await engine.readFileChanges({ repository, worktree, compare: "base" }) }),
		[engine, repository, worktree],
	);
	const [read, load, loadQuiet] = useRead(run);
	useEffect(load, [load]);
	useReadAgain(reloadTick, loadQuiet);
	return sideRead(read, worktree);
}

/** The attempts to choose from, the two chosen, what each changed, and the file that is open. */
function useComparison({ engine, repository, arena, arenas, reloadTick }: Pick<ArenaCompareScreenProps, "engine" | "repository" | "arena" | "arenas" | "reloadTick">) {
	const choices = useMemo(() => attemptChoices(groupArenaRows(repository.worktrees, arenas).arenas.find(candidate => candidate.name === arena)), [repository.worktrees, arenas, arena]);
	const [pair, setPair] = useState(() => firstPair(choices));
	const [opened, setOpened] = useState<OpenedFile | null>(null);
	// An attempt that is gone is not offered, and a side that showed one takes another: a file open of it closes, so it is not shown as another's.
	useEffect(() => {
		const kept = keepPair(choices, pair);
		if (kept.a === pair.a && kept.b === pair.b) return;
		setPair(kept);
		setOpened(null);
	}, [choices, pair]);
	const choiceOf = (label: string | null): Choice | null => choices.find(choice => choice.label === label) ?? null;
	const sides = { a: choiceOf(pair.a), b: choiceOf(pair.b) };
	const reads = { a: useSideRead(engine, repository.path, sides.a, reloadTick), b: useSideRead(engine, repository.path, sides.b, reloadTick) };
	const lists = { a: sideListOf(reads.a.result), b: sideListOf(reads.b.result) };
	const rows = useMemo(() => joinChanges(lists.a.files, lists.b.files), [lists.a.files, lists.b.files]);
	const openedRow = opened === null ? undefined : rowAt(rows, opened.path);
	// A file that no side lists any more (it was committed away, or the list was read again) goes back to the list.
	const gone = openedIsGone(opened, rows, lists);
	useEffect(() => {
		if (gone) setOpened(null);
	}, [gone]);
	return { choices, pair, setPair, sides, reads, lists, rows, opened, setOpened, openedRow };
}

/**
 * Two of an arena's attempts side by side (issue 920): one list of every file either changed since the arena's base,
 * with what each did to it, and a tap on a file opens its diff for one attempt, with a switch to the other that keeps
 * the file. Previous and Next step through the joined list. Both lists are read only and live with the workspace.
 */
export function ArenaCompareScreen({ engine, repository, arena, arenas, status, reloadTick, onBack }: ArenaCompareScreenProps) {
	const { choices, pair, setPair, sides, reads, lists, rows, opened, setOpened, openedRow } = useComparison({ engine, repository, arena, arenas, reloadTick });
	if (opened !== null && openedRow !== undefined && sides[opened.side] !== null) {
		return <CompareFile {...{ engine, repository, arena, status, reloadTick, rows, row: openedRow, side: opened.side, sides, lists, setOpened, reads }} />;
	}
	const choose = (side: Side, label: string) => setPair(before => choosePair(before, side, label));
	return (
		<main className="screen" data-screen="arena-compare" data-arena={arena}>
			<header className="header worktree-header arena-header">
				<button type="button" className="back" aria-label={`Back to arena ${arena}`} onClick={onBack}>
					<Chevron back size={20} />
				</button>
				<div className="worktree-title">
					<h1>Compare changes</h1>
					<span className="row-detail"><span className="arena-beta">{BETA}</span>{` ${arena}`}</span>
				</div>
				<HeaderButtons />
				<ConnectionStatus status={status} />
			</header>
			<div className="scroller arena-scroller">
				<div className="arena-choosers">
					<Chooser side="a" label="A" choices={choices} chosen={pair.a} onChoose={choose} />
					<Chooser side="b" label="B" choices={choices} chosen={pair.b} onChoose={choose} />
				</div>
				<Notes {...{ choices, sides, reads, lists }} empty={rows.length === 0} />
				<ul className="compare-files" aria-label="Changed files">
					{rows.map(row => <li key={row.path}><FileRow row={row} sides={sides} onOpen={() => setOpened({ path: row.path, side: sideToOpen(row, sides.b) })} /></li>)}
				</ul>
			</div>
		</main>
	);
}

interface NotesProps extends Pick<CompareFileProps, "sides" | "reads" | "lists"> {
	choices: readonly Choice[];
	/** Whether the joined list holds no file. */
	empty: boolean;
}

/** What stands between the choosers and the list: too few attempts, a list that is not the whole, a read that failed or runs, or no file that differs. */
export function Notes({ choices, sides, reads, lists, empty }: NotesProps) {
	const { notes, problems, reading } = comparisonNotes(sides, reads, lists);
	return (
		<>
			{choices.length === 0 && <p className="empty" data-compare-empty="true">None of this arena's attempts are in the worktree list now.</p>}
			{choices.length === 1 && <p className="note" data-compare-single="true">Only one attempt is left, so there is nothing to compare it with.</p>}
			{notes.map(note => <p key={note} className="note" data-note="uncommitted-only">{note}</p>)}
			{problems.map(problem => <p key={problem} className="repository-problem" role="alert" data-problem="compare">{problem}</p>)}
			{reading && <p className="empty" data-reading="true">Reading the changes…</p>}
			{empty && !reading && problems.length === 0 && choices.length > 0 && <p className="empty" data-compare-none="true">No file differs from the arena's base in either attempt.</p>}
		</>
	);
}

/** An attempt's chooser: a native list, 16px so the phone does not zoom, 44px tall. */
function Chooser({ side, label, choices, chosen, onChoose }: { side: Side; label: string; choices: readonly Choice[]; chosen: string | null; onChoose: (side: Side, label: string) => void }) {
	return (
		<label className="arena-chooser">
			<span className="compare-title">{label}</span>
			<select className="arena-select" name="compared-attempt" aria-label={`Attempt ${label}`} data-chooser={side} value={chosen ?? ""} disabled={choices.length === 0} onChange={event => onChoose(side, event.target.value)}>
				{chosen === null && <option value="">None</option>}
				{choices.map(choice => <option key={choice.label} value={choice.label}>{choice.label}</option>)}
			</select>
		</label>
	);
}

/** A file of the joined list: its path, and what each attempt did to it. */
function FileRow({ row, sides, onOpen }: Pick<CompareFileProps, "row" | "sides"> & { onOpen: () => void }) {
	return (
		<button type="button" className="row compare-file" data-file={row.path} onClick={onOpen}>
			<span className="row-text">
				<span className="row-name mono compare-path">{row.path}</span>
				<span className="compare-sides">
					{sides.a !== null && <span className="row-detail compare-side" data-side="a"><span className="compare-key">A</span>{describeSideChange(row.a)}</span>}
					{sides.b !== null && <span className="row-detail compare-side" data-side="b"><span className="compare-key">B</span>{describeSideChange(row.b)}</span>}
				</span>
			</span>
			<Chevron />
		</button>
	);
}

interface CompareFileProps {
	engine: PhoneEngine;
	repository: Repository;
	arena: string;
	status: Status;
	reloadTick: number;
	rows: readonly CompareRow[];
	row: CompareRow;
	side: Side;
	sides: { a: Choice | null; b: Choice | null };
	lists: { a: ReturnType<typeof sideListOf>; b: ReturnType<typeof sideListOf> };
	reads: { a: Read<FileChangesResult>; b: Read<FileChangesResult> };
	setOpened: (opened: OpenedFile | null) => void;
}

/** One file of the comparison, for one attempt, with A | B above it to see the same file in the other. */
export function CompareFile({ engine, repository, arena, status, reloadTick, rows, row, side, sides, lists, reads, setOpened }: CompareFileProps) {
	const choice = sides[side]!;
	const other = sides[otherSide(side)];
	const own = lists[side];
	const target = targetIn(row, side);
	const compare = own.compared ?? "base";
	const request = useMemo(() => ({ repository: repository.path, worktree: choice.worktree, compare }), [repository.path, choice.worktree, compare]);
	const switcher = other === null ? null : <Switch sides={sides} side={side} onChoose={next => setOpened({ path: row.path, side: next })} />;
	const neighbors = rowNeighbors(rows, row.path);
	const step = (file: FileChangeTarget) => setOpened({ path: file.path, side });
	const back = () => setOpened(null);
	if (target === null) {
		return (
			<main className="screen" data-screen="arena-compare-file" data-arena={arena}>
				<header className="header diff-header">
					<button type="button" className="back" aria-label="Back to the comparison" onClick={back}>
						<Chevron back size={20} />
					</button>
					<div className="worktree-title">
						<h1 className="diff-path">{row.path}</h1>
						<span className="row-detail">Read-only</span>
					</div>
					<HeaderButtons />
					<ConnectionStatus status={status} />
					{switcher}
					{neighbors !== null && <DiffNav neighbors={neighbors} onStep={step} />}
				</header>
				<p className="note" data-not-changed="true">{notChangedNote(choice.label, other?.label ?? "The other attempt")}</p>
			</main>
		);
	}
	const listed = reads[side].result?.outcome === "read" ? reads[side].result.files : null;
	return (
		<DiffScreen
			key={`${side}\0${choice.label}\0${target.area}\0${target.path}`}
			engine={engine} request={request} target={target} listed={listed}
			onBack={back} onStep={step} onGone={back} status={status} reloadTick={reloadTick}
			backLabel="Back to the comparison" switcher={switcher} neighbors={neighbors}
		/>
	);
}

/** A | B: the attempt shown, each 44px, keeping the file. */
function Switch({ sides, side, onChoose }: { sides: { a: Choice | null; b: Choice | null }; side: Side; onChoose: (side: Side) => void }) {
	return (
		<div className="arena-switch compare-choices" role="group" aria-label="Attempt shown">
			{(["a", "b"] as const).map(each => (
				<button key={each} type="button" className="compare-choice" data-switch={each} aria-pressed={each === side} disabled={sides[each] === null} onClick={() => onChoose(each)}>
					{`${each.toUpperCase()}: ${sides[each]?.label ?? "none"}`}
				</button>
			))}
		</div>
	);
}
