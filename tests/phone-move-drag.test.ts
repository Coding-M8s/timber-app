import { describe, expect, test } from "bun:test";
import { sampleRepositories } from "../src/mainview/engine/mock";
import {
	type Boxes,
	type DragEvent,
	type DragState,
	EDGE_SPEED,
	EDGE_ZONE,
	IDLE,
	type Landing,
	dragStep,
	edgeSpeed,
	edgeStep,
	landingAt,
	sameLanding,
	sameMark,
} from "../src/phone/move-drag";
import { PRESS_SLOP, type PressTarget } from "../src/phone/press";
import { LIST_CHANGED, MOVE_OFFLINE, type Movable, type MoveCall, type ShownList, structureKey } from "../src/phone/moves";
import { DEFAULT_ROW_ARRANGEMENT } from "../src/shared/row-sort";
import type { Repository } from "../src/shared/model";
import type { RepositoryGroups } from "../src/shared/repository-groups";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";

/*
 * A press and hold on the phone's list (issues 912 and 913): when it lifts, when it drags and when it opens the sheet,
 * how fast the list scrolls at an edge, where a finger is over, and the state machine that ties them together. The risky
 * parts are here and not in the browser: the order of a drop, the desktop's sidebarChanged that the phone's own save
 * sends before its answer, a list that changed, a lost connection, a swipe, a scroll, a second finger, and the system
 * taking the touch.
 */

const template = sampleRepositories[0]!;
const repo = (name: string, branches: string[] = ["main"]): Repository => ({ ...template, path: `/r/${name}`, name, worktrees: branches.map(branch => ({ ...template.worktrees[0]!, id: `${name}:${branch}`, path: `/r/${name}/${branch}`, branch })) });

/** Work holds api and billing; web and docs are loose; Tools is empty. */
function list(): ShownList {
	const repositories = [repo("api", ["main", "fix", "wip"]), repo("billing"), repo("web"), repo("docs")];
	const groups: RepositoryGroups = { groups: [{ id: "w", name: "Work" }, { id: "t", name: "Tools" }], membership: { "/r/api": "w", "/r/billing": "w" } };
	return { repositories, tags: DEFAULT_TAGS, sidebarTags: emptySidebarTags(), rowArrangement: DEFAULT_ROW_ARRANGEMENT, groups, folded: [] };
}

const worktree: Movable = { kind: "worktree", repository: "/r/api", path: "/r/api/fix" };
const at = { x: 40, y: 300 };
const KEY = structureKey(list());
const CALL: MoveCall = { method: "reorderWorktrees", repository: "/r/api", order: ["/r/api/fix", "/r/api/main", "/r/api/wip"] };
const HERE: Landing = { place: { kind: "worktree", before: "/r/api/main" }, mark: { on: "worktree", id: "/r/api/main", drop: "before" } };

/** Runs events through the machine and answers the last step, with every note and effect on the way. */
function run(events: DragEvent[], from: DragState = IDLE) {
	let state = from;
	const notes: string[] = [];
	const effects: unknown[] = [];
	for (const event of events) {
		const step = dragStep(state, event);
		state = step.state;
		if (step.note !== null) notes.push(step.note);
		if (step.effect !== null) effects.push(step.effect);
	}
	return { state, notes, effects };
}

const target: PressTarget = { kind: "worktree", repository: "/r/api", worktree: "/r/api/fix" };
const NOWHERE: Landing = { place: null, mark: null };
const OPEN = { kind: "open", target };
const press: DragEvent = { kind: "press", target, at };
const held: DragEvent = { kind: "timer", movable: worktree, key: KEY };
const farther = { x: at.x, y: at.y + PRESS_SLOP + 1 };
/** Lifted, and not moved yet. */
const resting = (): DragState => ({ phase: "lifted", target, movable: worktree, from: at, moved: false, connected: true, key: KEY, landing: NOWHERE });
/** Lifted and being dragged. */
const lifted = (landing: Landing = NOWHERE): DragState => ({ phase: "lifted", target, movable: worktree, from: at, moved: true, connected: true, key: KEY, landing });

