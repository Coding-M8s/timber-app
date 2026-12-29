import { dropPlace, groupDropPlace, worktreeDropPlace, worktreeStaysPut } from "../mainview/repository-drag";
import { type GroupDropMark, type RepositoryDropMark, dropSlotsOf, groupDropMark, groupDropSlotsOf, groupDropTarget, repositoryDropMark } from "../mainview/sidebar-groups";
import { LIST_CHANGED, type Movable, type MoveCall, MOVE_OFFLINE, type Place, type ShownList, arrangedOf, movingWith } from "./moves";
import { type PressTarget, movedTooFar } from "./press";

/**
 * A press and hold on the phone's Workspace list (issues 912 and 913): when it lifts what is under the finger, when it
 * drags it and when it opens its sheet, how fast the list scrolls near an edge, and which place a finger is over. The
 * places and the marks are the desktop's own functions, fed with the boxes the page measured, so a drop lands where the
 * same drag on the desktop would. Pure, so it is tested without a page.
 */

/** How close to the top or bottom of the list, in pixels, a finger starts to scroll it. */
export const EDGE_ZONE = 56;

/** How fast the list scrolls with the finger at its very edge, in pixels per second. */
export const EDGE_SPEED = 900;

/** The longest time, in milliseconds, one frame counts for: a stalled page does not leap. */
const LONGEST_FRAME = 64;

/** How fast the list scrolls for a finger at `y` in a list from `top` to `bottom`: pixels per second, negative upward, zero away from both edges. Faster nearer the edge. The Terminal's key row (issue 1158) asks the same sideways, with a smaller `zone`. */
export function edgeSpeed(y: number, top: number, bottom: number, zone = EDGE_ZONE): number {
	const above = (top + zone - y) / zone;
	const below = (y - (bottom - zone)) / zone;
	if (above > 0) return -EDGE_SPEED * Math.min(above, 1);
	if (below > 0) return EDGE_SPEED * Math.min(below, 1);
	return 0;
}

/** How far the list scrolls in `milliseconds` at `speed` pixels per second: by time, not by frame. */
export const edgeStep = (speed: number, milliseconds: number): number => (speed * Math.min(Math.max(milliseconds, 0), LONGEST_FRAME)) / 1000;

/** A box on the screen. */
export interface Box {
	top: number;
	height: number;
}

/** What the page measured: every box is read again for each move. */
export interface Boxes {
	/** A repository's whole section by its path, or a group's header row as `group:<id>`. */
	named(name: string): Box | undefined;
	/** The worktree rows of a repository as drawn, top to bottom. */
	worktrees(repository: string): (Box & { path: string })[];
}

/** Where the line, outline, or refusal of a drop is drawn: on a repository's section, a group's section, or a worktree's row. */
export interface DropMark {
	on: "repository" | "group" | "worktree";
	id: string;
	drop: "before" | "after" | "into" | "refused";
}

/** The place under a finger and the mark that shows it. A null place is where nothing would change or the desktop would refuse. */
export interface Landing {
	place: Place | null;
	mark: DropMark | null;
}

const NOWHERE: Landing = { place: null, mark: null };

/** Whether two marks draw the same thing. */
export const sameMark = (one: DropMark | null, other: DropMark | null): boolean => one === other || (one !== null && other !== null && one.on === other.on && one.id === other.id && one.drop === other.drop);

function repositoryMark(mark: RepositoryDropMark | null): DropMark | null {
	if (mark === null) return null;
	if (mark.kind === "repository") return { on: "repository", id: mark.path, drop: mark.side };
	return { on: "group", id: mark.group, drop: mark.kind === "into" ? "into" : "after" };
}

function groupMark(mark: GroupDropMark | null): DropMark | null {
	if (mark === null) return null;
	return { on: "group", id: mark.id, drop: mark.kind === "line" ? mark.side : mark.kind };
}

function repositoryLanding(list: ShownList, path: string, y: number, boxes: Boxes): Landing {
	const arranged = arrangedOf(list);
	const spot = dropPlace(dropSlotsOf(arranged, path, name => boxes.named(name)), y);
	return { place: { kind: "repository", group: spot.group, before: spot.before }, mark: repositoryMark(repositoryDropMark(arranged, path, spot)) };
}

