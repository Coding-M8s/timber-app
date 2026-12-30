import { type KeyboardEvent, useState } from "react";
import { LANDING_TEXT } from "../landing-format";
import { type BranchKind, type BranchState, type Card, KINDS, type LegendEntry, describeSquare, inWords, legendOf, legendWords } from "../landing-states";
import { KindGlyph, KindWord, type Selection } from "./LandingBits";

/** How many squares a row holds, in a step's card and in the one grid, as Landing.css draws them. */
export const SQUARES_PER_ROW = { card: 5, grid: 10 } as const;

/** Where the arrow keys lead from square `at` of `count` with `perRow` in a row, or null for another key. */
export function squareAfterKey(at: number, count: number, key: string, perRow: number): number | null {
	const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -perRow, ArrowDown: perRow };
	if (key === "Home") return 0;
	if (key === "End") return count - 1;
	const by = step[key];
	if (by === undefined) return null;
	const next = at + by;
	return next < 0 || next >= count ? at : next;
}

const squareClass = ({ kind, ring }: LegendEntry, selected = false) => `landing-square is-${kind}${ring === null ? "" : " ring"}${selected ? " selected" : ""}`;

/** Squares side by side: one tab stop, and the arrow keys among them. */
function Squares({ label, shape, squares, selection, onToggle, onPoint }: {
	label: string;
	shape: keyof typeof SQUARES_PER_ROW;
	squares: readonly BranchState[];
	selection: Selection;
	/** Makes each square a checkbox that ticks and unticks its branch, as on Pick. */
	onToggle?: ((branch: string) => void) | undefined;
	onPoint: (at: number | null) => void;
}) {
	const [stop, setStop] = useState(0);
	const tabStop = Math.min(stop, squares.length - 1);
	const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
		const next = squareAfterKey(tabStop, squares.length, event.key, SQUARES_PER_ROW[shape]);
		if (next === null) return;
		event.preventDefault();
		(event.currentTarget.children[next] as HTMLElement).focus();
	};
	return (
		<div className={shape === "grid" ? "landing-squares grid" : "landing-squares"} role="group" aria-label={label} onKeyDown={onKey} onPointerLeave={() => onPoint(null)}>
			{squares.map((branch, at) => (
				<button
					key={branch.branch}
					type="button"
					className={squareClass(branch, selection.selected === branch.branch)}
					tabIndex={at === tabStop ? 0 : -1}
					aria-label={describeSquare(branch)}
					{...(onToggle ? { role: "checkbox", "aria-checked": branch.kind === "ticked", "aria-disabled": branch.kind === "cannot" } : { "aria-pressed": selection.selected === branch.branch })}
					onFocus={() => {
						setStop(at);
						onPoint(at);
					}}
					onBlur={() => onPoint(null)}
					onPointerEnter={() => onPoint(at)}
					onClick={() => {
						if (branch.kind !== "cannot") onToggle?.(branch.branch);
						selection.select(branch.branch);
					}}
				>
					<span>{branch.number}</span>
					<KindGlyph kind={branch.kind} />
				</button>
			))}
		</div>
	);
}

interface Pointed {
	card: string;
	at: number;
}

/** The square the line under the cards tells: the one pointed at, or the chosen branch in the current step. */
function toldOf(cards: readonly Card[], pointed: Pointed | null, selected: string | null): BranchState | undefined {
	const hot = pointed === null ? undefined : cards.find(card => card.id === pointed.card)?.squares?.[pointed.at];
	if (hot !== undefined) return hot;
	const holding = (card: Card) => card.squares?.some(branch => branch.branch === selected) === true;
	const from = cards.find(card => card.at === "now" && holding(card)) ?? cards.filter(card => card.at === "done" && holding(card)).at(-1);
	return from?.squares?.find(branch => branch.branch === selected);
}

/** The kind whose glyph and color a card's heading takes. */
function cardKind({ at, mark }: Card): BranchKind {
	if (at === "later") return "waiting";
	if (mark !== "") return mark === "error" ? "fails" : "aside";
	return at === "now" ? "testing" : "landed";
}

/** The line that tells one square: its branch, state and reason. */
function Told({ branch }: { branch: BranchState | undefined }) {
	return (
		<p className="landing-line">
			{branch === undefined
				? <span className="crew-plan-note">{LANDING_TEXT.lineHint}</span>
				: (
					<>
						<strong>{branch.number === null ? "" : `${branch.number}. `}{branch.branch}</strong>
						<KindWord branch={{ ...branch, words: inWords(branch) }} />
						<span className="crew-plan-note">{branch.note}</span>
					</>
				)}
		</p>
	);
}

function Legend({ entries }: { entries: readonly LegendEntry[] }) {
	return (
		<ul className="landing-legend" aria-label={LANDING_TEXT.legendLabel}>
			{entries.map(entry => (
				<li key={legendWords(entry)}>
					<span className={squareClass(entry)} aria-hidden="true"><span /><KindGlyph kind={entry.kind} /></span>
					{legendWords(entry)}
				</li>
			))}
		</ul>
	);
}

/**
 * Cards while a landing runs (issue 1538): a card a step, as each shows another
 * moment, and in it a numbered square a branch. Every state has its own glyph
 * or outline besides its color, and the legend says each in words.
 */
export function LandingCards({ cards, legend, selection }: { cards: readonly Card[]; legend: readonly LegendEntry[]; selection: Selection }) {
	const [pointed, setPointed] = useState<Pointed | null>(null);
	return (
		<div className="landing-flow">
			<ol className="landing-cards" aria-label={LANDING_TEXT.cardsLabel}>
				{cards.map(card => (
					<li key={card.id} className={`crew-plan-row landing-card ${card.at}`} data-step={card.id} aria-current={card.at === "now" ? "step" : undefined}>
						<h4 className="crew-plan-heading">
							<span className={`status-${KINDS[cardKind(card)].glyph}`}>
								<KindGlyph kind={cardKind(card)} />
							</span>
							<span>{card.title}</span>
						</h4>
						<p className="crew-plan-note">{card.count}</p>
						{card.squares === null
							? <p className="landing-pull">{card.pull}</p>
							: <Squares label={card.title} shape="card" squares={card.squares} selection={selection} onPoint={at => setPointed(at === null ? null : { card: card.id, at })} />}
					</li>
				))}
			</ol>
			<Told branch={toldOf(cards, pointed, selection.selected)} />
			<Legend entries={legend} />
		</div>
	);
}

/** Cards where nothing runs (issue 1538): each branch once, in one state, under one line that sums them up. The legend has the states shown. */
export function LandingGrid({ label, summary, squares, selection, onToggle }: {
	label: string;
	summary: string;
	squares: readonly BranchState[];
	selection: Selection;
	onToggle?: (branch: string) => void;
}) {
	const [pointed, setPointed] = useState<number | null>(null);
	const told = (pointed === null ? undefined : squares[pointed]) ?? squares.find(({ branch }) => branch === selection.selected);
	return (
		<div className="landing-flow">
			<p className="landing-sum">{summary}</p>
			<Squares label={label} shape="grid" squares={squares} selection={selection} onToggle={onToggle} onPoint={setPointed} />
			<Told branch={told} />
			<Legend entries={legendOf(squares)} />
		</div>
	);
}
