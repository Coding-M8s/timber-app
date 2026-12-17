import { worktreeLabel } from "../mainview/format";
import { colorMenuItem } from "../mainview/repository-menu-format";
import { tagMenuItems } from "../mainview/worktree-menu-format";
import { messageOf } from "../shared/error-message";
import { type SidebarTags, type Tag, type TagColor, type SidebarTagsResult, describeTagColor, describeTagsProblem, headerColor, worktreeTagId } from "../shared/worktree-tags";
import type { PressedPart } from "./press";

/**
 * What the sheet of a press and hold on the Workspace list offers (issue 912): the desktop's own choices for a
 * worktree's tag and for a header's color, from the functions that build the desktop's menus, with the words of the
 * desktop's own problems. Pure, so it is tested without a page.
 */

/** One choice of the sheet: a tag or a color, always with its words, and whether it is the one now. */
export interface SheetChoice<Choice> {
	id: string;
	label: string;
	/** The color shown before the label, "none" for an empty mark, null for a choice with no mark. */
	swatch: TagColor | "none" | null;
	checked: boolean;
	choice: Choice;
}

/** What a header's choice does: sets a color or none, or opens the picker for a color of one's own. */
export type HeaderChoice = { kind: "color"; color: TagColor | null } | { kind: "custom" };

/** The words that stand for what the sheet is about: "Tag of feat-login" and "Color of timber". */
export interface SheetWords {
	title: string;
	/** What it is now, in words, so a color is never told alone. */
	note: string;
}

/** What a header is called in its sheet: the repository's name or the group's. */
export function headerName(part: Exclude<PressedPart, { kind: "worktree" }>): string {
	return part.kind === "repository" ? part.repository.name : part.group.name;
}

/** A worktree's sheet: each saved tag as a choice, the tag it has checked. */
export function tagSheet(tags: readonly Tag[], sidebarTags: SidebarTags, part: Extract<PressedPart, { kind: "worktree" }>): SheetWords & { choices: SheetChoice<string>[] } {
	const current = worktreeTagId(sidebarTags, part.repository.path, part.worktree.path);
	const choices = tagMenuItems(tags, current).map(item => ({ id: item.id, label: item.label, swatch: item.swatch ?? null, checked: item.checked === true, choice: item.id.slice("tag:".length) }));
	const now = choices.find(choice => choice.checked)?.label ?? "Work";
	return { title: `Tag of ${worktreeLabel(part.worktree)}`, note: `Tag: ${now} now.`, choices };
}

/** The target a header's color is set for. */
export function headerTarget(part: Exclude<PressedPart, { kind: "worktree" }>) {
	return part.kind === "repository" ? { kind: "repository", path: part.repository.path } as const : { kind: "group", id: part.group.id } as const;
}

/** A header's sheet: the theme's five colors, Custom..., and No color, the one it has checked. */
export function colorSheet(sidebarTags: SidebarTags, part: Exclude<PressedPart, { kind: "worktree" }>): SheetWords & { choices: SheetChoice<HeaderChoice>[]; current: TagColor | null } {
	const name = headerName(part);
	const current = headerColor(sidebarTags, headerTarget(part));
	const item = colorMenuItem<HeaderChoice>(name, current, color => ({ kind: "color", color }), { kind: "custom" });
	const choices = item.submenu.items.map(each => ({ id: each.id, label: each.label, swatch: each.swatch ?? null, checked: each.checked, choice: each.choice }));
	return { title: item.submenu.label, note: `Color: ${current === null ? "none" : describeTagColor(current)} now.`, choices, current };
}

/** Why no choice can be made while the phone is not connected. */
export const COLOR_SHEET_OFF = "Not connected to Timber, so nothing can be changed.";

/** What the sheet says when the desktop did not save a choice: the desktop's own words, or why nothing came back. */
export function saveProblem(what: "the tag" | "the color", answer: SidebarTagsResult | Error): string {
	if (answer instanceof Error) return `Could not set ${what}: ${messageOf(answer)}`;
	return answer.outcome === "saved" ? "" : describeTagsProblem(answer, what);
}

/** Runs a save of a choice: null when the desktop saved it, or what the sheet says about it (see `saveProblem`). */
export async function saveOutcome(what: "the tag" | "the color", run: () => Promise<SidebarTagsResult>): Promise<string | null> {
	try {
		const result = await run();
		return result.outcome === "saved" ? null : saveProblem(what, result);
	} catch (error) {
		return saveProblem(what, error instanceof Error ? error : new Error(String(error)));
	}
}