function groupLanding(list: ShownList, id: string, y: number, boxes: Boxes): Landing {
	const slots = groupDropSlotsOf(arrangedOf(list).grouped, name => boxes.named(name));
	const spot = groupDropPlace(slots, y);
	const target = groupDropTarget(list.groups.groups, id, spot);
	return { place: target === null ? null : { kind: "group", parent: target.parent, before: target.before }, mark: groupMark(groupDropMark(list.groups.groups, id, spot)) };
}

function worktreeLanding(list: ShownList, movable: { repository: string; path: string }, y: number, boxes: Boxes): Landing {
	// Only the rows of its tag are places (issue 1526), so the line never shows among another tag's or an arena's attempts.
	const paths = movingWith(list, movable);
	const rows = boxes.worktrees(movable.repository).filter(row => row.path !== movable.path && paths.includes(row.path));
	const before = worktreeDropPlace(rows.map(row => ({ path: row.path, middle: row.top + row.height / 2 })), y);
	const place: Place = { kind: "worktree", before };
	if (worktreeStaysPut(paths, movable.path, before)) return { place, mark: null };
	const last = rows.at(-1);
	if (before !== null) return { place, mark: { on: "worktree", id: before, drop: "before" } };
	return { place, mark: last === undefined ? null : { on: "worktree", id: last.path, drop: "after" } };
}

/** Where the thing would land with the finger at `y`, and the mark that shows it. */
export function landingAt(list: ShownList, movable: Movable, y: number, boxes: Boxes): Landing {
	if (movable.kind === "repository") return repositoryLanding(list, movable.path, y, boxes);
	if (movable.kind === "group") return groupLanding(list, movable.id, y, boxes);
	if (movable.kind === "worktree") return worktreeLanding(list, movable, y, boxes);
	return NOWHERE;
}

/** Where a finger is, in the page's pixels. */
export interface Point {
	x: number;
	y: number;
}

/**
 * What the press is doing. A press waits for the hold (`PRESS_MS` in ./press.ts). A lifted thing has not `moved` until
 * the finger leaves the place it pressed: let go before that, its sheet opens, and after it, it is dropped where it
 * lands. A dropped one waits for the answer to its move. `key` is the list's `structureKey` when the drag began.
 * `asked` is whether the system asked for its own menu during the wait, as Android does for a long press.
 */
export type DragState =
	| { phase: "idle" }
	| { phase: "pressed"; target: PressTarget; from: Point; asked: boolean }
	| { phase: "lifted"; target: PressTarget; movable: Movable; from: Point; moved: boolean; connected: boolean; key: string; landing: Landing }
	| { phase: "dropped"; movable: Movable; key: string; landing: Landing };

export const IDLE: DragState = { phase: "idle" };

/** What happens to the press, as the page hears it. */
export type DragEvent =
	| { kind: "press"; target: PressTarget | null; at: Point }
	| { kind: "move"; at: Point; landing: Landing | null }
	| { kind: "scrolled"; landing: Landing | null }
	/** The hold is over. `movable` is null for what cannot be dragged now: a button inside a row, or nothing to ask or nowhere to go. */
	| { kind: "timer"; movable: Movable | null; key: string }
	/** The system's own menu was asked for with the finger down. */
	| { kind: "menu-asked" }
	/** The finger lifted. `call` is the move a drop here makes, or null. */
	| { kind: "release"; key: string; call: MoveCall | null }
	/** The system took the touch away. */
	| { kind: "cancelled" }
	/** The press is no more, with nothing to do: the page is hidden, or the list already scrolls under the finger. */
	| { kind: "lost-touch" }
	| { kind: "second-finger" }
	| { kind: "structure"; key: string }
	| { kind: "connection"; connected: boolean }
	| { kind: "answered" };

/** What the page does after an event: lift the thing, make the move, or open the sheet of what was held. */
export type DragEffect = { kind: "lift" } | { kind: "run"; call: MoveCall; movable: Movable } | { kind: "open"; target: PressTarget };

/** The next state, a sentence to show when the drag ended with a reason, and what to do. */
export interface DragStep {
	state: DragState;
	note: string | null;
	effect: DragEffect | null;
}

const stay = (state: DragState): DragStep => ({ state, note: null, effect: null });
const end = (note: string | null = null): DragStep => ({ state: IDLE, note, effect: null });
const open = (target: PressTarget): DragStep => ({ state: IDLE, note: null, effect: { kind: "open", target } });

