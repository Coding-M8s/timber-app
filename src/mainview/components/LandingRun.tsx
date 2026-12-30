import { useEffect, useRef } from "react";
import type { Landing, LandingConflict, LandingStep } from "../../shared/landing";
import type { LandingView } from "../../shared/preferences";
import { LANDING_TEXT, describeTook, stepTook } from "../landing-format";
import { branchStates, describeHeading, describeRun, stepCards, toneOf } from "../landing-states";
import { BranchName, KindWord, LandingColumn, LandingGroup, type Selection } from "./LandingBits";
import { LandingCards } from "./LandingCards";
import { toneStyle, useLandingPalette } from "./use-landing-palette";
import { useNow } from "./use-now";

const time = (at: string) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

/** A command of several lines, as a pull request's is, as its first line. */
const firstLine = (command: string) => command.includes("\n") ? `${command.slice(0, command.indexOf("\n"))} \u2026` : command;

/** The nearest ancestor that scrolls up and down. */
function scrollerOf(element: Element): HTMLElement | null {
	for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
		const overflow = parent.ownerDocument.defaultView?.getComputedStyle(parent).overflowY;
		if (overflow === "auto" || overflow === "scroll") return parent;
	}
	return null;
}

/** Whether any of `item` shows in `scroller`, or starts within 4 px under its end. */
function inView(item: Element, scroller: Element): boolean {
	const [shown, box] = [item.getBoundingClientRect(), scroller.getBoundingClientRect()];
	return shown.bottom <= box.bottom + 4 && shown.bottom > box.top;
}

/**
 * Keeps the newest step in view of `scroller` while it is followed, and answers what stops listening. A column of
 * the screen starts at the newest step. A narrow window's one scroller starts at the top, so there the newest is
 * followed once it is seen.
 */
function follow(element: Element, scroller: Element, following: { current: boolean | null }): () => void {
	const shows = () => element.lastElementChild !== null && inView(element.lastElementChild, scroller);
	following.current ??= scroller.classList.contains("landing-column") || shows();
	if (following.current) element.lastElementChild?.scrollIntoView({ block: "nearest" });
	const heard = () => {
		following.current = shows();
	};
	scroller.addEventListener("scroll", heard, { passive: true });
	return () => scroller.removeEventListener("scroll", heard);
}

/**
 * The steps, each with the command it ran. The list does not scroll by itself:
 * the column around it does, and the newest step is kept in view there unless
 * the person scrolled away. With `short`, under a command already shown whole,
 * only its first line, and nothing is followed.
 */
export function LandingSteps({ steps, short = false }: { steps: readonly LandingStep[]; short?: boolean }) {
	const list = useRef<HTMLOListElement>(null);
	const following = useRef<boolean | null>(null);
	// Only the last step can be running; an older record's earlier steps have no time to show.
	const last = steps.at(-1);
	const running = last !== undefined && last.took === undefined;
	const now = useNow(running);
	useEffect(() => {
		const element = list.current;
		const scroller = element === null || short ? null : scrollerOf(element);
		return element === null || scroller === null ? undefined : follow(element, scroller, following);
	}, [steps.length, short]);
	return (
		<ol ref={list} className="landing-steps" aria-label={LANDING_TEXT.steps}>
			{steps.map((step, at) => (
				<li key={at}>
					<time dateTime={step.at}>{time(step.at)}</time>
					<span>{step.text}</span>
					<span className="landing-took">{step.took === undefined && at !== steps.length - 1 ? "" : describeTook(stepTook(step, now))}</span>
					{step.command !== undefined && <code className="crew-plan-command">{short ? firstLine(step.command) : step.command}</code>}
				</li>
			))}
		</ol>
	);
}

const ACTIVE = new Set(["combining", "testing", "passes", "fails"]);

function BranchRows({ landing, picked, selection }: { landing: Landing; picked: readonly string[]; selection: Selection }) {
	const palette = useLandingPalette();
	const branches = branchStates(landing, { picked });
	const list = useRef<HTMLOListElement>(null);
	const combining = landing.now?.kind === "combining" ? landing.now.branch : null;
	// The branch being combined is brought into view as it changes.
	useEffect(() => {
		if (combining !== null) list.current?.querySelector(".now")?.scrollIntoView({ block: "nearest" });
	}, [combining]);
	return (
		<LandingGroup title={describeHeading(landing)} count={landing.order.length === 0 ? branches.length : undefined}>
			<ol ref={list} className="orchestration-merged-list landing-list">
				{branches.map(branch => {
					const marked = branch.kind === "left" ? "left-out" : ACTIVE.has(branch.kind) ? "now" : "";
					return (
						<li key={branch.branch} className={`orchestration-merged ${marked}${selection.selected === branch.branch ? " selected" : ""}`} style={toneStyle(palette, toneOf(branch))}>
							<span className="crew-plan-number">{branch.number}</span>
							<BranchName branch={branch.branch} selection={selection} />
							<span className="landing-spacer" />
							<KindWord branch={branch} />
							{branch.note !== "" && <span className="orchestration-queued-note">{branch.note}</span>}
						</li>
					);
				})}
			</ol>
		</LandingGroup>
	);
}

function PlanningConflicts({ conflicts }: { conflicts: readonly LandingConflict[] }) {
	return (
		<LandingGroup title={LANDING_TEXT.conflictsTitle} count={conflicts.length}>
			<ul className="orchestration-merged-list">
				{conflicts.map(conflict => (
					<li key={`${conflict.branch} ${conflict.with}`} className="orchestration-queued">
						<span className="orchestration-queued-text">
							<span className="orchestration-merged-key">{conflict.branch}</span>
							<span className="orchestration-queued-note">with {conflict.with ?? "main"}, in {conflict.files.join(", ")}</span>
						</span>
					</li>
				))}
			</ul>
		</LandingGroup>
	);
}

/** Run (issue 1538): each branch in order with its state, the steps, and what the last failed check printed. */
export function LandingRun({ landing, view, started, selection }: {
	landing: Landing;
	view: LandingView;
	/** What the start was asked with, which the landing does not say while it plans. */
	started: { conflicts: LandingConflict[]; branches: string[] } | undefined;
	selection: Selection;
}) {
	const picked = started?.branches ?? [];
	const conflicts = landing.phase === "planning" && started !== undefined && started.conflicts.length > 0 ? <PlanningConflicts conflicts={started.conflicts} /> : null;
	const steps = <LandingGroup title={LANDING_TEXT.steps}><LandingSteps steps={landing.steps} /></LandingGroup>;
	const output = landing.output === null ? null : (
		<LandingGroup title={LANDING_TEXT.output}>
			<div className="failure"><pre className="failure-output landing-output" tabIndex={0}>{landing.output}</pre></div>
		</LandingGroup>
	);
	if (view === "cards") {
		return (
			<div className="landing-over">
				<LandingColumn label="Branches">
					<LandingCards cards={stepCards(landing, { picked, plan: started ?? null })} squares={branchStates(landing, { picked })} summary={describeRun(landing)} selection={selection} />
				</LandingColumn>
				<div className="landing-columns">
					<LandingColumn label={LANDING_TEXT.steps}>{steps}</LandingColumn>
					<LandingColumn label="Output">{conflicts}{output}</LandingColumn>
				</div>
			</div>
		);
	}
	return (
		<div className="landing-columns">
			<LandingColumn label="Branches"><BranchRows landing={landing} picked={picked} selection={selection} /></LandingColumn>
			<LandingColumn label={LANDING_TEXT.steps}>{conflicts}{steps}{output}</LandingColumn>
		</div>
	);
}
