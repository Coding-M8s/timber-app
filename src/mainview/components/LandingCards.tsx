import { type KeyboardEvent, type ReactNode, useState } from "react";
import type { LandingTone } from "../../shared/landing-colors";
import { LANDING_TEXT } from "../landing-format";
import { type BranchKind, type BranchState, type Card, TONES, describeSquare, inWords, legendOf, toneOf } from "../landing-states";
import { KindGlyph, type Selection } from "./LandingBits";
import { StatusGlyph } from "./StatusGlyph";
import { type LandingPalette, toneStyle, useLandingPalette } from "./use-landing-palette";

/** Where the arrow keys lead from tile `at` of `count` with `perRow` in a row, or null for another key. */
export function squareAfterKey(at: number, count: number, key: string, perRow: number): number | null {
	const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -perRow, ArrowDown: perRow };
	if (key === "Home") return 0;
	if (key === "End") return count - 1;
	const by = step[key];
	if (by === undefined) return null;
	const next = at + by;
	return next < 0 || next >= count ? at : next;
}

/** The tones whose mark is the status glyph of a kind. */
const GLYPHS: Partial<Record<LandingTone, BranchKind>> = { waiting: "waiting", unticked: "unticked", ticked: "ticked", meets: "ticked", combining: "combining", landed: "landed", fails: "fails", refused: "aside" };

const line = (size: number, shapes: ReactNode) => (
	<svg aria-hidden="true" viewBox={`0 0 ${size} ${size}`} fill="none" stroke="currentColor" strokeWidth={size === 16 ? 1.6 : 1.2} strokeLinecap="round" strokeLinejoin="round">{shapes}</svg>
);

/** The marks of the other tones, so no two tones share one. */
const DRAWN: Partial<Record<LandingTone, ReactNode>> = {
	cannot: <StatusGlyph status={{ kind: "crashed", exitCode: null, signal: null }} />,
	solved: line(16, <><circle cx="4" cy="3.5" r="1.6" /><circle cx="4" cy="12.5" r="1.6" /><path d="M4 5.1v5.8" /><circle cx="12" cy="8.5" r="1.6" /><path d="M4.6 5a5 5 0 0 0 5.8 3.5" /></>),
	testing: line(16, <path d="M6.5 2.5h3M7 2.5v4L3.2 12a1 1 0 0 0 .8 1.5h8a1 1 0 0 0 .8-1.5L9 6.5v-4M5 10h6" />),
	passes: line(16, <><circle cx="8" cy="8" r="6.2" /><path d="M5.2 8.2l1.9 1.9 3.6-4" /></>),
	left: line(16, <path d="M3 8h10" />),
	breaks: line(16, <><rect x="5" y="5" width="6" height="8" rx="3" /><path d="M6 5.5 5 3.5M10 5.5l1-2M2.5 8.5H5M11 8.5h2.5M3 12l2-1M13 12l-2-1M8 7v6" /></>),
	needs: line(10, (
		<>
			<circle cx="2.5" cy="2" r="1.2" fill="currentColor" strokeWidth="0" />
			<path d="M2.5 3.2V7.5a1 1 0 0 0 1 1H6M2.5 5h3.5" />
			<circle cx="7.6" cy="5" r="1.2" fill="currentColor" strokeWidth="0" />
			<circle cx="7.6" cy="8.5" r="1.2" fill="currentColor" strokeWidth="0" />
		</>
	)),
	aside: line(16, <path d="M3 8h7M7.5 5l3 3-3 3M13 3v10" />),
};

/** A tone's mark. With `box`, where a press ticks, a tick box: outlined, filled for a conflict, or empty. */
export function ToneMark({ tone, box = false }: { tone: LandingTone; box?: boolean }) {
	const kind = GLYPHS[tone];
	const glyph = kind === undefined ? DRAWN[tone] : <KindGlyph kind={kind} />;
	if (!box) return <span className="landing-mark" aria-hidden="true">{glyph}</span>;
	return (
		<span className={`landing-mark landing-tick-box${tone === "meets" ? " filled" : ""}`} aria-hidden="true">
			{tone === "unticked" ? null : <KindGlyph kind="ticked" />}
		</span>
	);
}

const numbered = ({ number, branch }: BranchState) => `${number === null ? "" : `${number}. `}${branch}`;

interface PanelProps {
	label: string;
	/** The line under the legend while no branch is pointed at or chosen. */
	summary: string;
	squares: readonly BranchState[];
	selection: Selection;
	/** Makes each tile a checkbox that ticks and unticks its branch, as on Pick. */
	onToggle?: ((branch: string) => void) | undefined;
}