/** Whether two landings draw the same thing and mean the same place. */
export const sameLanding = (one: Landing, other: Landing): boolean => sameMark(one.mark, other.mark) && JSON.stringify(one.place) === JSON.stringify(other.place);

type Pressed = Extract<DragState, { phase: "pressed" }>;
type Lifted = Extract<DragState, { phase: "lifted" }>;

/** The hold is over: what can be dragged lifts, and the sheet of anything else opens at once, as there is nothing to wait for. */
function held(state: Pressed, event: Extract<DragEvent, { kind: "timer" }>): DragStep {
	const { target, from } = state;
	if (event.movable === null) return open(target);
	return { state: { phase: "lifted", target, movable: event.movable, from, moved: false, connected: true, key: event.key, landing: NOWHERE }, note: null, effect: { kind: "lift" } };
}

function pressed(state: Pressed, event: DragEvent): DragStep {
	switch (event.kind) {
		case "move":
			return movedTooFar(state.from, event.at) ? end() : stay(state);
		case "timer":
			return held(state, event);
		case "menu-asked":
			return stay({ ...state, asked: true });
		case "cancelled":
			// A phone that cancels its own long press has judged it one: the hold still opens the sheet.
			return state.asked ? open(state.target) : end();
		case "structure":
		case "connection":
		case "answered":
			return stay(state);
		default:
			return end();
	}
}

/** The finger went somewhere, or the list moved under it: a new landing. */
function landed(state: Lifted, landing: Landing | null): DragStep {
	return landing === null || sameLanding(landing, state.landing) ? stay(state) : stay({ ...state, landing });
}

/** A lifted thing the finger has not moved yet. What it lets go of opens its sheet, and what changes in the list is not a drag's to mind. */
function resting(state: Lifted, event: DragEvent): DragStep {
	switch (event.kind) {
		case "move":
			if (!movedTooFar(state.from, event.at)) return stay(state);
			return state.connected ? landed({ ...state, moved: true }, event.landing) : end(MOVE_OFFLINE);
		case "release":
		case "cancelled":
			return open(state.target);
		case "structure":
			return stay(event.key === state.key ? state : { ...state, key: event.key });
		case "connection":
			return stay(event.connected === state.connected ? state : { ...state, connected: event.connected });
		case "lost-touch":
		case "second-finger":
			return end();
		default:
			return stay(state);
	}
}

/** A drop: the move, unless the list changed or nothing would. */
function dropOf(state: Lifted, event: Extract<DragEvent, { kind: "release" }>): DragStep {
	if (event.key !== state.key) return end(LIST_CHANGED);
	if (event.call === null) return end();
	const { movable, key, landing } = state;
	return { state: { phase: "dropped", movable, key, landing }, note: null, effect: { kind: "run", call: event.call, movable } };
}

/** A thing being dragged: it follows the finger until it is dropped, or the list, the connection, or the touch ends it. */
function dragging(state: Lifted, event: DragEvent): DragStep {
	switch (event.kind) {
		case "move":
		case "scrolled":
			return landed(state, event.landing);
		case "release":
			return dropOf(state, event);
		case "structure":
			return event.key === state.key ? stay(state) : end(LIST_CHANGED);
		case "connection":
			return event.connected ? stay(state) : end(MOVE_OFFLINE);
		case "cancelled":
		case "lost-touch":
		case "second-finger":
			return end();
		default:
			return stay(state);
	}
}

/** After the drop both the list and the connection are left alone: the phone's own save changes the list before its answer comes, and that is the move, not a change by someone else. The lift ends at the first of the list's change and the answer. */
function dropped(state: Extract<DragState, { phase: "dropped" }>, event: DragEvent): DragStep {
	if (event.kind === "structure") return event.key === state.key ? stay(state) : end();
	return event.kind === "answered" ? end() : stay(state);
}

/** The pure state machine of a press and hold: the next state for an event, what to say if a drag ended for a reason, and what to do. A new press starts over, also while a drop waits for its answer. */
export function dragStep(state: DragState, event: DragEvent): DragStep {
	if (event.kind === "press") return event.target === null ? stay(state) : stay({ phase: "pressed", target: event.target, from: event.at, asked: false });
	switch (state.phase) {
		case "idle":
			return stay(state);
		case "pressed":
			return pressed(state, event);
		case "lifted":
			return state.moved ? dragging(state, event) : resting(state, event);
		case "dropped":
			return dropped(state, event);
	}
}
