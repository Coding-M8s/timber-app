import { useLayoutEffect, useRef, useState } from "react";
import type { ListedChop } from "../../shared/chops";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { TerminalSession } from "../../shared/terminal";
import { type ChopRow, type ChopsView, chopsView } from "../chops-view";
import { useBackCloses } from "../use-back-closes";
import type { Chops } from "../use-chops";
import { useKeepPlace } from "../use-keep-place";
import { usePull } from "../use-pull";
import { ChopSheet, type ChopSheetProps } from "./ChopSheet";
import { Chevron, PullStrip } from "./parts";

export interface ChopsPanelProps {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	sessions: readonly TerminalSession[];
	chops: Chops;
	/** The session a chop started, or a prompt went to: its terminal opens. */
	onSession: (session: TerminalSession) => void;
}

/** The Chops view (issue 916): the desktop's chops panel, to run from. Making and changing chops stays on the desktop. */
export function ChopsPanel({ engine, repository, worktree, sessions, chops, onSession }: ChopsPanelProps) {
	const scroller = useRef<HTMLDivElement>(null);
	const { pull, touch } = usePull(scroller, chops.refresh);
	useKeepPlace(scroller);
	useLayoutEffect(() => {
		if (scroller.current) scroller.current.scrollTop = chops.scrollTop.current;
	}, [chops.scrollTop, chops.kind]);
	const { chosen, setChosen, close, onRunning } = useChosenChop();
	const started = (session: TerminalSession) => {
		close();
		onSession(session);
	};
	const { result, problem, reading } = chops.read;
	// The sheet is beside the list, not in it: a finger moving on the sheet never pulls the list down.
	return (
		<>
			<div ref={scroller} className="scroller" data-panel="chops" role="region" aria-label="Chops" onScroll={event => { chops.scrollTop.current = event.currentTarget.scrollTop; }} {...touch}>
				<PullStrip refreshing={reading} pull={pull} />
				{problem !== null && <p className="repository-problem" role="alert">{problem}</p>}
				{result !== null && <ChopsList view={chopsView(result, chops.kind)} chops={chops} onChoose={setChosen} />}
			</div>
			<ChosenChopSheet chosen={chosen} result={result} engine={engine} repository={repository.path} worktree={worktree} sessions={sessions} onCancel={close} onRunning={onRunning} onChanged={chops.refresh} onStarted={started} />
		</>
	);
}

/** The chop whose sheet is open, which the back gesture closes unless the chop is being started. */
function useChosenChop() {
	const [chosen, setChosen] = useState<ListedChop | null>(null);
	const running = useRef(false);
	const close = () => setChosen(null);
	useBackCloses(chosen !== null, () => {
		if (running.current) return false;
		close();
		return true;
	});
	const onRunning = (now: boolean) => {
		running.current = now;
	};
	return { chosen, setChosen, close, onRunning };
}

/** The sheet of the chop chosen, or nothing. */
function ChosenChopSheet({ chosen, result, ...sheet }: Omit<ChopSheetProps, "chop" | "path" | "options"> & { chosen: ListedChop | null; result: Chops["read"]["result"] }) {
	if (chosen === null || result === null) return null;
	return <ChopSheet {...sheet} chop={chosen} path={result.list.outcome === "listed" ? result.list.path : ""} options={result.options} />;
}

function ChopsList({ view, chops, onChoose }: { view: ChopsView; chops: Chops; onChoose: (chop: ListedChop) => void }) {
	if (view.shows === "note") return <ChopsNote problem={view.problem} text={view.text} />;
	return (
		<>
			<div className="compare">
				<div className="compare-choices" role="group" aria-label="Kind of chop">
					{view.kinds.map(({ kind, label, count }) => (
						<button key={kind} type="button" className="compare-choice" data-chop-kind={kind} aria-pressed={chops.kind === kind} onClick={() => chops.setKind(kind)}>{label} {count}</button>
					))}
				</div>
			</div>
			{view.fileProblem !== null && <p className="repository-problem" role="alert">{view.fileProblem}</p>}
			{view.empty !== null && <p className="empty">{view.empty}</p>}
			{view.groups.map(({ heading, rows }) => (
				<div key={heading ?? ""} data-chop-group={heading ?? ""}>
					{heading !== null && <div className="group-name">{heading}</div>}
					{rows.map(row => <ChopRowButton key={row.chop.name} row={row} onChoose={onChoose} />)}
				</div>
			))}
		</>
	);
}

/** In place of the list: why there is none, in red when something went wrong. */
function ChopsNote({ problem, text }: { problem: boolean; text: string }) {
	return problem ? <p className="repository-problem" role="alert">{text}</p> : <p className="empty">{text}</p>;
}

function ChopRowButton({ row, onChoose }: { row: ChopRow; onChoose: (chop: ListedChop) => void }) {
	return (
		<button type="button" className="row chop-row" data-chop={row.chop.name} onClick={() => onChoose(row.chop)}>
			<span className="row-text">
				<span className="chop-row-head"><span className="row-name">{row.chop.name}</span><span className="chop-source">{row.source}</span></span>
				<span className="row-detail">{row.detail}</span>
			</span>
			<Chevron />
		</button>
	);
}
