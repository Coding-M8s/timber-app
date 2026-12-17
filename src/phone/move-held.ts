import type { Boxes, DropMark } from "./move-drag";
import type { Movable } from "./moves";

/**
 * What the Workspace list's drag reads from the page (issue 913): the boxes of what is drawn, the buttons the focus goes
 * back to, and the attributes that show a lifted thing and its drop mark. The page's pieces are found by the `data-press`
 * attributes a press is found by (./press.ts). Kept apart from the state machine in ./move-drag.ts, which never touches
 * the page.
 */

const GROUP_HEADS = '[data-press="group"]';
const REPOSITORY_HEADS = '[data-press="repository"]';

const boxOf = (element: Element) => {
	const { top, height } = element.getBoundingClientRect();
	return { top, height };
};

/** The elements of the list with this attribute, by its value. */
function byAttribute(scroller: ParentNode, selector: string, attribute: string): Map<string, Element> {
	return new Map([...scroller.querySelectorAll(selector)].map(element => [element.getAttribute(attribute) ?? "", element]));
}

/** The boxes of what is drawn now, read when asked: a repository's whole section by its path, a group's header row as `group:<id>`, and a repository's worktree rows. */
export function boxesOf(scroller: ParentNode): Boxes {
	return {
		named(name) {
			const found = name.startsWith("group:")
				? byAttribute(scroller, GROUP_HEADS, "data-press-group").get(name.slice("group:".length))
				: byAttribute(scroller, "section[data-repository]", "data-repository").get(name);
			return found === undefined ? undefined : boxOf(found);
		},
		worktrees(repository) {
			const section = byAttribute(scroller, "section[data-repository]", "data-repository").get(repository);
			return [...(section?.querySelectorAll("[data-worktree-path]") ?? [])].map(row => ({ ...boxOf(row), path: row.getAttribute("data-worktree-path") ?? "" }));
		},
	};
}

/** A thing's own name: a group's id, or the path of a repository or worktree. */
const idOf = (movable: Movable): string => (movable.kind === "group" ? movable.id : movable.path);

/** What the list draws of a drag: the thing lifted, and where it would land. */
export interface DragLook {
	lifted: Movable | null;
	mark: DropMark | null;
}

export const NO_DRAG: DragLook = { lifted: null, mark: null };

/** The attributes a thing in the list carries: `data-lifted` while it is the one lifted, and `data-drop` while the mark is on it. */
export function dragAttributes(look: DragLook, thing: { kind: "repository" | "group" | "worktree"; id: string }): { "data-lifted"?: true; "data-drop"?: string } {
	const lifted = look.lifted !== null && look.lifted.kind === thing.kind && idOf(look.lifted) === thing.id;
	const marked = look.mark !== null && look.mark.on === thing.kind && look.mark.id === thing.id;
	return { ...(lifted ? { "data-lifted": true as const } : {}), ...(marked ? { "data-drop": look.mark!.drop } : {}) };
}

/** What names a thing's More button, which is hidden until it has the focus: its kind and its path or id. */
export const moveKey = (movable: Movable): string => `${movable.kind}:${idOf(movable)}`;

/** The More button of a thing, or null while it is not drawn. */
export function moreOf(scroller: ParentNode, movable: Movable): HTMLElement | null {
	const found = byAttribute(scroller, "[data-move]", "data-move").get(moveKey(movable));
	return found instanceof HTMLElement ? found : null;
}

/** What shows each kind of thing, and the attribute that names it. */
const SHOWN = {
	worktree: ["[data-worktree-path]", "data-worktree-path"],
	repository: [REPOSITORY_HEADS, "data-press-repository"],
	group: [GROUP_HEADS, "data-press-group"],
} as const;

/** What shows the thing: a worktree's item, or a repository's or group's header. Null while it is not drawn. */
export function shownAs(scroller: ParentNode, movable: Movable): Element | null {
	const [selector, attribute] = SHOWN[movable.kind];
	return byAttribute(scroller, selector, attribute).get(idOf(movable)) ?? null;
}
