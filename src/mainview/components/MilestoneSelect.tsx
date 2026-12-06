import { NO_MILESTONE } from "../../shared/issue-milestones";
import type { PickedMilestone } from "../../shared/layout";
import type { IssueTracker } from "../../shared/model";
import { ALL_MILESTONES, MILESTONE_TEXT as TEXT, describeMilestoneChoice } from "../milestone-format";
import type { MilestoneMenu } from "../store/issue-board";

/**
 * The issues board's Milestone filter (issue 636): All milestones, each
 * open milestone with its open count, and No milestone. A pick reads the
 * list again with `--milestone`. A native select, so it is reached with
 * Tab. When the Timber found cannot list milestones, or the tracker has
 * none set up, it is disabled and says so, with the reason as its tooltip.
 */
export function MilestoneSelect({ menu, tracker, picked, onPick }: {
	menu: MilestoneMenu;
	tracker: IssueTracker;
	/** The milestone remembered for the repository, of any tracker. */
	picked: PickedMilestone | undefined;
	onPick: (milestone: PickedMilestone | null) => void;
}) {
	if (menu.kind !== "choices") {
		const words = menu.kind === "unsupported" ? TEXT.unsupported : TEXT.notSetUp;
		return (
			<label className="quick-milestone" title={menu.kind === "unsupported" ? menu.message : menu.reason}>
				<span className="visually-hidden">{TEXT.label}</span>
				<select className="field-input" value="" disabled>
					<option value="">{words}</option>
				</select>
			</label>
		);
	}
	const value = picked?.tracker === tracker ? picked.id : ALL_MILESTONES;
	const pick = (id: string) => {
		if (id === ALL_MILESTONES) return onPick(null);
		if (id === NO_MILESTONE) return onPick({ tracker, id, name: TEXT.none });
		const choice = menu.choices.find(one => one.id === id);
		if (choice !== undefined) onPick({ tracker, id, name: choice.name });
	};
	const title = menu.state === "reading" ? TEXT.reading : menu.state === "failed" ? TEXT.notRead : undefined;
	return (
		<label className="quick-milestone" title={title}>
			<span className="visually-hidden">{TEXT.label}</span>
			<select className={value === ALL_MILESTONES ? "field-input" : "field-input on"} value={value} onChange={event => pick(event.target.value)}>
				<option value={ALL_MILESTONES}>{TEXT.all}</option>
				{menu.choices.map(choice => <option key={choice.id} value={choice.id}>{describeMilestoneChoice(choice)}</option>)}
				<option value={NO_MILESTONE}>{TEXT.none}</option>
			</select>
		</label>
	);
}
