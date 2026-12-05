import type { SearchItem } from "./settings-search-format";

/**
 * Finding a result of the Settings search (./settings-search-format.ts) in
 * its section's panel, to scroll to it and give its setting the keyboard.
 * It reads only the parts of the page named below, so it can be tested
 * without a window.
 */

/** The parts of an element this reads. A label element also has its `control`. */
export interface TargetNode {
	readonly childNodes: ArrayLike<{ readonly nodeType: number; readonly textContent: string | null }>;
	querySelectorAll(selectors: string): ArrayLike<TargetNode>;
	closest(selectors: string): TargetNode | null;
	readonly control?: TargetNode | null;
	readonly disabled?: boolean;
	scrollIntoView?(options: ScrollIntoViewOptions): void;
	focus?(options?: FocusOptions): void;
}

/** Where a setting's or a group's words are drawn in a section. */
const LABELS = ".settings-group-title, .phone-subtitle, .field-label, legend, .check-text, label > span";
const GROUP_TITLES = ".settings-group-title";
/** What holds a group of settings: a `SettingsGroup`, or one of Timber's groups, each its own form. */
const GROUPS = '[role="group"], form';
const CONTROLS = 'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])';
/** A choice's chosen option, which takes the keyboard before the others, as Tab gives it. */
const CHOSEN = "input:checked:not([disabled])";
const TEXT_NODE = 3;

/** The text an element holds itself, not in the elements inside it, such as a switch's label without its hint. */
export function ownText(node: TargetNode): string {
	let text = "";
	for (let index = 0; index < node.childNodes.length; index += 1) {
		const child = node.childNodes[index]!;
		if (child.nodeType === TEXT_NODE) text += child.textContent ?? "";
	}
	return text.trim();
}

function firstWithText(root: TargetNode, selectors: string, text: string): TargetNode | null {
	const found = root.querySelectorAll(selectors);
	for (let index = 0; index < found.length; index += 1) {
		if (ownText(found[index]!) === text) return found[index]!;
	}
	return null;
}

/**
 * The control that takes the keyboard for a label: the one a `<label>`
 * names, else in the label's choice or field, the chosen option first, else
 * the first in `scope`. Null when there is none to take it.
 */
export function controlOf(node: TargetNode, scope: TargetNode): TargetNode | null {
	const label = node.closest("label");
	// A disabled control cannot take the keyboard, such as the interval while background fetching is off.
	if (label?.control && !label.control.disabled) return label.control;
	const holder = node.closest("fieldset, .field") ?? node.closest(GROUPS) ?? scope;
	return holder.querySelectorAll(CHOSEN)[0] ?? holder.querySelectorAll(CONTROLS)[0] ?? null;
}

/** What a search result is on screen: `node` to scroll to, `control` to focus, and whether it is the label itself or, while that is hidden, its group. */
export interface FoundSetting {
	node: TargetNode;
	control: TargetNode | null;
	exact: boolean;
}

/**
 * A search result in its section's `panel`: its label, looked for in its
 * group when it has one, so a label that two groups share is found in the
 * right one. While the label is not shown, such as Jira's fields with
 * another tracker chosen, its group's heading stands in. Null when neither
 * shows, such as while Timber reads its settings.
 */
export function findSetting(panel: TargetNode, item: SearchItem): FoundSetting | null {
	const title = item.group === undefined ? null : firstWithText(panel, GROUP_TITLES, item.group);
	const scope = title?.closest(GROUPS) ?? panel;
	const label = firstWithText(scope, LABELS, item.label);
	if (label !== null) return { node: label, control: controlOf(label, scope), exact: true };
	if (title === null) return null;
	return { node: title, control: scope.querySelectorAll(CONTROLS)[0] ?? null, exact: false };
}

/**
 * Show what `findSetting` found: scroll it to the middle of its panel and
 * give its control the keyboard. Answers whether a control took it, so the
 * dialog can give it to the section's entry in the list otherwise.
 */
export function revealSetting(found: FoundSetting): boolean {
	found.node.scrollIntoView?.({ block: "center" });
	if (!found.control?.focus) return false;
	found.control.focus({ preventScroll: true });
	return true;
}

/**
 * Show a picked result in its section's `panel` (`findSetting`,
 * `revealSetting`), and give the keyboard to the section's entry in the
 * list (`focusEntry`) when nothing in the section takes it. Answers whether
 * the setting itself was found; while only its group, or nothing, shows,
 * the dialog calls `showWhenDrawn` as the panel changes.
 */
export function showPicked(panel: TargetNode, item: SearchItem, focusEntry: () => void): boolean {
	const found = findSetting(panel, item);
	if (found === null || !revealSetting(found)) focusEntry();
	return found?.exact ?? false;
}

/** Once the setting a picked result names is drawn, show it as `showPicked` does. Answers whether it was. */
export function showWhenDrawn(panel: TargetNode, item: SearchItem, focusEntry: () => void): boolean {
	const found = findSetting(panel, item);
	if (!found?.exact) return false;
	if (!revealSetting(found)) focusEntry();
	return true;
}

/** Watch the shown section for changes, calling `onChange` on each, until the answer is called. */
export type WatchPanel = (onChange: () => void) => () => void;

/** The parts of a section's entry in the list this uses. */
export interface EntryNode {
	focus(): void;
	scrollIntoView?(options: ScrollIntoViewOptions): void;
}

/**
 * Once a picked result's section shows: bring the section's entry in the
 * list into sight, as it was before the search, then show the result
 * (`showPicked`). A section's own result gives its entry the keyboard, as a
 * click on it does. While only the setting's group shows, or nothing yet,
 * such as while Timber reads its settings, it watches the panel until the
 * setting is drawn. Answers how to stop watching, or undefined when there
 * is nothing to watch for.
 */
export function followPick(panel: TargetNode | null, item: SearchItem | null, entry: EntryNode | null, watch: WatchPanel): (() => void) | undefined {
	if (panel === null) return undefined;
	entry?.scrollIntoView?.({ block: "nearest" });
	const focusEntry = () => entry?.focus();
	if (item === null) {
		focusEntry();
		return undefined;
	}
	if (showPicked(panel, item, focusEntry)) return undefined;
	const stop = watch(() => {
		if (showWhenDrawn(panel, item, focusEntry)) stop();
	});
	return stop;
}

/** What `closest` this reads of a key's target. */
interface KeyTarget {
	closest(selectors: string): unknown;
}

const isKeyTarget = (target: unknown): target is KeyTarget => typeof target === "object" && target !== null && "closest" in target;

/**
 * Where a key was pressed, for `takesSearchFocusKey`: in a shortcut field of
 * Settings, Shortcuts, or in a dialog shown over Settings, `dialog`. A key
 * with no element, such as one heard by the page itself, is Settings'.
 */
export function searchKeyPlace(target: unknown, dialog: unknown): { shortcutField: boolean; otherDialog: boolean } {
	if (!isKeyTarget(target)) return { shortcutField: false, otherDialog: false };
	const inDialog = target.closest("dialog") ?? dialog;
	return { shortcutField: target.closest(".shortcut-field") !== null, otherDialog: inDialog !== dialog };
}
