import type { Landing } from "../../shared/landing";
import { LANDING_TEXT, describeConflicts, shortLandingCommit } from "../landing-format";
import { endedStates, toneOf } from "../landing-states";
import { AsideList, BranchName, LandingGroup, type Selection } from "./LandingBits";
import { toneStyle, useLandingPalette } from "./use-landing-palette";

/** The branches on the landing, each with its commit, under the words `title`. States and numbers are those of the squares in Cards. */
export function LandedList({ landing, title, selection }: { landing: Landing; title: string; selection: Selection }) {
	const palette = useLandingPalette();
	return (
		<LandingGroup title={title} count={landing.landed.length}>
			<ol className="orchestration-merged-list landing-list">
				{endedStates(landing).filter(({ kind }) => kind === "landed").map(state => {
					const { branch, number, ring } = state;
					const { commit, merged } = landing.landed.find(entry => entry.branch === branch)!;
					return (
						<li key={branch} className={selection.selected === branch ? "orchestration-merged selected" : "orchestration-merged"} style={toneStyle(palette, toneOf(state))}>
							<span className="crew-plan-number">{number}</span>
							<BranchName branch={branch} selection={selection} />
							<span className="orchestration-merged-title">{ring === null ? "" : `${describeConflicts(merged.length)} solved`}</span>
							<code className="crew-plan-command">{shortLandingCommit(commit)}</code>
						</li>
					);
				})}
			</ol>
		</LandingGroup>
	);
}

export function SetAsideGroup({ landing, selection, onOpen }: { landing: Landing; selection: Selection; onOpen: (branch: string) => void }) {
	const aside = endedStates(landing).filter(branch => branch.kind === "aside");
	if (aside.length === 0) return null;
	return (
		<LandingGroup title={LANDING_TEXT.setAside} count={aside.length}>
			<AsideList branches={aside} selection={selection} onOpen={onOpen} />
		</LandingGroup>
	);
}
