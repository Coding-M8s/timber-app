import type { TagColor } from "../../shared/worktree-tags";
import { type MenuEntry, WorktreeMenu } from "./WorktreeMenu";

/** An entry of a repository's menu or of a group's menu, with what choosing it means. */
export interface ChoiceItem<Choice> {
	id: string;
	label: string;
	/** What the entry does, for assistive technology. Menu entries have no tooltip. */
	description?: string | null;
	disabled?: boolean;
	note?: string | null;
	/** A tag color before the label, or "none" for No color. */
	swatch?: TagColor | "none";
	/** Set for an entry of a choice of one: whether it is the one chosen now. */
	checked?: boolean;
	/** Set for an entry that is on or off by itself, as a filter is: `checked` says which. */
	checkbox?: boolean;
	/** Set for an entry the menu draws a line after. */
	separatorAfter?: boolean;
	/** The entries of the menu this one opens beside it. Choosing this entry itself only opens it. */
	submenu?: { label: string; items: readonly ChoiceItem<Choice>[] };
	choice: Choice;
}

/** The entries as the menu draws them. An entry is enabled, with no note, unless it says otherwise. */
export function repositoryMenuEntries(items: readonly ChoiceItem<unknown>[]): MenuEntry<string>[] {
	return items.map(item => ({
		id: item.id,
		label: item.label,
		disabled: item.disabled ?? false,
		note: item.note ?? null,
		description: item.description ?? null,
		...(item.swatch === undefined ? {} : { swatch: item.swatch }),
		...(item.checked === undefined ? {} : { checked: item.checked }),
		...(item.checkbox === undefined ? {} : { checkbox: item.checkbox }),
		...(item.separatorAfter === undefined ? {} : { separatorAfter: item.separatorAfter }),
		...(item.submenu === undefined ? {} : { submenu: { label: item.submenu.label, items: repositoryMenuEntries(item.submenu.items) } }),
	}));
}

interface RepositoryMenuProps<Choice> {
	/** The menu's name, such as "Actions for timber". */
	label: string;
	items: readonly ChoiceItem<Choice>[];
	at: { left: number; top: number };
	/** Puts the menu away. `backToOpener` gives the keyboard back to the header that opened it. */
	onClose: (backToOpener: boolean) => void;
	/** An entry was chosen. The menu is already closed and the header has the keyboard back. */
	onChoose: (choice: Choice) => void;
}

/**
 * A repository header's menu, or a group header's, open. It is the worktree
 * row's menu with other entries, so it is placed, moved through, and put away
 * the same way: the arrows, Home, and End move and wrap; Escape and Tab give
 * the keyboard back; a click elsewhere, scrolling, resizing, or leaving the
 * window put it away.
 */
export function RepositoryMenu<Choice>({ label, items, at, onClose, onChoose }: RepositoryMenuProps<Choice>) {
	return (
		<WorktreeMenu
			label={label}
			items={repositoryMenuEntries(items)}
			at={at}
			onClose={onClose}
			onChoose={id => {
				const item = items.flatMap(candidate => [candidate, ...(candidate.submenu?.items ?? [])]).find(candidate => candidate.id === id);
				if (item) onChoose(item.choice);
			}}
		/>
	);
}
