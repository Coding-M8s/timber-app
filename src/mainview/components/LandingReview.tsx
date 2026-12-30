import { useEffect, useState } from "react";
import type { Landing, LandingMergeAnswer, MergedFile } from "../../shared/landing";
import type { LandingView } from "../../shared/preferences";
import { LANDING_TEXT } from "../landing-format";
import { describeEnded, endedStates } from "../landing-states";
import { useStore } from "../store/react";
import { LandingColumn, type Selection } from "./LandingBits";
import { LandingGrid } from "./LandingCards";
import { LandingDiff } from "./LandingDiff";
import { LandedList, SetAsideGroup } from "./LandingLists";
import { ModeSwitch } from "./worktree-modes/ModeSwitch";

/** More than this and the segmented control would not fit, so a list takes its place. */
const SWITCH_MOST = 4;

interface Resolved {
	branch: string;
	file: MergedFile;
}

/** The files the merge decided, in the order their branches landed. */
export const resolvedFiles = (landing: Pick<Landing, "landed">): Resolved[] =>
	landing.landed.flatMap(entry => entry.merged.map(file => ({ branch: entry.branch, file })));

/** A file's name on its choice, with the branch where two files share the name. */
export function resolvedLabels(files: readonly Resolved[]): string[] {
	const names = files.map(({ file }) => file.path.slice(file.path.lastIndexOf("/") + 1));
	return names.map((name, at) => names.indexOf(name) === names.lastIndexOf(name) ? name : `${name} (${files[at]!.branch})`);
}

/** Both sides and the result of one conflict, read from Git as it is chosen. */
function Sides({ repository, id, resolved }: { repository: string; id: string; resolved: Resolved }) {
	const store = useStore();
	const { branch, file: { path } } = resolved;
	const [answer, setAnswer] = useState<LandingMergeAnswer | null>(null);
	useEffect(() => {
		let stale = false;
		void store.readLandingMerge({ repository, id, branch, path }).then(next => {
			if (!stale) setAnswer(next);
		});
		return () => {
			stale = true;
		};
	}, [store, repository, id, branch, path]);
	if (answer === null) return <p className="crew-plan-note" role="status">{LANDING_TEXT.readingMerge}</p>;
	if (answer.outcome === "failed") return <p className="crew-plan-problem" role="alert">{answer.message}</p>;
	return (
		<>
			<LandingDiff title={`Ours, already in the mass-merge: ${answer.oursFrom.join(", ") || "main"}`} path={path} side={answer.ours} />
			<LandingDiff title={`Theirs: ${branch}`} path={path} side={answer.theirs} />
			<LandingDiff title="Result: what is merged" path={path} side={answer.result} />
		</>
	);
}

function Conflicts({ landing, selection }: { landing: Landing; selection: Selection }) {
	const files = resolvedFiles(landing);
	const [chosen, setChosen] = useState(() => Math.max(0, files.findIndex(({ branch }) => branch === selection.selected)));
	const resolved = files[Math.min(chosen, files.length - 1)];
	// A branch chosen on the left shows its first conflict.
	useEffect(() => {
		const index = files.findIndex(({ branch }) => branch === selection.selected);
		if (index >= 0 && resolved !== undefined && resolved.branch !== selection.selected) setChosen(index);
	}, [selection.selected]);
	if (resolved === undefined) return <p className="crew-plan-note">{LANDING_TEXT.noneResolved}</p>;
	const labels = resolvedLabels(files);
	const at = files.indexOf(resolved);
	const choose = (index: number) => {
		setChosen(index);
		if (selection.selected !== files[index]!.branch) selection.select(files[index]!.branch);
	};
	return (
		<>
			<section className="crew-plan-part">
				<h3 className="orchestration-group-title">
					{LANDING_TEXT.resolved}
					<span className="orchestration-group-count">{files.length}</span>
				</h3>
				<div className="landing-choice">
					{files.length <= SWITCH_MOST
						? <ModeSwitch label={LANDING_TEXT.resolved} labels={labels} selected={at} disabled={false} onSelect={choose} />
						: (
							<select className="field-input" aria-label={LANDING_TEXT.resolved} value={at} onChange={event => choose(Number(event.target.value))}>
								{labels.map((label, index) => <option key={index} value={index}>{label}</option>)}
							</select>
						)}
				</div>
				<p className="crew-plan-goal"><strong>{resolved.file.path}</strong></p>
				{resolved.file.rules.map(rule => <p key={rule} className="crew-plan-note">Rule: {rule}</p>)}
			</section>
			<Sides key={`${resolved.branch}\0${resolved.file.path}`} repository={landing.repository} id={landing.id} resolved={resolved} />
		</>
	);
}

/** Review (issue 1538): what was set aside, what landed, and each conflict the merge decided. */
export function LandingReview({ landing, view, selection, onOpen }: { landing: Landing; view: LandingView; selection: Selection; onOpen: (branch: string) => void }) {
	const aside = <SetAsideGroup landing={landing} selection={selection} onOpen={onOpen} />;
	return (
		<div className={view === "cards" ? "landing-columns review tiles" : "landing-columns review"}>
			<LandingColumn label="Branches">
				{view === "cards"
					? <><LandingGrid label="Branches" summary={`${describeEnded(landing)}.`} squares={endedStates(landing)} selection={selection} />{aside}</>
					: <>{aside}<LandedList landing={landing} title={LANDING_TEXT.landed} selection={selection} /></>}
			</LandingColumn>
			<LandingColumn label={LANDING_TEXT.resolved}>
				<Conflicts landing={landing} selection={selection} />
			</LandingColumn>
		</div>
	);
}
