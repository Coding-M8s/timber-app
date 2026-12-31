import { ModeSwitch } from "../../mainview/components/worktree-modes/ModeSwitch";
import { WORKTREE_COLORS, WORKTREE_COLORS_LABELS, WORKTREE_COLORS_TITLE, type WorktreeColors } from "../../shared/worktree-colors";

/** The note under the switch: what it changes, what a press does, and that it stays on this phone. */
export const WORKTREE_COLORS_NOTE = "Tap More (⋯) on a worktree or a header in the list to pick its tag or color, or press and hold it. This choice stays on this phone.";

/**
 * "Worktree colors" (issue 912), a row of the Settings screen: the Workspace list's rows and headers in the desktop's
 * full color, or with only the thin bar at the left edge. It is kept on this phone and changes nothing on the desktop
 * or on another phone, so it is saved at once.
 */
export function ColorsRow({ colors, onChange }: { colors: WorktreeColors; onChange: (colors: WorktreeColors) => void }) {
	return (
		<section className="push-row colors-row" data-colors-row="settings">
			<span className="push-title">{WORKTREE_COLORS_TITLE}</span>
			<ModeSwitch
				label={WORKTREE_COLORS_TITLE}
				labels={WORKTREE_COLORS.map(each => WORKTREE_COLORS_LABELS[each])}
				selected={WORKTREE_COLORS.indexOf(colors)}
				disabled={false}
				onSelect={index => onChange(WORKTREE_COLORS[index]!)}
			/>
			<span className="push-note">{WORKTREE_COLORS_NOTE}</span>
		</section>
	);
}
