import type { ChopKind } from "../../shared/chops";
import { CHOP_RUNNING } from "../chops-panel-format";

/*
 * The small line icons of the chops panel's rows, search box, and card. Each
 * is drawn by its button's color; what it means is in the button's name.
 */

const LINE = { "aria-hidden": true, width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const KIND_PATHS: Record<ChopKind, string> = {
	command: "M2.5 4l4 4-4 4M8.5 12.5h5",
	prompt: "M8 1.8l1.5 4.7L14.2 8l-4.7 1.5L8 14.2 6.5 9.5 1.8 8l4.7-1.5z",
};

/** A command's prompt sign, or a prompt's spark. */
export const ChopKindIcon = ({ kind }: { kind: ChopKind }) => <svg {...LINE} className="chop-kind-icon"><path d={KIND_PATHS[kind]} /></svg>;

/** The dot of a chop that runs (issue 1455), in place of its kind's icon. What it stands on says that it runs; with `says`, the dot does. */
export const ChopRunningDot = ({ says = false }: { says?: boolean }) =>
	<span className="chop-running-dot" title={CHOP_RUNNING} {...(says ? { role: "img", "aria-label": CHOP_RUNNING } : { "aria-hidden": true })} />;

export const StarIcon = ({ filled }: { filled: boolean }) => (
	<svg {...LINE} fill={filled ? "currentColor" : "none"}><path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" /></svg>
);

export const CopyIcon = () => <svg {...LINE}><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M10.5 3.5v-1h-8v8h1" /></svg>;

export const EditIcon = () => <svg {...LINE}><path d="M3 13l.6-2.8 7-7 2.2 2.2-7 7z" /></svg>;

/** An eye, for a chop that is only shown. */
export const ViewIcon = () => <svg {...LINE}><path d="M1.8 8s2.2-4 6.2-4 6.2 4 6.2 4-2.2 4-6.2 4-6.2-4-6.2-4z" /><circle cx="8" cy="8" r="1.7" /></svg>;

export const PlusIcon = () => <svg {...LINE} strokeWidth="1.5"><path d="M8 3v10M3 8h10" /></svg>;

/** What a tile shows under the pointer: a click on it runs its chop. */
export const PlayIcon = () => <svg {...LINE} className="chop-play-icon" fill="currentColor"><path d="M4.5 2.8v10.4L13 8z" /></svg>;

/** Points right at a closed group, and down once it is open. */
export const ChevronIcon = () => <svg {...LINE} className="chop-group-chevron"><path d="M6 3.5L10.5 8 6 12.5" /></svg>;

/** Goes back from a form or view to the list. */
export const BackIcon = () => <svg {...LINE} strokeWidth="1.5"><path d="M10 3.5L5.5 8l4.5 4.5" /></svg>;
