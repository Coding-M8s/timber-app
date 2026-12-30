import { useEffect, useMemo, useState } from "react";
import type { Landing, LandingMergeAnswer, LandingMergeSide } from "../../shared/landing";
import { messageOf } from "../../shared/error-message";
import type { PhoneEngine } from "../../shared/phone/methods";
import { fileLines } from "../../mainview/diff-unchanged";
import { LANDING_TEXT, describeMergeSide } from "../../mainview/landing-format";
import { openedAfterTap } from "../diff-fold";
import { LANDING_PHONE_TEXT, MERGE_SIDES, MERGE_SIDE_LABELS, type MergeSideName } from "../landing";
import { resolvedFiles } from "../../mainview/landing-states";
import type { UnchangedLines } from "../use-unchanged-lines";
import { DiffPane } from "./DiffPane";
import { ScreenHeader, type Status } from "./parts";

export interface LandingConflictScreenProps {
	/** Null while there is no engine, or no connection: what was read stays. */
	engine: PhoneEngine | null;
	repository: string;
	id: string;
	branch: string;
	path: string;
	/** The landing as it was last told, for the file's rules. */
	landing: Landing | null | undefined;
	status: Status;
	onBack: () => void;
}

/** Both sides and the result, read on opening and again on a new connection. */
function useMerge({ engine, repository, id, branch, path }: LandingConflictScreenProps): LandingMergeAnswer | null {
	const [answer, setAnswer] = useState<LandingMergeAnswer | null>(null);
	useEffect(() => {
		if (engine === null) return;
		let stale = false;
		void engine.readLandingMerge({ repository, id, branch, path })
			.catch((error: unknown): LandingMergeAnswer => ({ outcome: "failed", message: messageOf(error) }))
			// A read that failed keeps what was read before.
			.then(next => void (stale || setAnswer(before => next.outcome === "failed" && before?.outcome === "read" ? before : next)));
		return () => {
			stale = true;
		};
	}, [engine, repository, id, branch, path]);
	return answer;
}

/** One side's diff on the phone's diff pane, its unchanged lines taken from the side's own text. */
function Side({ path, side }: { path: string; side: LandingMergeSide }) {
	const [opened, setOpened] = useState<Readonly<Record<number, number>>>({});
	const lines = useMemo(() => side.text === null ? null : fileLines(side.text), [side.text]);
	if (side.diff.kind !== "text") return <p className="note">{side.diff.kind === "unchanged" ? LANDING_TEXT.removedSide : LANDING_TEXT.noMergeText}</p>;
	const { sections } = side.diff;
	const unchanged: UnchangedLines = {
		lines, opened, reading: null, problem: null,
		open: gap => setOpened(before => openedAfterTap(sections[0]!, gap.id, before, lines!.length)),
	};
	return <DiffPane path={path} sections={sections} foldable={lines !== null} unchanged={unchanged} />;
}

/** One file the merge decided (issue 1549): Ours, Theirs, or the Result, and the rule. Read only. */
export function LandingConflictScreen(props: LandingConflictScreenProps) {
	const { branch, path, landing, status, onBack } = props;
	const [chosen, setChosen] = useState<MergeSideName>("result");
	const answer = useMerge(props);
	const rules = landing?.id === props.id ? resolvedFiles(landing).find(each => each.branch === branch && each.file.path === path)?.file.rules ?? [] : [];
	const side = answer?.outcome === "read" ? answer[chosen] : null;
	const counts = side === null ? "" : ` \u00b7 +${side.added} \u2212${side.removed}`;
	return (
		<main className="screen phone-landing" data-screen="landing-conflict">
			<ScreenHeader title={path} detail={`Read-only${counts}`} status={status} back="Back to Mass-merge" onBack={onBack} />
			<div className="landing-head">
				<div className="compare-choices" role="group" aria-label="Side">
					{MERGE_SIDES.map(each => <button key={each} type="button" className="compare-choice" data-side={each} aria-pressed={chosen === each} onClick={() => setChosen(each)}>{MERGE_SIDE_LABELS[each]}</button>)}
				</div>
				{answer?.outcome === "read" && <p className="landing-summary">{describeMergeSide(chosen, branch, answer.oursFrom)}</p>}
				{rules.map(rule => <p key={rule} className="landing-limit">{LANDING_PHONE_TEXT.rules}{rule}</p>)}
			</div>
			{answer === null && <p className="note" role="status">{LANDING_TEXT.readingMerge}</p>}
			{answer?.outcome === "failed" && <p className="repository-problem" role="alert">{answer.message}</p>}
			{side !== null && <Side key={chosen} path={path} side={side} />}
		</main>
	);
}
