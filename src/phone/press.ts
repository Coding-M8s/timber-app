import type { Repository, Worktree } from "../shared/model";
import type { RepositoryGroup, RepositoryGroups } from "../shared/repository-groups";
import type { Movable } from "./moves";

/**
 * A press and hold on the Workspace list (issue 912): which row or header it is on, read from the data attributes the
 * list draws, and what that stands for in the list now. What the press then does, a drag or the sheet, is in
 * ./move-drag.ts (issue 913). Pure, so it is tested without a page.
 */

/** How long a finger stays down, without moving, for a press and hold. */
export const PRESS_MS = 500;
/** How far a finger may move, in pixels, before it is a scroll and not a press. */
export const PRESS_SLOP = 10;
/** How long after a release a click is still taken as the release's own. */
export const PRESS_CLICK_MS = 400;

/** What was pressed, by the identity the list gives it: a worktree by its path and its repository's, a repository by its path, a group by its id. */
export type PressTarget =
	| { kind: "worktree"; repository: string; worktree: string }
	| { kind: "repository"; repository: string }
	| { kind: "group"; group: string };

/** The part of an element `pressTarget` reads: the DOM's `closest`, and the attributes of what it finds. */
export interface PressElement {
	closest(selector: string): { getAttribute(name: string): string | null } | null;
}

/** The list's pressable parts: a worktree's item, a repository's header, and a group's header. */
export const PRESS_SELECTOR = "[data-press]";

/** What a pressed element is a part of, or null when it is part of nothing that can be pressed. */
export function pressTarget(element: PressElement | null): PressTarget | null {
	const found = element?.closest(PRESS_SELECTOR) ?? null;
	if (found === null) return null;
	const repository = found.getAttribute("data-press-repository");
	switch (found.getAttribute("data-press")) {
		case "worktree": {
			const worktree = found.getAttribute("data-press-worktree");
			return repository === null || worktree === null ? null : { kind: "worktree", repository, worktree };
		}
		case "repository": return repository === null ? null : { kind: "repository", repository };
		case "group": {
			const group = found.getAttribute("data-press-group");
			return group === null ? null : { kind: "group", group };
		}
		default: return null;
	}
}

/** The buttons that stand for their whole row or header: a hold on one may drag it, as a hold beside every button does. */
const WHOLE = ".repository-fold, .group-fold, .repository-group-name, .worktree-row";

/** Whether a hold on this element may drag its row or header. On any other button or link in it (Fetch, +, Push, an agent, a pull request) it only opens the sheet. */
export function dragsWhole(element: { closest(selector: string): { matches(selector: string): boolean } | null }): boolean {
	const control = element.closest("button, a");
	return control === null || control.matches(WHOLE);
}

/** What is pressed, as a thing that can be moved in the list. */
export function movableOf(target: PressTarget): Movable {
	if (target.kind === "worktree") return { kind: "worktree", repository: target.repository, path: target.worktree };
	return target.kind === "repository" ? { kind: "repository", path: target.repository } : { kind: "group", id: target.group };
}

/** Whether a finger moved far enough from where it went down to be a scroll. */
export const movedTooFar = (from: { x: number; y: number }, to: { x: number; y: number }): boolean => Math.hypot(to.x - from.x, to.y - from.y) > PRESS_SLOP;

/** Whether a pointer going down may start a press and hold: the first finger, a pen, or a mouse's main button. */
export function startsPress(pointer: { isPrimary: boolean; pointerType: string; button: number }): boolean {
	return pointer.isPrimary && (pointer.pointerType !== "mouse" || pointer.button === 0);
}

/** What a press is on, in the list as it is now. */
export type PressedPart =
	| { kind: "worktree"; repository: Repository; worktree: Worktree }
	| { kind: "repository"; repository: Repository }
	| { kind: "group"; group: RepositoryGroup };

/** The part a press is on, or null when it has left the list, so the sheet for it closes. */
export function pressedPart(target: PressTarget, repositories: readonly Repository[] | null, groups: RepositoryGroups): PressedPart | null {
	if (target.kind === "group") {
		const group = groups.groups.find(each => each.id === target.group);
		return group === undefined ? null : { kind: "group", group };
	}
	const repository = repositories?.find(each => each.path === target.repository);
	if (repository === undefined) return null;
	if (target.kind === "repository") return { kind: "repository", repository };
	const worktree = repository.worktrees.find(each => each.path === target.worktree);
	return worktree === undefined ? null : { kind: "worktree", repository, worktree };
}

/** What the sheet is open for, as a thing that can be moved in the list. */
export function movableOfPart(part: PressedPart): Movable {
	if (part.kind === "worktree") return { kind: "worktree", repository: part.repository.path, path: part.worktree.path };
	return part.kind === "repository" ? { kind: "repository", path: part.repository.path } : { kind: "group", id: part.group.id };
}