describe("scrolling at the edges", () => {
	test("is zero away from both edges, faster nearer one, and by time", () => {
		expect(edgeSpeed(300, 100, 700)).toBe(0);
		expect(edgeSpeed(100 + EDGE_ZONE, 100, 700)).toBe(0);
		expect(edgeSpeed(100, 100, 700)).toBe(-EDGE_SPEED);
		expect(edgeSpeed(700, 100, 700)).toBe(EDGE_SPEED);
		expect(edgeSpeed(100 + EDGE_ZONE / 2, 100, 700)).toBe(-EDGE_SPEED / 2);
		expect(edgeSpeed(700 - EDGE_ZONE / 4, 100, 700)).toBeCloseTo(EDGE_SPEED * 0.75);
		// A finger past the edge goes no faster than at it.
		expect(edgeSpeed(40, 100, 700)).toBe(-EDGE_SPEED);
		expect(edgeStep(1000, 16)).toBe(16);
		expect(edgeStep(-1000, 16)).toBe(-16);
		// A stalled page does not leap, and a clock that went back does not scroll backwards.
		expect(edgeStep(1000, 5000)).toBe(64);
		expect(edgeStep(1000, -5)).toBe(0);
	});
});

describe("landing under a finger", () => {
	/** Each repository's section is 100 tall from `top`; the group header is its own row. */
	const boxes = (): Boxes => ({
		named: name => ({ "group:w": { top: 0, height: 44 }, "/r/api": { top: 44, height: 200 }, "/r/billing": { top: 244, height: 100 }, "group:t": { top: 344, height: 44 }, "/r/web": { top: 388, height: 100 }, "/r/docs": { top: 488, height: 100 } } as Record<string, { top: number; height: number }>)[name],
		worktrees: repository => (repository === "/r/api" ? [{ path: "/r/api/main", top: 44, height: 50 }, { path: "/r/api/fix", top: 94, height: 50 }, { path: "/r/api/wip", top: 144, height: 50 }] : []),
	});

	test("a worktree lands before the row whose middle is below the finger, at the end below the last, and nowhere when that changes nothing", () => {
		expect(landingAt(list(), worktree, 60, boxes())).toEqual({ place: { kind: "worktree", before: "/r/api/main" }, mark: { on: "worktree", id: "/r/api/main", drop: "before" } });
		expect(landingAt(list(), worktree, 190, boxes())).toEqual({ place: { kind: "worktree", before: null }, mark: { on: "worktree", id: "/r/api/wip", drop: "after" } });
		// Over its own place: nothing would change, so there is no line.
		expect(landingAt(list(), worktree, 120, boxes()).mark).toBeNull();
	});

	test("a repository dropped on a group goes into it, and on the loose ones lands among them", () => {
		const web: Movable = { kind: "repository", path: "/r/web" };
		const into = landingAt(list(), web, 360, boxes());
		expect(into.place).toEqual({ kind: "repository", group: "t", before: null });
		expect(into.mark).toEqual({ on: "group", id: "t", drop: "into" });
		const among = landingAt(list(), web, 570, boxes());
		expect(among.place).toEqual({ kind: "repository", group: null, before: null });
		expect(among.mark).toEqual({ on: "repository", id: "/r/docs", drop: "after" });
	});

	test("a group lands before another group, and over itself it lands nowhere", () => {
		const tools: Movable = { kind: "group", id: "t" };
		const before = landingAt(list(), tools, 10, boxes());
		expect(before.place).toEqual({ kind: "group", parent: null, before: "w" });
		expect(before.mark).toEqual({ on: "group", id: "w", drop: "before" });
		expect(landingAt(list(), tools, 360, boxes())).toEqual({ place: null, mark: null });
	});

	test("two landings are the same when they draw and mean the same", () => {
		expect(sameMark(null, null)).toBe(true);
		expect(sameMark(HERE.mark, null)).toBe(false);
		expect(sameMark(HERE.mark, { ...HERE.mark!, drop: "after" })).toBe(false);
		expect(sameLanding(HERE, { ...HERE })).toBe(true);
		expect(sameLanding(HERE, { ...HERE, place: { kind: "worktree", before: null } })).toBe(false);
	});
});

