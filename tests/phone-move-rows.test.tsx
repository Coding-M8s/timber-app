import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { MOVE_OFFLINE, type Movable, type ShownList } from "../src/phone/moves";
import { ColorSheet } from "../src/phone/screens/ColorSheet";
import { MoveRows, type MoveRowsProps } from "../src/phone/screens/MoveRows";
import { DEFAULT_ROW_ARRANGEMENT } from "../src/shared/row-sort";
import type { Repository } from "../src/shared/model";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";

/*
 * Move up and Move down in the sheet of a press and hold (issue 913): the way to move a repository, group, or worktree
 * without dragging. Their markup is checked here; the focus, the back gesture, and a move through it are checked in the browser (phone-move-browser.test.ts).
 */

const template = sampleRepositories[0]!;
const repo = (name: string, branches: string[] = ["main"]): Repository => ({ ...template, path: `/r/${name}`, name, worktrees: branches.map(branch => ({ ...template.worktrees[0]!, id: `${name}:${branch}`, path: `/r/${name}/${branch}`, branch })) });

const list: ShownList = {
	repositories: [repo("api", ["main", "fix", "wip"]), repo("billing"), repo("web")],
	groups: { groups: [{ id: "w", name: "Work" }, { id: "t", name: "Tools" }], membership: { "/r/api": "w", "/r/billing": "w" } },
	tags: DEFAULT_TAGS,
	sidebarTags: emptySidebarTags(), rowArrangement: DEFAULT_ROW_ARRANGEMENT,
	folded: [],
};
const ignore = () => {};

function sheet(movable: Movable, more: Partial<MoveRowsProps> = {}) {
	return renderToStaticMarkup(<MoveRows list={list} movable={movable} connected running={false} problem={null} onMove={ignore} onDismiss={ignore} {...more} />);
}

const middle: Movable = { kind: "worktree", repository: "/r/api", path: "/r/api/fix" };
const rowOf = (markup: string, id: "up" | "down") => markup.match(new RegExp(`<button[^>]*data-move-step="${id}"[^>]*>.*?</button>`))![0];

describe("Move up and Move down in a thing's sheet", () => {
	test("come after the tags, in one modal dialog that can take the focus, with where the thing is now in a polite live line, and Close", () => {
		const repository = list.repositories[0]!;
		const markup = renderToStaticMarkup(<ColorSheet part={{ kind: "worktree", repository, worktree: repository.worktrees[1]! }} tags={DEFAULT_TAGS} sidebarTags={emptySidebarTags()} engine={{} as never} connected move={{ list, running: false, problem: null, onMove: ignore, onDismiss: ignore }} pullRequests={undefined} onCleanUp={ignore} onRemove={ignore} onClose={ignore} />);
		expect(markup).toContain('role="dialog" aria-modal="true" tabindex="-1" aria-label="Tag of fix"');
		expect(markup).toContain('aria-live="polite" data-move-here="true">Place: 2 of 3</p>');
		expect(markup.lastIndexOf("data-choice=")).toBeLessThan(markup.indexOf("data-move-step="));
		expect(markup.match(/data-move-step=/g)).toHaveLength(2);
		expect(markup).toContain(">Close</button>");
	});

	test("has Move up and Move down, each saying where the move would put the thing", () => {
		const markup = sheet(middle);
		expect(rowOf(markup, "up")).toContain("Move up");
		expect(rowOf(markup, "up")).toContain("Before main");
		expect(rowOf(markup, "down")).toContain("Move down");
		expect(rowOf(markup, "down")).toContain("To the end");
		expect(rowOf(markup, "up")).toContain('aria-disabled="false"');
	});

	test("says Already at the top or the bottom at an end, and the row is aria-disabled, never disabled, so the focus stays", () => {
		const top = sheet({ kind: "worktree", repository: "/r/api", path: "/r/api/main" });
		expect(rowOf(top, "up")).toContain("Already at the top");
		expect(rowOf(top, "up")).toContain('aria-disabled="true"');
		expect(rowOf(top, "down")).toContain('aria-disabled="false"');
		const bottom = sheet({ kind: "worktree", repository: "/r/api", path: "/r/api/wip" });
		expect(rowOf(bottom, "down")).toContain("Already at the bottom");
		expect(top).not.toMatch(/\bdisabled(?!=)|disabled=""/);
	});

	test("while the desktop sorts, a worktree says why in place of both moves, and a repository keeps them (issue 1635)", () => {
		const sorted: ShownList = { ...list, rowArrangement: { groupByTag: true, sort: "name" } };
		const markup = sheet(middle, { list: sorted });
		expect(markup).toContain('data-move-sorted="true">Sorted by Name on the desktop, so rows do not move. Choose My order there to move them.</p>');
		expect(markup).not.toContain("data-move-step");
		const repository = sheet({ kind: "repository", path: "/r/billing" }, { list: sorted });
		expect(repository).not.toContain("data-move-sorted");
		expect(repository.match(/data-move-step=/g)).toHaveLength(2);
	});

	test("a repository's and a group's places are named as the desktop names them", () => {
		const repository = sheet({ kind: "repository", path: "/r/billing" });
		expect(rowOf(repository, "up")).toContain("Before api");
		expect(rowOf(repository, "down")).toContain("Into Tools");
		expect(sheet({ kind: "group", id: "w" })).toContain(">Place: 1 of 2</p>");
		expect(rowOf(sheet({ kind: "group", id: "w" }), "up")).toContain("Already at the top");
	});

	test("while not connected both rows say why and are off, and no move is offered", () => {
		const markup = sheet(middle, { connected: false });
		for (const id of ["up", "down"] as const) {
			expect(rowOf(markup, id)).toContain(MOVE_OFFLINE);
			expect(rowOf(markup, id)).toContain('aria-disabled="true"');
		}
	});

	test("while a move runs both rows are off", () => {
		const markup = sheet(middle, { running: true });
		expect(rowOf(markup, "up")).toContain('aria-disabled="true"');
		expect(rowOf(markup, "down")).toContain('aria-disabled="true"');
	});

	test("a problem from a move is an alert inside the sheet with Dismiss", () => {
		const markup = sheet(middle, { problem: "Could not save the move: nope" });
		expect(markup).toMatch(/<p class="repository-problem" role="alert" data-problem="move">Could not save the move: nope<button[^>]*data-action="dismiss"/);
		expect(sheet(middle)).not.toContain('role="alert"');
	});
});
