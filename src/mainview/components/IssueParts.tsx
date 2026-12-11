import { type CSSProperties, useState } from "react";
import { initialsOf, labelColor, moreLabelsName, shownLabels } from "../issue-view-format";
import type { IssueMilestoneField } from "../../shared/issue-milestone";
import { MILESTONE_TEXT, describeIssueMilestone } from "../milestone-format";
import { priorityMark } from "../issue-fields-format";

/**
 * The small parts an issue is shown with: a label chip and a person's
 * initials. Made to be used again by an issue's details and its menus, so
 * they draw nothing of the board around them. Names are tracker text, shown
 * as text only.
 */

/** One label: a dot in the label's theme tag color, then its name. The color only decorates; the name carries the label. */
export function LabelChip({ name }: { name: string }) {
	return (
		<span className="label-chip" title={name}>
			<span className="label-chip-dot" style={{ background: `var(--tag-${labelColor(name)})` }} aria-hidden="true" />
			<span className="label-chip-name">{name}</span>
		</span>
	);
}

/**
 * An issue's labels in the tracker's order, the first `limit` of them with
 * a "+N more" button for the rest (issue 765), whose tooltip names them.
 * Pressed, it shows the rest in place, wrapped onto lines of their own, and
 * reads "Show less", which hides them again. It stays the same button, so
 * the keyboard stays on it both ways. Whether they are shown is kept only
 * while the card or row is drawn. Nothing when there are no labels or they
 * are unknown.
 */
export function LabelChips({ labels, limit }: { labels: readonly string[] | null; limit?: number }) {
	const [opened, setOpened] = useState(false);
	const { shown, more } = shownLabels(labels, limit ?? Number.POSITIVE_INFINITY);
	// Labels that fall to the cap close it, so ones added later start hidden again.
	if (opened && more === 0) setOpened(false);
	if (shown.length === 0) return null;
	const rest = (labels ?? []).slice(shown.length);
	const open = opened && more > 0;
	return (
		<span className={open ? "label-chips open" : "label-chips"} aria-label={`Labels: ${(labels ?? []).join(", ")}`}>
			{shown.map((name, index) => <LabelChip key={`${index}:${name}`} name={name} />)}
			{more > 0 && (
				<span className={open ? "label-chips-rest open" : "label-chips-rest"}>
					{open && rest.map((name, index) => <LabelChip key={`${shown.length + index}:${name}`} name={name} />)}
					<button
						type="button"
						className="label-chip label-chip-more"
						aria-expanded={open}
						aria-label={open ? undefined : moreLabelsName(more)}
						title={open ? undefined : rest.join(", ")}
						onClick={() => setOpened(!open)}
					>
						{open ? "Show less" : `+${more} more`}
					</button>
				</span>
			)}
		</span>
	);
}

/**
 * An issue's priority as three bars of rising height, as the mock draws it
 * beside the key (issue 634): more filled and warmer the more pressing,
 * with its name as the tooltip and for screen readers. Nothing when it has
 * none or Timber does not say; with `named`, the name follows, as the List
 * shows it.
 */
export function PriorityMark({ priority, named = false }: { priority: string | null | undefined; named?: boolean }) {
	const mark = priorityMark(priority);
	if (mark === null) return null;
	return (
		<span className={`issue-priority ${mark.level}`} title={`${mark.name} priority`}>
			<span className="issue-priority-bars" aria-hidden="true">
				{[1, 2, 3].map(bar => <span key={bar} className={bar <= mark.bars ? "issue-priority-bar on" : "issue-priority-bar"} />)}
			</span>
			{named ? <span className="issue-priority-name">{mark.name}</span> : <span className="visually-hidden">{mark.name} priority</span>}
		</span>
	);
}

/**
 * An issue's milestone (issue 636): a flag, then its name. `quiet` leaves
 * out an issue in none, as a card does; the List says No milestone. Nothing
 * when this Timber does not say.
 */
export function IssueMilestone({ milestone, quiet = false }: { milestone: IssueMilestoneField; quiet?: boolean }) {
	const words = describeIssueMilestone(milestone);
	if (words === "" || (quiet && milestone === "none")) return null;
	return (
		<span className={milestone === "none" ? "issue-milestone none" : "issue-milestone"} title={`${MILESTONE_TEXT.label}: ${words}`}>
			<svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
				<path d="M2 9V1.5h5.5L6.5 3.5l1 2H2" />
			</svg>
			<span className="visually-hidden">{MILESTONE_TEXT.label}: </span>
			<span className="issue-milestone-name">{words}</span>
		</span>
	);
}

/**
 * A person's initials in a small circle tinted with one of the theme's tag
 * colors, the same for a name every time, with the whole name as its
 * tooltip. Hidden from screen readers, which read the name beside it.
 */
export function Initials({ name }: { name: string }) {
	const tint = { "--initials-tag": `var(--tag-${labelColor(name)})` } as CSSProperties;
	return <span className="person-initials" title={name} style={tint} aria-hidden="true">{initialsOf(name)}</span>;
}

/** An assignee: the initials, then the name, or "Unassigned". */
export function Assignee({ name }: { name: string | null }) {
	if (name === null) return <span className="issue-assignee unassigned">Unassigned</span>;
	return (
		<span className="issue-assignee" title={name}>
			<Initials name={name} />
			<span className="issue-assignee-name">{name}</span>
		</span>
	);
}