describe("a press", () => {
	test("waits for the hold, and lifts at the timer with a buzz and a pull cancel to follow, and no sheet yet", () => {
		const waiting = run([press]);
		expect(waiting.state).toMatchObject({ phase: "pressed", target });
		const done = run([held], waiting.state);
		expect(done.state).toMatchObject({ phase: "lifted", moved: false, movable: worktree });
		expect(done.effects).toEqual([{ kind: "lift" }]);
	});

	test("on nothing starts nothing, and on what cannot be dragged now opens its sheet when the hold is over", () => {
		expect(run([{ ...press, target: null }]).state).toBe(IDLE);
		expect(run([press, { kind: "timer", movable: null, key: KEY }])).toEqual({ state: IDLE, notes: [], effects: [OPEN] });
	});

	test("a tap, a swipe, a scroll, a second finger, and the end of the touch before the hold neither lift nor open a sheet", () => {
		for (const event of [{ kind: "move", at: farther, landing: null }, { kind: "scrolled", landing: null }, { kind: "second-finger" }, { kind: "lost-touch" }, { kind: "cancelled" }, { kind: "release", key: KEY, call: null }] as DragEvent[]) {
			expect(run([press, event, held])).toEqual({ state: IDLE, notes: [], effects: [] });
		}
	});

	test("a little wander within 10 px, a changed list, and a lost connection do not end the wait", () => {
		for (const event of [{ kind: "move", at: { x: at.x + 6, y: at.y + 8 }, landing: null }, { kind: "structure", key: "other" }, { kind: "connection", connected: false }, { kind: "answered" }] as DragEvent[]) {
			expect(run([press, event]).state.phase).toBe("pressed");
		}
	});

	test("the system's own long press during the wait opens nothing, and a touch it then takes away opens the sheet", () => {
		expect(run([press, { kind: "menu-asked" }])).toMatchObject({ state: { phase: "pressed" }, effects: [] });
		expect(run([press, { kind: "menu-asked" }, { kind: "cancelled" }])).toEqual({ state: IDLE, notes: [], effects: [OPEN] });
		// A finger that moved away after it is a scroll all the same, and one lifted before the hold is over a tap.
		expect(run([press, { kind: "menu-asked" }, { kind: "move", at: farther, landing: null }]).effects).toEqual([]);
		expect(run([press, { kind: "menu-asked" }, { kind: "release", key: KEY, call: null }]).effects).toEqual([]);
	});
});

describe("a lifted thing that has not moved", () => {
	test("opens its sheet when the finger lets go, or when the system takes the touch, and makes no move", () => {
		expect(run([{ kind: "release", key: KEY, call: null }], resting())).toEqual({ state: IDLE, notes: [], effects: [OPEN] });
		expect(run([{ kind: "cancelled" }], resting())).toEqual({ state: IDLE, notes: [], effects: [OPEN] });
	});

	test("is dragged once the finger moves more than 10 px, and opens no sheet any more", () => {
		const near = run([{ kind: "move", at: { x: at.x + 6, y: at.y + 8 }, landing: HERE }], resting());
		expect(near.state).toMatchObject({ phase: "lifted", moved: false, landing: NOWHERE });
		const far = run([{ kind: "move", at: farther, landing: HERE }], resting());
		expect(far.state).toMatchObject({ phase: "lifted", moved: true, landing: HERE });
		// Back where it started, it is still a drag: nothing to drop is nothing at all.
		const back = run([{ kind: "move", at, landing: NOWHERE }, { kind: "release", key: KEY, call: null }], far.state);
		expect(back).toEqual({ state: IDLE, notes: [], effects: [] });
	});

	test("stays, for its sheet, while the list changes or the connection is lost, and is then not dragged without one", () => {
		const changed = run([{ kind: "structure", key: "other" }], resting());
		expect(changed).toMatchObject({ state: { phase: "lifted", key: "other" }, notes: [] });
		const offline = run([{ kind: "connection", connected: false }], resting());
		expect(offline).toMatchObject({ state: { phase: "lifted", connected: false }, notes: [] });
		expect(run([{ kind: "release", key: KEY, call: null }], offline.state).effects).toEqual([OPEN]);
		expect(run([{ kind: "move", at: farther, landing: HERE }], offline.state)).toEqual({ state: IDLE, notes: [MOVE_OFFLINE], effects: [] });
		expect(run([{ kind: "connection", connected: true }, { kind: "move", at: farther, landing: HERE }], offline.state).state).toMatchObject({ moved: true });
	});

	test("ends with nothing for a second finger and a page that went away, and the system's own menu is not asked for twice", () => {
		for (const kind of ["second-finger", "lost-touch"] as const) expect(run([{ kind }], resting())).toEqual({ state: IDLE, notes: [], effects: [] });
		for (const event of [{ kind: "menu-asked" }, { kind: "scrolled", landing: HERE }, { kind: "answered" }] as DragEvent[]) {
			const before = resting();
			expect(dragStep(before, event)).toEqual({ state: before, note: null, effect: null });
		}
	});
});

