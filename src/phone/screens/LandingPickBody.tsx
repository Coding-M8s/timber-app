import { useId } from "react";
import type { LandingView } from "../../shared/preferences";
import { LandingGroup, type Selection } from "../../mainview/components/LandingBits";
import { CannotGroup, PlannedOrder, pickSquares } from "../../mainview/components/LandingPick";
import { toneStyle, useLandingPalette } from "../../mainview/components/use-landing-palette";
import { toneOf } from "../../mainview/landing-states";
import { LANDING_TEXT, type PickChoices } from "../../mainview/landing-format";
import type { LandingPlan } from "../../shared/landing";
import { LANDING_PHONE_TEXT } from "../landing";
import { PickSquares } from "./LandingSquares";

export interface PickBodyProps {
	choices: PickChoices;
	ticked: readonly string[];
	/** The plan of exactly the ticked branches, or null while it is worked out. */
	plan: LandingPlan | null;
	working: boolean;
	problem: string | null;
	view: LandingView;
	unread: boolean;
	/** The check as the field shows it, or null on a phone that may not start one. */
	check: string | null;
	onCheck: (check: string) => void;
	selection: Selection;
	onToggle: (branch: string) => void;
	onOpen: (branch: string) => void;
}

/** Pick on the phone (issue 1549): tick finished worktrees, read the plan and the command that will run. */
export function LandingPickBody(props: PickBodyProps) {
	const { choices, ticked, plan, view, check, selection, onToggle, onOpen } = props;
	const id = useId();
	const palette = useLandingPalette();
	if (choices.finished.length + choices.cannot.length === 0) {
		return (
			<div className="landing-quiet" role="status">
				<p>{LANDING_TEXT.emptyTitle}</p>
				<p className="crew-plan-note">{LANDING_TEXT.emptyText}</p>
			</div>
		);
	}
	return (
		<>
			{props.unread && <p className="crew-plan-note">{LANDING_TEXT.unread}</p>}
			{view === "cards"
				? <PickSquares pick={{ choices, ticked: [...ticked], plan }} selection={selection} onToggle={onToggle} />
				: (
					<LandingGroup title={LANDING_TEXT.finished} count={choices.finished.length}>
						<ul className="landing-picks landing-list">
							{pickSquares({ choices, ticked: [...ticked], plan }).map((square, at) => [square, choices.finished[at]!] as const).map(([square, row]) => (
								<li key={row.branch} style={toneStyle(palette, toneOf(square))}>
									<label className="landing-pick" data-pick={row.branch}>
										<input type="checkbox" checked={ticked.includes(row.branch)} onChange={() => onToggle(row.branch)} />
										<span className="landing-pick-words">
											<strong>{row.branch}</strong>
											<span>{row.title}</span>
											<span>{row.words}</span>
										</span>
									</label>
								</li>
							))}
						</ul>
					</LandingGroup>
				)}
			<CannotGroup rows={choices.cannot} selection={selection} onOpen={onOpen} />
			<section className="orchestration-group" aria-label={LANDING_TEXT.plan} aria-busy={props.working}>
				<PlannedOrder pick={{ plan, working: props.working, problem: props.problem, ticked: [...ticked] }} selected={selection.selected} />
			</section>
			{check !== null && (
				<div className="field">
					<label className="field-label" htmlFor={id}>{LANDING_TEXT.checkLabel}</label>
					<input id={id} name="landing-check" value={check} spellCheck={false} autoCapitalize="none" autoCorrect="off" aria-describedby={`${id}-hint`} onChange={event => props.onCheck(event.target.value)} />
					<span id={`${id}-hint`} className="field-hint">{check.trim() === "" ? LANDING_TEXT.noCheck : LANDING_PHONE_TEXT.checkHint}</span>
				</div>
			)}
			{check !== null && plan !== null && (
				<div className="field">
					<span className="field-label">{LANDING_PHONE_TEXT.runsOnDesktop}</span>
					<pre className="landing-phone-command" tabIndex={0} aria-label={LANDING_PHONE_TEXT.runsOnDesktop}>{plan.command}</pre>
				</div>
			)}
		</>
	);
}
