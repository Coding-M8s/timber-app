import { type KeyboardEvent, type MouseEvent, type ReactNode, useState } from "react";
import type { ChangesSection } from "../../shared/changes-sections";
import { changesSectionEntries, changesSectionShown } from "../changes-sections-format";
import { CHOPS_PANEL_ID } from "../chops-panel-format";
import { useAppState, useStore } from "../store/react";
import type { AppStore } from "../store/store";
import { opensWorktreeMenu } from "../worktree-menu-format";
import { underBox } from "./ChopsPanel";
import type { PanelMenuItem } from "./SidePanelStates";
import { type MenuEntry, WorktreeMenu } from "./WorktreeMenu";

/*
 * The list that shows and hides the sections at the foot of the Changes view
 * (issue 1110): its entries in the view's ⋯ menu, and the menu a right-click,
 * Shift+F10, or the Menu key opens on a section's heading.
 */

const MENU_LABEL = "Sections of the Changes view";

/** Show a hidden section, or hide a shown one, as it is when chosen. Answers whether it shows now. */
function toggleSection(store: AppStore, section: ChangesSection): boolean {
	const shown = !changesSectionShown(store.getState(), section);
	void store.setChangesSectionShown(section, shown);
	return shown;
}

/** The sections as entries of the view's ⋯ menu. */
export function sectionPanelItems(store: AppStore, notes: number): PanelMenuItem[] {
	return changesSectionEntries(store.getState(), notes).map(({ id, ...entry }) => ({ ...entry, onSelect: () => void toggleSection(store, id) }));
}

/** The sections as entries of a heading's menu. */
export function sectionMenuEntries(entries: ReturnType<typeof changesSectionEntries>): MenuEntry<ChangesSection>[] {
	return entries.map(entry => ({ ...entry, checkbox: true, disabled: false, note: null, description: null }));
}

/** What a section's heading takes to open the menu. */
export interface SectionHeadProps {
	"data-section-head": ChangesSection;
	onContextMenu: (event: MouseEvent<HTMLElement>) => void;
	onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}

interface OpenMenu {
	section: ChangesSection;
	at: { left: number; top: number };
	byKey: boolean;
}

/** What folds a section, which has the keyboard's stop in its heading. */
function foldButton(section: ChangesSection): HTMLElement | null {
	return document.querySelector<HTMLElement>(`[data-section-head="${section}"] button[aria-expanded]`);
}

/** The headings' menu: what each heading takes, and the menu while it is open, which goes beside the panel's body so no list cuts it. */
export function useSectionMenu(notes: number): { head: (section: ChangesSection) => SectionHeadProps; menu: ReactNode } {
	const store = useStore();
	const state = useAppState();
	const [open, setOpen] = useState<OpenMenu | null>(null);

	const head = (section: ChangesSection): SectionHeadProps => ({
		"data-section-head": section,
		onContextMenu: event => {
			event.preventDefault();
			// A browser may follow Shift+F10 with a contextmenu event; the menu the key opened stays where it is.
			if (open?.byKey) return;
			setOpen({ section, at: { left: event.clientX, top: event.clientY }, byKey: false });
		},
		onKeyDown: event => {
			if (!opensWorktreeMenu(event)) return;
			event.preventDefault();
			setOpen({ section, at: underBox(foldButton(section)?.getBoundingClientRect()), byKey: true });
		},
	});

	const menu = open !== null && (
		<WorktreeMenu
			label={MENU_LABEL}
			items={sectionMenuEntries(changesSectionEntries(state, notes))}
			at={open.at}
			onClose={backToHead => {
				setOpen(null);
				if (backToHead) foldButton(open.section)?.focus();
			}}
			onChoose={section => {
				// A heading that hides itself takes the keyboard with it, so ⋯, which brings it back, has it instead.
				if (!toggleSection(store, section) && section === open.section) document.querySelector<HTMLElement>(`#${CHOPS_PANEL_ID} .side-panel-more`)?.focus();
			}}
		/>
	);
	return { head, menu };
}
