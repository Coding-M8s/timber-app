import { type CSSProperties, useId, useState } from "react";
import { type LandingPlan, describeSetAside } from "../../shared/landing";
import type { LandingView } from "../../shared/preferences";
import { LANDING_TEXT, type PickRow, describeLandButton, describeOrderNote } from "../landing-format";
import { type BranchState, planSquares, toneOf } from "../landing-states";
import { BranchName, LandingColumn, LandingGroup, type Selection } from "./LandingBits";
import { LandingGrid } from "./LandingCards";
import { toneStyle, useLandingPalette } from "./use-landing-palette";
import type { LandingPick as PickState } from "./use-landing-pick";

type Picked = Pick<PickState, "choices" | "ticked" | "plan">;

/** The tiles of Pick: a checkbox a finished worktree, numbered as planned, marked where a ticked one meets a conflict. Those that cannot land have their own list. */
export function pickSquares({ choices, ticked, plan }: Picked): BranchState[] {
	const planned = new Map(planSquares(plan?.order ?? [], plan?.conflicts ?? []).map(square => [square.branch, square]));
	return choices.finished.map((row): BranchState => {
		const { number = null, ring = null, note = "", detail = "" } = planned.get(row.branch) ?? {};
		return { branch: row.branch, number, kind: ticked.includes(row.branch) ? "ticked" : "unticked", ring, note: [row.title, row.words, note].filter(Boolean).join(". "), reason: null, detail };
	});
}

/** The quiet line under the tiles of Pick. */
export function describePickSquares({ choices, ticked }: Picked): string {
	return `${ticked.length} of ${choices.finished.length} ticked. Press a card to tick or untick it.`;
}

function Row({ row, ticked, tone, selection, onToggle }: { row: PickRow; ticked: boolean; tone: CSSProperties; selection: Selection; onToggle: () => void }) {
	return (
		<li className={selection.selected === row.branch ? "orchestration-merged selected" : "orchestration-merged"} style={tone}>
			<label className="done-check">
				<input type="checkbox" checked={ticked} onChange={onToggle} />
				<span className="orchestration-merged-key">{row.branch}</span>
			</label>
			<span className="orchestration-merged-title" title={row.title}>{row.title}</span>
			<span className="crew-plan-note">{row.words}</span>
		</li>
	);
}

/** How many branches of the order meet a conflict with one before them. */
export const meeting = (plan: Pick<LandingPlan, "order" | "conflicts">) => plan.order.filter((branch, at) => plan.conflicts.some(conflict => {
	const other = conflict.branch === branch ? conflict.with : conflict.with === branch ? conflict.branch : undefined;
	return other === null || (other !== undefined && plan.order.indexOf(other) >= 0 && plan.order.indexOf(other) < at);
})).length;

/** What the ticked branches would do: their order, and what meets a conflict or is set aside. The phone's Pick shows it too. */
export function PlannedOrder({ pick, selected }: { pick: Pick<PickState, "plan" | "working" | "problem" | "ticked">; selected: string | null }) {
	const { plan, working, problem, ticked } = pick;
	return (
		<>
			<h3 className="orchestration-group-title">
				{LANDING_TEXT.plannedOrder}
				{plan !== null && <span className="orchestration-group-count">{describeOrderNote(meeting(plan), plan.order.length)}</span>}
			</h3>
			{working && <p className="crew-plan-note" role="status">{LANDING_TEXT.planning}</p>}
			{ticked.length === 0 && <p className="crew-plan-note">{LANDING_TEXT.nothingPicked}</p>}
			{problem !== null && <p className="crew-plan-problem" role="alert">{problem}</p>}
			{plan !== null && (
				<>
					<ol className="landing-order" style={{ gridTemplateRows: `repeat(${Math.max(1, Math.ceil(plan.order.length / 2))}, auto)` }}>
						{plan.order.map((branch, at) => (
							<li key={branch} className={selected === branch ? "selected" : undefined}>
								<span className="crew-plan-number">{at + 1}</span>
								<span>{branch}</span>
							</li>
						))}
					</ol>
					<h4 className="crew-plan-heading">{`${LANDING_TEXT.conflictsTitle}: ${plan.conflicts.length}`}</h4>
					<ul className="landing-plain">
						{plan.conflicts.map(conflict => <li key={`${conflict.branch} ${conflict.with}`} className="crew-plan-note">{conflict.branch} with {conflict.with ?? "main"}: {conflict.files.join(", ")}</li>)}
						{plan.setAside.map(({ branch, reason }) => <li key={branch} className="crew-plan-note">Set aside {branch}: {describeSetAside(reason)}</li>)}
					</ul>
				</>
			)}
		</>
	);
}

