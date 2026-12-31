/**
 * Where each kind of dialog was left and how big (issue 838), kept as the
 * `dialogFrames` preference: for the whole app, never by repository. Pure,
 * so the rules can be tested without a window. How a frame is applied, and
 * pulled back inside a smaller window, is in the window's dialog-frame.ts.
 */

/**
 * A moved or resized dialog. `width` and `height` are null while the
 * stylesheet still decides them, so a dialog that was only moved goes on
 * growing with its content.
 */
export interface Frame {
	left: number;
	top: number;
	width: number | null;
	height: number | null;
}

/**
 * Every kind of dialog that can be moved and resized, one for each dialog
 * component: the modes of New worktree are one kind, and so are Pull, Push,
 * and Publish. A dialog the store opens has the store's name for it. The
 * pickers, such as the command palette, are not here: they stay where they are.
 */
export const DIALOG_KINDS = [
	"adopt-worktree",
	"approve-bot",
	"approve-chop",
	"arena-compare",
	"check-out-pull-request",
	"container-action",
	"clean-up-merged",
	"clean-up-merged-group",
	"conflict-action",
	"connect-phone",
	"delete-backup",
	"delete-branch",
	"discard-files",
	"pick-orchestrator",
	"stash-files",
	"stash-action",
	"replace-all",
	"dispatch-issues",
	"done-worktree",
	"feedback-demo",
	"generate-pull-request",
	"header-color",
	"new-bot",
	"new-issue",
	"new-worktree",
	"open-review-link",
	"picked-worktrees",
	"picked-worktrees-done",
	"plan-orchestrator",
	"port-address",
	"quit",
	"rebase-conflicts",
	"rebase-worktree",
	"merge-worktree",
	"merge-conflicts",
	"remove-leftover",
	"restore-backup",
	"retired-hook",
	"run-watch-job",
	"run-setup",
	"send-prompt",
	"send-review",
	"set-base",
	"set-tag",
	"set-up-timber",
	"settings",
	"sidebar-icon",
	"sign-in",
	"slack-callers",
	"slack-connect",
	"start-work",
	"start-workflow",
	"status-hook",
	"switch-orchestrator",
	"sync-action",
	"unsaved-file",
] as const;

export type DialogKind = (typeof DIALOG_KINDS)[number];

/** The frame of each kind that was moved or resized. A kind that is not here opens at its default size, centered. */
export type DialogFrames = Readonly<Partial<Record<DialogKind, Frame>>>;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isPlace = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isSize = (value: unknown): value is number | null => value === null || (isPlace(value) && Math.round(value) > 0);
const isKind = (value: string): value is DialogKind => (DIALOG_KINDS as readonly string[]).includes(value);
const rounded = (value: number | null): number | null => (value === null ? null : Math.round(value));

/** One frame in whole pixels, or null when it cannot be read. */
function readFrame(value: unknown): Frame | null {
	if (!isRecord(value)) return null;
	const { left, top, width, height } = value;
	if (!isPlace(left) || !isPlace(top)) return null;
	if (!isSize(width) || !isSize(height)) return null;
	return { left: Math.round(left), top: Math.round(top), width: rounded(width), height: rounded(height) };
}

/** What can be read of the frames in a settings file: each known kind whose frame is whole, such as without a kind of a later version. */
export function salvageDialogFrames(value: unknown): DialogFrames | undefined {
	if (!isRecord(value)) return undefined;
	const frames: Partial<Record<DialogKind, Frame>> = {};
	for (const [kind, saved] of Object.entries(value)) {
		const frame = readFrame(saved);
		if (isKind(kind) && frame !== null) frames[kind] = frame;
	}
	return frames;
}

/** The frames from a save, or undefined when one is not a frame or not of a kind the app knows. */
export function readDialogFrames(value: unknown): DialogFrames | undefined {
	const frames = salvageDialogFrames(value);
	return frames !== undefined && Object.keys(frames).length === Object.keys(value as object).length ? frames : undefined;
}

export function sameFrame(one: Frame | null, other: Frame | null): boolean {
	if (one === null || other === null) return one === other;
	return one.left === other.left && one.top === other.top && one.width === other.width && one.height === other.height;
}

export function sameDialogFrames(one: DialogFrames, other: DialogFrames): boolean {
	return DIALOG_KINDS.every(kind => sameFrame(one[kind] ?? null, other[kind] ?? null));
}

/** The frames as they go into the settings file, in the order of the kinds. */
export function writeDialogFrames(frames: DialogFrames): Record<string, Frame> {
	return Object.fromEntries(DIALOG_KINDS.flatMap(kind => (frames[kind] === undefined ? [] : [[kind, { ...frames[kind] }]])));
}

/** The frames with one kind's put in, or taken out for null, which is its default size and place again. */
export function withDialogFrame(frames: DialogFrames, kind: DialogKind, frame: Frame | null): DialogFrames {
	const { [kind]: _, ...others } = frames;
	return frame === null ? others : { ...others, [kind]: frame };
}
