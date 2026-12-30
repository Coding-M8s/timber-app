import type { ReactNode } from "react";
import type { Landing } from "../../shared/landing";
import type { ShownStatus } from "../../shared/session-status";
import { LANDING_TEXT } from "../landing-format";
import { type BranchKind, type BranchState, KINDS, phaseMarks, toneOf } from "../landing-states";
import { StatusGlyph } from "./StatusGlyph";
import { toneStyle, useLandingPalette } from "./use-landing-palette";

/** What every view of the screen is given: the branch the person chose, and the way to choose one. */
export interface Selection {
	selected: string | null;
	select: (branch: string) => void;
}

export function KindGlyph({ kind }: { kind: BranchKind }) {
	const glyph = KINDS[kind].glyph;
	const status: ShownStatus = glyph === "working" ? { kind: glyph, progress: null } : glyph === "needs-you" ? { kind: glyph, reason: null } : { kind: glyph };
	return <StatusGlyph status={status} />;
}

/** A branch's state as glyph and words, colored as a session's status is. */
export function KindWord({ branch }: { branch: Pick<BranchState, "kind"> }) {
	return (
		<span className={`screen-tile-status status-${KINDS[branch.kind].glyph}`}>
			<KindGlyph kind={branch.kind} />
			{KINDS[branch.kind].word}
		</span>
	);
}

/** A group with the Orchestration board's heading and count. */
export function LandingGroup({ title, count, children }: { title: string; count?: number | string | undefined; children: ReactNode }) {
	return (
		<section className="orchestration-group" aria-label={title}>
			<h3 className="orchestration-group-title">
				{title}
				{count !== undefined && <span className="orchestration-group-count">{count}</span>}
			</h3>
			{children}
		</section>
	);
}

/** A branch's name, which chooses it in List and Cards alike. */
export function BranchName({ branch, selection }: { branch: string; selection: Selection }) {
	return (
		<button type="button" className="orchestration-merged-key landing-name" aria-pressed={selection.selected === branch} onClick={() => selection.select(branch)}>
			{branch}
		</button>
	);
}

/** A column of the screen, which scrolls by itself. */
export function LandingColumn({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
	return <div className={`landing-column ${className}`.trim()} tabIndex={0} role="group" aria-label={label}>{children}</div>;
}

/** The set-aside branches, each with why and the way to its worktree. */
export function AsideList({ branches, selection, onOpen }: { branches: readonly BranchState[]; selection: Selection; onOpen: (branch: string) => void }) {
	const palette = useLandingPalette();
	return (
		<ul className="orchestration-merged-list landing-list">
			{branches.map(branch => (
				<li key={branch.branch} className={selection.selected === branch.branch ? "orchestration-queued selected" : "orchestration-queued"} style={toneStyle(palette, toneOf(branch))}>
					<span className="orchestration-queued-text">
						<BranchName branch={branch.branch} selection={selection} />
						<span className="orchestration-queued-note landing-note">{branch.note}</span>
					</span>
					<button type="button" className="text-button" aria-label={`${LANDING_TEXT.open} ${branch.branch}`} onClick={() => onOpen(branch.branch)}>{LANDING_TEXT.open}</button>
				</li>
			))}
		</ul>
	);
}

/** The phases line, in the window's header and on the phone's (issue 1549). Cards leaves it out: its rail says it. */
export function Phases({ landing }: { landing: Landing }) {
	return (
		<ol className="landing-phases">
			{phaseMarks(landing).map(mark => (
				<li key={mark.phase} aria-current={mark.current ? "step" : undefined}>
					<span className={`status-${mark.glyph}`}>
						<StatusGlyph status={mark.glyph === "working" ? { kind: "working", progress: null } : { kind: mark.glyph }} />
					</span>
					{mark.label}
					{mark.glyph === "done" && <span className="visually-hidden"> done</span>}
				</li>
			))}
		</ol>
	);
}
