import type { CSSProperties } from "react";
import { initialsOf, labelColor, shownLabels } from "../issue-view-format";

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

/** An issue's labels in the tracker's order, the first `limit` of them with "+N" for the rest, whose tooltip names them. Nothing when there are none or they are unknown. */
export function LabelChips({ labels, limit }: { labels: readonly string[] | null; limit?: number }) {
	const { shown, more } = shownLabels(labels, limit ?? Number.POSITIVE_INFINITY);
	if (shown.length === 0) return null;
	const rest = (labels ?? []).slice(shown.length);
	return (
		<span className="label-chips" aria-label={`Labels: ${(labels ?? []).join(", ")}`}>
			{shown.map(name => <LabelChip key={name} name={name} />)}
			{more > 0 && <span className="label-chip label-chip-more" title={rest.join(", ")}>+{more}</span>}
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