describe("a dragged thing", () => {
	test("changes state only when the landing changes", () => {
		const first = run([{ kind: "move", at, landing: HERE }], lifted());
		expect(first.state).toMatchObject({ phase: "lifted", landing: HERE });
		const again = dragStep(first.state, { kind: "move", at, landing: { ...HERE } });
		expect(again.state).toBe(first.state);
		const scrolled = dragStep(first.state, { kind: "scrolled", landing: { place: null, mark: null } });
		expect(scrolled.state).not.toBe(first.state);
		// A move with nothing measured keeps what was.
		expect(dragStep(first.state, { kind: "scrolled", landing: null }).state).toBe(first.state);
	});

	test("a drop makes the call, once, and waits for the answer", () => {
		const out = run([{ kind: "release", key: KEY, call: CALL }], lifted(HERE));
		expect(out.state).toMatchObject({ phase: "dropped", movable: worktree });
		expect(out.effects).toEqual([{ kind: "run", call: CALL, movable: worktree }]);
		expect(out.notes).toEqual([]);
	});

	test("a drop where nothing would change ends it with no call and no note", () => {
		expect(run([{ kind: "release", key: KEY, call: null }], lifted())).toEqual({ state: IDLE, notes: [], effects: [] });
	});

	test("a list changed on the desktop before the drop ends it with the note and makes no call, at the change or at the drop", () => {
		expect(run([{ kind: "structure", key: "changed" }], lifted(HERE))).toEqual({ state: IDLE, notes: [LIST_CHANGED], effects: [] });
		expect(run([{ kind: "release", key: "changed", call: CALL }], lifted(HERE))).toEqual({ state: IDLE, notes: [LIST_CHANGED], effects: [] });
		expect(run([{ kind: "structure", key: KEY }], lifted(HERE)).state.phase).toBe("lifted");
	});

	test("a lost connection before the drop ends it with MOVE_OFFLINE and makes no call", () => {
		expect(run([{ kind: "connection", connected: false }], lifted(HERE))).toEqual({ state: IDLE, notes: [MOVE_OFFLINE], effects: [] });
		expect(run([{ kind: "connection", connected: true }], lifted(HERE)).state.phase).toBe("lifted");
	});

	test("a cancelled touch, a second finger, and a move that cannot be stopped end it silently", () => {
		for (const kind of ["cancelled", "lost-touch", "second-finger"] as const) expect(run([{ kind }], lifted(HERE))).toEqual({ state: IDLE, notes: [], effects: [] });
	});
});

describe("the order of a drop, the desktop's tell, and the answer", () => {
	const drop: DragEvent = { kind: "release", key: KEY, call: CALL };

	test("the phone's own save tells the new list before its answer: that is the move, never a changed list", () => {
		const out = run([drop, { kind: "structure", key: "after the move" }, { kind: "answered" }], lifted(HERE));
		expect(out.notes).toEqual([]);
		expect(out.state).toBe(IDLE);
		expect(out.effects).toHaveLength(1);
	});

	test("the lift stays until the first of the list's change and the answer", () => {
		const dropped = run([drop], lifted(HERE)).state;
		expect(dropped).toMatchObject({ phase: "dropped", landing: HERE });
		expect(run([{ kind: "structure", key: "after the move" }], dropped).state).toBe(IDLE);
		expect(run([{ kind: "answered" }], dropped).state).toBe(IDLE);
		// The same key changes nothing; the answer is what ends it.
		expect(run([{ kind: "structure", key: KEY }], dropped).state).toBe(dropped);
	});

	test("after the drop a lost connection, a second finger, and a cancelled touch leave the move alone", () => {
		const dropped = run([drop], lifted(HERE)).state;
		for (const event of [{ kind: "connection", connected: false }, { kind: "second-finger" }, { kind: "cancelled" }, { kind: "lost-touch" }, { kind: "move", at, landing: null }] as DragEvent[]) {
			expect(run([event], dropped)).toEqual({ state: dropped, notes: [], effects: [] });
		}
	});

	test("an answer that comes after the lift ended already does nothing", () => {
		expect(run([drop, { kind: "structure", key: "after the move" }, { kind: "answered" }, { kind: "answered" }], lifted(HERE))).toMatchObject({ state: IDLE, notes: [] });
	});

	test("a new press while the answer is awaited is a press of its own, which the answer does not end", () => {
		const dropped = run([drop], lifted(HERE)).state;
		expect(run([press, { kind: "answered" }], dropped).state).toMatchObject({ phase: "pressed", target });
	});
});