function PlanPanel({ pick, selection, onStart, starting }: { pick: Pick<PickState, "plan" | "working" | "problem" | "check" | "type" | "ticked">; selection: Selection; onStart: () => void; starting: boolean }) {
	const id = useId();
	const { plan, working, check, ticked } = pick;
	const number = plan?.order.length ?? ticked.length;
	return (
		<section className="orchestration-group crew-plan" aria-label={LANDING_TEXT.plan} aria-busy={working}>
			<PlannedOrder pick={pick} selected={selection.selected} />
			<div className="field">
				<label className="field-label" htmlFor={id}>{LANDING_TEXT.checkLabel}</label>
				<input id={id} className="field-input mono" value={check} spellCheck={false} aria-describedby={`${id}-hint`} onChange={event => pick.type(event.target.value)} />
				<span id={`${id}-hint`} className="field-hint">{check.trim() === "" ? LANDING_TEXT.noCheck : LANDING_TEXT.checkHint}</span>
			</div>
			{plan !== null && <pre className="dialog-command" aria-label={LANDING_TEXT.commandLabel}>{plan.command}</pre>}
			<div className="dialog-buttons">
				<button type="button" className="button primary" disabled={plan === null || plan.order.length === 0 || starting} onClick={onStart}>{describeLandButton(number)}</button>
			</div>
		</section>
	);
}

/** The worktrees that cannot take part, each with why and the way to it. */
export function CannotGroup({ rows, selection, onOpen }: { rows: PickState["choices"]["cannot"]; selection: Selection; onOpen: (branch: string) => void }) {
	if (rows.length === 0) return null;
	return (
		<LandingGroup title={LANDING_TEXT.cannot} count={rows.length}>
			<ul className="orchestration-merged-list landing-list">
				{rows.map(row => (
					<li key={row.worktree.id} className="orchestration-queued">
						<span className="orchestration-queued-text">
							<BranchName branch={row.branch} selection={selection} />
							<span className="orchestration-queued-note landing-note">{row.reason}</span>
						</span>
						<button type="button" className="text-button" aria-label={`${LANDING_TEXT.open} ${row.branch}`} onClick={() => onOpen(row.branch)}>{LANDING_TEXT.open}</button>
					</li>
				))}
			</ul>
		</LandingGroup>
	);
}

/** Pick (issue 1538): tick finished worktrees, read the plan, and land them. */
export function LandingPick({ pick, view, unread, selection, onOpen, onProblem }: {
	pick: PickState;
	view: LandingView;
	/** The pull requests are not read yet, so nothing is ticked for the person. */
	unread: boolean;
	selection: Selection;
	onOpen: (branch: string) => void;
	onProblem: (problem: string | null) => void;
}) {
	const [starting, setStarting] = useState(false);
	const palette = useLandingPalette();
	const { choices, ticked } = pick;
	if (choices.finished.length + choices.cannot.length === 0) {
		return (
			<div className="board-quiet" role="status">
				<p className="board-quiet-title">{LANDING_TEXT.emptyTitle}</p>
				<p className="board-quiet-text">{LANDING_TEXT.emptyText}</p>
			</div>
		);
	}
	const start = () => {
		setStarting(true);
		onProblem(null);
		void pick.start().then(refused => {
			setStarting(false);
			onProblem(refused);
		});
	};
	return (
		<div className="landing-columns pick">
			<LandingColumn label={LANDING_TEXT.finished}>
				{unread && <p className="crew-plan-note">{LANDING_TEXT.unread}</p>}
				{view === "cards"
					? <LandingGrid label={LANDING_TEXT.finished} summary={describePickSquares(pick)} squares={pickSquares(pick)} selection={selection} onToggle={pick.toggle} />
					: (
						<LandingGroup title={LANDING_TEXT.finished} count={choices.finished.length}>
							<ul className="orchestration-merged-list landing-list">
								{pickSquares(pick).map((square, at) => (
									<Row key={square.branch} row={choices.finished[at]!} ticked={ticked.includes(square.branch)} tone={toneStyle(palette, toneOf(square))} selection={selection} onToggle={() => pick.toggle(square.branch)} />
								))}
							</ul>
						</LandingGroup>
					)}
				<CannotGroup rows={choices.cannot} selection={selection} onOpen={onOpen} />
			</LandingColumn>
			<LandingColumn label={LANDING_TEXT.plan}>
				<PlanPanel pick={pick} selection={selection} onStart={start} starting={starting} />
			</LandingColumn>
		</div>
	);
}
