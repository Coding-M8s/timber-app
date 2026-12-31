import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { type Boxes, landingAt } from "../src/phone/move-drag";
import { ATTEMPT_FIXED, MOVE_OFFLINE, type Movable, type ShownList, callFor, canMove, describeHere, movingWith, stepPlace, structureKey, whyFixed } from "../src/phone/moves";
import { MoveRows } from "../src/phone/screens/MoveRows";
import { DEFAULT_ROW_ARRANGEMENT } from "../src/shared/row-sort";
import type { ArenaAttempt, ArenaList } from "../src/shared/arenas";
import type { Repository } from "../src/shared/model";
import { emptyGroups } from "../src/shared/repository-groups";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";

/*
 * Moving worktrees in a repository that has an arena (issues 913 and 920), by the rule of the desktop's sidebar: the
 * plain rows move among each other, and an arena's attempts stay under its header, in no order of their own.
 */

const template = sampleRepositories[0]!;
const pathOf = (name: string) => `/r/api/${name}`;
/** As Git lists them, with the attempts between the plain worktrees. */
const NAMES = ["main", "arena-demo-codex-1", "fix", "arena-demo-claude-1", "wip"];
const repository: Repository = { ...template, path: "/r/api", name: "api", worktrees: NAMES.map(name => ({ ...template.worktrees[0]!, id: name, path: pathOf(name), branch: name, primary: name === "main" })) };
const attempt = (label: string): ArenaAttempt => ({ label, tool: label.split("-")[0]!, preset: "manual", model: null, effort: null, branch: `arena-demo-${label}`, path: pathOf(`arena-demo-${label}`), state: "launched", stage: "launched", git: "ok", archive: null });
const arenas: Record<string, ArenaList> = {
	"/r/api": { state: "listed", arenas: [{ outcome: "read", name: "demo", winner: null, base: { ref: "refs/heads/main", commit: "abc1234def" }, attempts: [attempt("codex-1"), attempt("claude-1")] }] } as ArenaList,
};
const list = (over: Partial<ShownList> = {}): ShownList => ({ repositories: [repository], arenas, tags: DEFAULT_TAGS, sidebarTags: emptySidebarTags(), rowArrangement: DEFAULT_ROW_ARRANGEMENT, groups: emptyGroups(), folded: [], ...over });
const thing = (name: string): Movable => ({ kind: "worktree", repository: "/r/api", path: pathOf(name) });

describe("a plain worktree beside an arena", () => {
	test("moves among the plain rows only, and every attempt keeps its place in the saved order (issue 1635)", () => {
		expect(movingWith(list(), { repository: "/r/api", path: pathOf("main") })).toEqual(["main", "fix", "wip"].map(pathOf));
		expect(stepPlace(list(), thing("main"), 1)).toEqual({ kind: "worktree", before: pathOf("wip") });
		expect(callFor(list(), thing("wip"), { kind: "worktree", before: pathOf("fix") })).toEqual({
			method: "reorderWorktrees", repository: "/r/api", order: ["main", "arena-demo-codex-1", "wip", "arena-demo-claude-1", "fix"].map(pathOf),
		});
		expect(describeHere(list(), thing("fix"))).toBe("2 of 3");
		expect(whyFixed(list(), thing("fix"))).toBeNull();
	});

	test("cannot be put before an attempt, and a drag over the attempts lands at the end of the plain rows", () => {
		expect(callFor(list(), thing("main"), { kind: "worktree", before: pathOf("arena-demo-codex-1") })).toBeNull();
		const drawn = ["main", "fix", "wip", "arena-demo-codex-1", "arena-demo-claude-1"];
		const boxes = { worktrees: () => drawn.map((name, index) => ({ path: pathOf(name), top: index * 60, height: 60 })) } as unknown as Boxes;
		for (const y of [170, 200, 260, 400]) {
			expect(landingAt(list(), thing("main"), y, boxes)).toEqual({ place: { kind: "worktree", before: null }, mark: { on: "worktree", id: pathOf("wip"), drop: "after" } });
		}
	});

	test("alone with an arena it has nowhere to go", () => {
		const alone = list({ repositories: [{ ...repository, worktrees: repository.worktrees.filter(worktree => !["fix", "wip"].includes(worktree.branch!)) }] });
		expect(canMove(alone, thing("main"))).toBe(false);
		expect(whyFixed(alone, thing("main"))).toBeNull();
	});
});

describe("an arena's attempt", () => {
	test("has no place to go, so a press and hold lifts nothing, and its sheet says where it is and why it stays", () => {
		const codex = thing("arena-demo-codex-1");
		expect(canMove(list(), codex)).toBe(false);
		expect(callFor(list(), codex, { kind: "worktree", before: pathOf("main") })).toBeNull();
		expect(describeHere(list(), codex)).toBe("under Arena demo");
		const rows = (connected: boolean) => renderToStaticMarkup(<MoveRows list={list()} movable={codex} connected={connected} running={false} problem={null} onMove={() => undefined} onDismiss={() => undefined} />);
		expect(rows(true)).toContain(">Place: under Arena demo</p>");
		expect(rows(true).match(/aria-disabled="true"/g)).toHaveLength(2);
		expect(rows(true).split(ATTEMPT_FIXED.replace("'", "&#x27;"))).toHaveLength(3);
		expect(rows(false).split(MOVE_OFFLINE)).toHaveLength(3);
	});

	test("is a plain row again once its arena is gone, or was never read, and a drag on its way then ends as for any changed list", () => {
		const without: ShownList["arenas"][] = [undefined, {}, { "/r/api": { state: "listed", arenas: [] } }];
		for (const gone of without) {
			const shown = list({ arenas: gone });
			expect(canMove(shown, thing("arena-demo-codex-1"))).toBe(true);
			expect(whyFixed(shown, thing("arena-demo-codex-1"))).toBeNull();
			expect(structureKey(shown)).not.toBe(structureKey(list()));
		}
	});
});

test("a repository and a group are never fixed by an arena", () => {
	expect(whyFixed(list(), { kind: "repository", path: "/r/api" })).toBeNull();
	expect(whyFixed(list(), { kind: "group", id: "g" })).toBeNull();
});