/** The tiles, one a branch: one tab stop, and the arrow keys among them. Under them the counts and one line. */
function Panel({ palette, label, summary, squares, selection, onToggle }: PanelProps & { palette: LandingPalette }) {
	const [stop, setStop] = useState(0);
	const [pointed, setPointed] = useState<string | null>(null);
	const tabStop = Math.min(stop, squares.length - 1);
	const box = onToggle !== undefined;
	const find = (name: string | null) => squares.find(({ branch }) => branch === name);
	const told = find(pointed) ?? find(selection.selected);
	const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
		const tiles = [...event.currentTarget.children] as HTMLElement[];
		const perRow = tiles.filter(tile => tile.offsetTop === tiles[0]!.offsetTop).length;
		const next = squareAfterKey(tabStop, tiles.length, event.key, perRow);
		if (next === null) return;
		event.preventDefault();
		tiles[next]!.focus();
	};
	return (
		<div className="landing-panel">
			<div className="landing-board" role="group" aria-label={label} onKeyDown={onKey} onPointerLeave={() => setPointed(null)}>
				{squares.map((state, at) => {
					const tone = toneOf(state);
					const chosen = selection.selected === state.branch;
					return (
						<button
							key={state.branch}
							type="button"
							className={`landing-tile is-${tone}${chosen ? " selected" : ""}`}
							style={toneStyle(palette, tone)}
							title={state.branch}
							tabIndex={at === tabStop ? 0 : -1}
							aria-label={describeSquare(state)}
							{...(box ? { role: "checkbox", "aria-checked": state.kind === "ticked" } : { "aria-pressed": chosen })}
							onFocus={() => {
								setStop(at);
								setPointed(state.branch);
							}}
							onBlur={() => setPointed(null)}
							onPointerEnter={() => setPointed(state.branch)}
							onClick={() => {
								onToggle?.(state.branch);
								selection.select(state.branch);
							}}
						>
							<span className="landing-no">{state.number}</span>
							<span className="landing-state"><ToneMark tone={tone} box={box} /><span>{TONES[tone].short}</span></span>
							<span className="landing-branch">{state.branch}</span>
							<span className="landing-detail">{state.detail}</span>
						</button>
					);
				})}
			</div>
			<ul className="landing-legend" aria-label={LANDING_TEXT.legendLabel}>
				{legendOf(squares).map(({ tone, words }) => <li key={tone} style={toneStyle(palette, tone)}><ToneMark tone={tone} box={box} />{words}</li>)}
			</ul>
			<p className="landing-line">
				{told === undefined
					? summary
					: (
						<>
							<strong>{numbered(told)}</strong>
							<span className="landing-state" style={toneStyle(palette, toneOf(told))}><ToneMark tone={toneOf(told)} box={box} /><span>{inWords(told)}</span></span>
							{told.note}
						</>
					)}
			</p>
		</div>
	);
}

/** The tone a step's line and mark take; a later step takes none. */
function stepTone({ at, mark }: Card): LandingTone | null {
	if (mark === "error") return "fails";
	if (at === "later") return null;
	if (at === "done") return "landed";
	return mark === "needs-you" ? "meets" : "combining";
}

function stepGlyph({ at, mark }: Card): BranchKind {
	if (at === "later") return "waiting";
	if (mark !== "") return mark === "error" ? "fails" : "aside";
	return at === "now" ? "combining" : "landed";
}

/** The steps of the run in one slim row. */
function Rail({ cards, palette }: { cards: readonly Card[]; palette: LandingPalette }) {
	return (
		<ol className="landing-rail" aria-label={LANDING_TEXT.cardsLabel}>
			{cards.map(card => {
				const tone = stepTone(card);
				const failed = card.mark === "error" ? " failed" : "";
				const asks = card.at === "now" && card.mark === "needs-you" ? " asks" : "";
				return (
					<li key={card.id} className={`${card.at}${failed}${asks}`} style={tone === null ? undefined : toneStyle(palette, tone)} data-step={card.id} aria-current={card.at === "now" ? "step" : undefined}>
						<strong><span className="landing-mark"><KindGlyph kind={stepGlyph(card)} /></span><span>{card.title}</span></strong>
						<span>{card.count}</span>
					</li>
				);
			})}
		</ol>
	);
}

/**
 * Cards while a landing runs (issues 1538 and 1558): the steps in a row, and
 * under them each branch once. Every state has its own mark besides its color,
 * and the legend says each in words.
 */
export function LandingCards({ cards, ...panel }: Omit<PanelProps, "label" | "onToggle"> & { cards: readonly Card[] }) {
	const palette = useLandingPalette();
	return (
		<div className="landing-flow">
			<Rail cards={cards} palette={palette} />
			<Panel palette={palette} label={LANDING_TEXT.finished} {...panel} />
		</div>
	);
}

/** Cards where nothing runs (issue 1538): the same tiles, without the steps. */
export function LandingGrid(props: PanelProps) {
	const palette = useLandingPalette();
	return (
		<div className="landing-flow">
			<Panel palette={palette} {...props} />
		</div>
	);
}
