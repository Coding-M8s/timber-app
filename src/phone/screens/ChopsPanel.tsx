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
import { ChopSheet } from "./ChopSheet";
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
	const [chosen, setChosen] = useState<ListedChop | null>(null);
	const running = useRef(false);
	useBackCloses(chosen !== null, () => {
		if (running.current) return false;
		setChosen(null);
		return true;
	});
	const { result, problem, reading } = chops.read;
	const view = result === null ? null : chopsView(result, chops.kind);
	// The sheet is beside the list, not in it: a finger moving on the sheet never pulls the list down.
	return (
		<>
			<div ref={scroller} className="scroller" data-panel="chops" role="region" aria-label="Chops" onScroll={event => { chops.scrollTop.current = event.currentTarget.scrollTop; }} {...touch}>
				<PullStrip refreshing={reading} pull={pull} />
				{problem !== null && <p className="repository-problem" role="alert">{problem}</p>}
				{view !== null && <ChopsList view={view} chops={chops} onChoose={setChosen} />}
			</div>
			{chosen !== null && result !== null && (
				<ChopSheet
					engine={engine} repository={repository.path} worktree={worktree} sessions={sessions} chop={chosen}
					path={result.list.outcome === "listed" ? result.list.path : ""} options={result.options}
					onCancel={() => setChosen(null)} onRunning={now => { running.current = now; }} onChanged={chops.refresh}
					onStarted={session => {
						setChosen(null);
						onSession(session);
					}}
				/>
			)}
		</>
	);
}

function ChopsList({ view, chops, onChoose }: { view: ChopsView; chops: Chops; onChoose: (chop: ListedChop) => void }) {
	if (view.shows === "note") return view.problem ? <p className="repository-problem" role="alert">{view.text}</p> : <p className="empty">{view.text}</p>;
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
