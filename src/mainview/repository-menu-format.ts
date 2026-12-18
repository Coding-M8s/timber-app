import { MAX_GROUP_DEPTH, type RepositoryGroup, type RepositoryGroups, depthOf, descendantsOf, groupLabel, moveGroupAmong, preorder, stepGroupAmongSiblings } from "../shared/repository-groups";
import { DELETE_GROUP_HINT, GROUP_TOO_DEEP, REMOVE_REPOSITORY_HINT, describeGroupNameThere } from "./format";
import type { WorktreeMenuItem } from "./worktree-menu-format";
import { TAG_COLOR_NUMBERS, type TagColor, describeTagColor, isCustomTagColor } from "../shared/worktree-tags";

/**
 * Words and rules for the menu a repository header opens, from its More
 * button, a right-click, or the keyboard, and for the menu of a group header.
 * Pure, so they can be tested without a window. The keys that open and move
 * through them are the worktree menu's (see `opensWorktreeMenu` and
 * `worktreeMenuKeyAction` in worktree-menu-format.ts).
 */

export type RepositoryMenuChoice =
	| { kind: "clean-up-merged" }
	| { kind: "place"; group: string }
	| { kind: "new-group" }
	| { kind: "take-out" }
	| { kind: "icon" }
	/** Pick a color for the header, or null for none. The Color entry itself only opens its menu. */
	| { kind: "color"; color: TagColor | null }
	/** Open the header's color dialog, to pick a color of one's own (issue 531). */
	| { kind: "custom-color" }
	/** Open Settings, Repository, on this repository (issue 603). */
	| { kind: "settings" }
	| { kind: "remove" };

export interface RepositoryMenuItem {
	id: string;
	label: string;
	/** What the entry does, for assistive technology. Menu entries have no tooltip. */
	description?: string | null;
	/** A disabled entry does nothing, and says why in `note`, shown under it. */
	disabled?: boolean;
	note?: string | null;
	/** A tag color before the label, or "none" for No color. */
	swatch?: TagColor | "none";
	checked?: boolean;
	/** The entries of the menu this one opens beside it. */
	submenu?: { label: string; items: readonly RepositoryMenuItem[] };
	choice: RepositoryMenuChoice;
}

/**
 * The Color entry of a header's menu (issue 409) and its menu: the theme's
 * five tag colors, by number, Custom..., which opens the color picker
 * (issue 531), and No color, with the current one checked. A header has no
 * color until one is picked.
 */
export function colorMenuItem<Choice>(name: string, current: TagColor | null, choice: (color: TagColor | null) => Choice, custom: Choice): { id: string; label: string; description: string; choice: Choice; submenu: { label: string; items: { id: string; label: string; swatch?: TagColor | "none"; checked: boolean; choice: Choice }[] } } {
	const own = isCustomTagColor(current) ? current : null;
	return {
		id: "color",
		label: "Color",
		description: `Choose the color of the header of ${name}. ${current === null ? "It has none now." : `It is ${describeTagColor(current).toLowerCase()} now.`}`,
		// Choosing the entry itself only opens its menu.
		choice: choice(current),
		submenu: {
			label: `Color of ${name}`,
			items: [
				...TAG_COLOR_NUMBERS.map(color => ({ id: `color-${color}`, label: describeTagColor(color), swatch: color, checked: current === color, choice: choice(color) })),
				{ id: "color-custom", label: "Custom...", ...(own === null ? {} : { swatch: own }), checked: own !== null, choice: custom },
				{ id: "color-none", label: "No color", swatch: "none" as const, checked: current === null, choice: choice(null) },
			],
		},
	};
}

/**
 * The entries of a repository's menu: Clean up merged first, when the
 * sidebar gives it (see `cleanUpMenuItems` in worktree-menu-format.ts),
 * then one per group it can go to, in the order shown, each named with the
 * groups around it ("Work › Client A"), then New group..., Take out of its
 * group when it is in one, Icon..., Color when given, Settings..., which
 * opens Settings, Repository, on it, and Remove from the list last.
 */
export function repositoryMenuItems(groups: RepositoryGroups, repository: string, cleanUp?: WorktreeMenuItem, color?: { name: string; current: TagColor | null }): RepositoryMenuItem[] {
	const own = groups.groups.find(group => Object.hasOwn(groups.membership, repository) && group.id === groups.membership[repository]) ?? null;
	const places: RepositoryMenuItem[] = preorder(groups.groups)
		.filter(group => group !== own)
		.map(group => ({ id: `place-${group.id}`, label: `${own ? "Move" : "Add"} to ${groupLabel(groups.groups, group.id)}`, choice: { kind: "place", group: group.id } }));
	return [
		...(cleanUp ? [{ id: cleanUp.id, label: cleanUp.label, description: cleanUp.description, disabled: cleanUp.disabled, note: cleanUp.note, choice: { kind: "clean-up-merged" } } satisfies RepositoryMenuItem] : []),
		...places,
		{ id: "new-group", label: "New group...", choice: { kind: "new-group" } },
		...(own ? [{ id: "take-out", label: `Take out of ${own.name}`, choice: { kind: "take-out" } } satisfies RepositoryMenuItem] : []),
		{ id: "icon", label: "Icon...", description: "Set, change, or remove the icon before its name", choice: { kind: "icon" } },
		...(color ? [colorMenuItem<RepositoryMenuChoice>(color.name, color.current, picked => ({ kind: "color", color: picked }), { kind: "custom-color" })] : []),
		{ id: "settings", label: "Settings...", description: REPOSITORY_SETTINGS_HINT, choice: { kind: "settings" } },
		{ id: "remove", label: "Remove from the list", description: REMOVE_REPOSITORY_HINT, choice: { kind: "remove" } },
	];
}

export type GroupMenuChoice = { kind: "clean-up-merged" } | { kind: "rename" } | { kind: "icon" } | { kind: "color"; color: TagColor | null } | { kind: "custom-color" } | { kind: "new-subgroup" } | { kind: "step"; step: -1 | 1 } | { kind: "move"; parent: string | null } | { kind: "delete" };

export interface GroupMenuItem {
	id: string;
	label: string;
	/** What the entry does, for assistive technology. Menu entries have no tooltip. */
	description?: string | null;
	/** A disabled entry does nothing, and says why in `note`, shown under it. */
	disabled?: boolean;
	note?: string | null;
	swatch?: TagColor | "none";
	checked?: boolean;
	submenu?: { label: string; items: readonly GroupMenuItem[] };
	choice: GroupMenuChoice;
}

/**
 * The entries of a group header's menu: Clean up merged first, when the
 * sidebar gives it (`groupCleanUpMenuItem` in worktree-menu-format.ts), for
 * every repository in the group and its subgroups (issue 690), then Rename, Icon..., New subgroup..., Move up and
 * Move down among the groups with the same parent, each only where there is a
 * place to go, then Move into each other group it can go inside, in the order shown and named with
 * the groups around it, then Move to the top level when it sits inside one,
 * and Delete group last. The group itself, its own subgroups, and the group
 * it is in already are left out. A place it cannot go, past the deepest level
 * or beside a group with its name, shows disabled with the reason. Deleting
 * never asks, because it only ungroups.
 */
export function groupMenuItems(groups: readonly RepositoryGroup[], id: string, color?: TagColor | null, cleanUp?: WorktreeMenuItem): GroupMenuItem[] {
	const group = groups.find(known => known.id === id);
	const inside = new Set([id, ...descendantsOf(groups, id)]);
	const why = (parent: string | null): { disabled?: true; note?: string } => {
		const moved = moveGroupAmong(groups, id, parent, null);
		if (moved.outcome === "too-deep") return { disabled: true, note: GROUP_TOO_DEEP };
		if (moved.outcome === "name-taken") return { disabled: true, note: describeGroupNameThere(moved.name) };
		return {};
	};
	const into: GroupMenuItem[] = preorder(groups)
		.filter(target => !inside.has(target.id) && target.id !== group?.parent)
		.map(target => ({ id: `move-${target.id}`, label: `Move into ${groupLabel(groups, target.id)}`, ...why(target.id), choice: { kind: "move", parent: target.id } }));
	const deepest = depthOf(groups, id) >= MAX_GROUP_DEPTH;
	return [
		...(cleanUp ? [{ id: cleanUp.id, label: cleanUp.label, description: cleanUp.description, disabled: cleanUp.disabled, note: cleanUp.note, choice: { kind: "clean-up-merged" } } satisfies GroupMenuItem] : []),
		{ id: "rename", label: "Rename", choice: { kind: "rename" } },
		{ id: "icon", label: "Icon...", description: "Set, change, or remove the icon before its name", choice: { kind: "icon" } },
		...(color !== undefined ? [colorMenuItem<GroupMenuChoice>(group?.name ?? "the group", color, picked => ({ kind: "color", color: picked }), { kind: "custom-color" })] : []),
		{ id: "new-subgroup", label: "New subgroup...", ...(deepest ? { disabled: true, note: GROUP_TOO_DEEP } : {}), choice: { kind: "new-subgroup" } },
		...(stepGroupAmongSiblings(groups, id, -1) ? [{ id: "move-up", label: "Move up", choice: { kind: "step", step: -1 } } satisfies GroupMenuItem] : []),
		...(stepGroupAmongSiblings(groups, id, 1) ? [{ id: "move-down", label: "Move down", choice: { kind: "step", step: 1 } } satisfies GroupMenuItem] : []),
		...into,
		...(group?.parent !== undefined ? [{ id: "move-top", label: "Move to the top level", ...why(null), choice: { kind: "move", parent: null } } satisfies GroupMenuItem] : []),
		{ id: "delete", label: "Delete group", description: DELETE_GROUP_HINT, choice: { kind: "delete" } },
	];
}

export type ArenaMenuChoice = { kind: "color"; color: TagColor | null } | { kind: "custom-color" };

/**
 * The entries of an arena header's menu (issue 891): only Color, the same
 * menu as a repository's or a group's header, with the arena named as its
 * header names it ("Arena login-fix").
 */
export function arenaMenuItems(title: string, current: TagColor | null) {
	return [colorMenuItem<ArenaMenuChoice>(title, current, picked => ({ kind: "color", color: picked }), { kind: "custom-color" })];
}

/** What Settings... in a repository's menu does, for assistive technology. */
export const REPOSITORY_SETTINGS_HINT = "Opens Settings, Repository, with the settings Timber keeps for this repository.";

/** The name of a repository's menu, for assistive technology. */
export const describeRepositoryMenu = (name: string) => `Actions for ${name}`;

/** The name of a group's menu, for assistive technology. */
export const describeGroupMenu = (name: string) => `Actions for group ${name}`;

/** The name of an arena's menu, for assistive technology, from the arena's title ("Arena login-fix"). */
export const describeArenaMenu = (title: string) => `Actions for ${title}`;
