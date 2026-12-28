import { type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode, useEffect, useState } from "react";
import { CHANGES_SECTION_ORDER, type ChangesSection } from "../../shared/changes-sections";
import { sameOwnOrder } from "../../shared/own-order";
import { CHANGES_SECTIONS, type ChangesSectionEntry, changesSectionEntries, changesSectionShown, shownChangesSections } from "../changes-sections-format";
import { CHOPS_PANEL_ID } from "../chops-panel-format";
import { describeOrderMove, orderDropEdge, orderMoves } from "../own-order-format";
import { useAppState, useStore } from "../store/react";
import { shownSectionOrder } from "../store/state";
import type { AppStore } from "../store/store";
import { opensWorktreeMenu } from "../worktree-menu-format";
import { underBox } from "./ChopsPanel";
import { useOrderDrag } from "./order-drag";
import type { PanelMenuItem } from "./SidePanelStates";
import { type MenuEntry, WorktreeMenu } from "./WorktreeMenu";

/*
 * The headings of the sections at the foot of the Changes view: the list that
 * shows and hides the sections (issue 1110), as entries of the view's ⋯ menu
 * and in the menu a right-click, Shift+F10, or the Menu key opens on a
 * heading, and the person's own order of them (issue 1216), by dragging a
 * heading or with Move up and Move down in its menu.
 */

const MENU_LABEL = "Sections of the Changes view";
export const RESET_SECTION_ORDER_LABEL = "Reset order";

/** Show a hidden section, or hide a shown one, as it is when chosen. Answers whether it shows now. */
function toggleSection(store: AppStore, section: ChangesSection): boolean {
	const shown = !changesSectionShown(store.getState(), section);
	void store.setChangesSectionShown(section, shown);
	return shown;
}

/** The sections as entries of the view's ⋯ menu, in the view's order, and Reset order after them. */
export function sectionPanelItems(store: AppStore, notes: number, resetOrder: () => void): PanelMenuItem[] {
	const state = store.getState();
	const entries = changesSectionEntries(state, notes);
	return [
		...entries.map(({ id, ...entry }, index) => ({ ...entry, separatorAfter: index === entries.length - 1, onSelect: () => void toggleSection(store, id) })),
		{
			label: RESET_SECTION_ORDER_LABEL,
			unavailable: sameOwnOrder(shownSectionOrder(state), CHANGES_SECTION_ORDER) ? "The sections are in their default order." : null,
			onSelect: resetOrder,
		},
	];
}

/** An entry of a heading's menu: a section to show or hide, or a way for this one to go. */
type MoveLabel = "Move up" | "Move down";
type SectionMenuId = ChangesSection | MoveLabel;

const isMove = (id: SectionMenuId): id is MoveLabel => id === "Move up" || id === "Move down";

/** A heading's menu: the ways it can go, then the sections to show or hide. */
export function sectionMenuEntries(entries: readonly ChangesSectionEntry[], moves: readonly MoveLabel[]): MenuEntry<SectionMenuId>[] {
	const plain = { disabled: false, note: null, description: null };
	return [
		...moves.map((label, index) => ({ ...plain, id: label, label, separatorAfter: index === moves.length - 1 })),
		...entries.map(entry => ({ ...plain, ...entry, checkbox: true })),
	];
}

/** What a section's heading takes to open the menu and to be dragged. */
export interface SectionHeadProps {
	"data-section-head": ChangesSection;
	/** Set while it is dragged; the styles fade its section. */
	"data-dragging"?: true | undefined;
	/** Set while the dragged one would land before or after its section; the styles draw the line. */
	"data-drop"?: "before" | "after" | undefined;
	onContextMenu: (event: MouseEvent<HTMLElement>) => void;
	onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
	onPointerDown: (event: PointerEvent<HTMLElement>) => void;
	onPointerMove: (event: PointerEvent<HTMLElement>) => void;
	onPointerUp: (event: PointerEvent<HTMLElement>) => void;
	onPointerCancel: () => void;
	onClickCapture: (event: MouseEvent<HTMLElement>) => void;
}

interface OpenMenu {
	section: ChangesSection;
	at: { left: number; top: number };
	byKey: boolean;
}

const headOf = (section: ChangesSection) => document.querySelector<HTMLElement>(`[data-section-head="${section}"]`);

/** What folds a section, which has the keyboard's stop in its heading. */
function foldButton(section: ChangesSection): HTMLElement | null {
	return headOf(section)?.querySelector<HTMLElement>("button[aria-expanded]") ?? null;
}

/** ⋯ in the view's header, which has the keyboard once what had it went. */
const focusMore = () => document.querySelector<HTMLElement>(`#${CHOPS_PANEL_ID} .side-panel-more`)?.focus();

/** Whether a press is on one of a heading's own controls, such as Send review… or the graph's switch, and not on what folds it: that one drags nothing. */
function pressesControl(target: EventTarget): boolean {
	const control = target instanceof Element ? target.closest("button, label, input") : null;
	return control !== null && !control.hasAttribute("aria-expanded");
}

/** Moving a section: its drag, and what a screen reader hears of the last move. */
function useSectionMoves(sections: readonly ChangesSection[]) {
	const store = useStore();
	const [moved, setMoved] = useState<{ section: ChangesSection | null; said: string }>({ section: null, said: "" });
	const move = (section: ChangesSection, order: ChangesSection[]) => {
		setMoved({ section, said: describeOrderMove(order, section, CHANGES_SECTIONS[section].title) });
		void store.arrangeChangesSections(order);
	};
	// In a short window the foot scrolls: the heading that moved stays in sight.
	useEffect(() => {
		if (moved.section !== null) headOf(moved.section)?.scrollIntoView({ block: "nearest" });
	}, [moved]);
	const { drag, on, endsDrag } = useOrderDrag({
		ids: sections,
		boxOf: section => headOf(section)?.parentElement?.getBoundingClientRect(),
		scroller: () => document.querySelector<HTMLElement>(`#${CHOPS_PANEL_ID} .side-panel-footer`),
		onMoved: move,
	});
	const head = (section: ChangesSection) => ({
		"data-dragging": drag?.id === section || undefined,
		"data-drop": orderDropEdge(sections, section, drag) ?? undefined,
		onPointerDown: (event: PointerEvent<HTMLElement>) => {
			if (!pressesControl(event.target)) on.onPointerDown(section, event);
		},
		onPointerMove: on.onPointerMove,
		onPointerUp: on.onPointerUp,
		onPointerCancel: on.onPointerCancel,
		// The click that ends a drag folds nothing, whichever part of the heading the engine sends it to.
		onClickCapture: (event: MouseEvent<HTMLElement>) => {
			if (!endsDrag()) return;
			event.preventDefault();
			event.stopPropagation();
		},
	}) as const;
	const step = (section: ChangesSection, label: MoveLabel) => {
		const chosen = orderMoves(sections, section).find(each => each.label === label);
		if (chosen !== undefined) move(section, chosen.order);
	};
	const resetOrder = () => {
		setMoved({ section: null, said: "The default order is back" });
		void store.resetChangesSectionOrder();
		focusMore();
	};
	return { said: moved.said, step, head, resetOrder };
}

/**
 * What the sections' headings share: what each heading takes, Reset order for
 * the ⋯ menu, and what goes beside the panel's body, so no list cuts it: the
 * headings' menu while it is open, and what a screen reader hears.
 */
export function useSectionHeads(notes: number): { head: (section: ChangesSection) => SectionHeadProps; resetOrder: () => void; extra: ReactNode } {
	const store = useStore();
	const state = useAppState();
	const [open, setOpen] = useState<OpenMenu | null>(null);
	const sections = shownChangesSections(state);
	const moves = useSectionMoves(sections);

	const head = (section: ChangesSection): SectionHeadProps => ({
		...moves.head(section),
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

	const extra = (
		<>
			{open !== null && (
				<WorktreeMenu
					label={MENU_LABEL}
					items={sectionMenuEntries(changesSectionEntries(state, notes), orderMoves(sections, open.section).map(move => move.label))}
					at={open.at}
					onClose={backToHead => {
						setOpen(null);
						if (backToHead) foldButton(open.section)?.focus();
					}}
					onChoose={id => {
						if (isMove(id)) moves.step(open.section, id);
						// A heading that hides itself takes the keyboard with it, so ⋯, which brings it back, has it instead.
						else if (!toggleSection(store, id) && id === open.section) focusMore();
					}}
				/>
			)}
			<span className="visually-hidden" role="status" aria-live="polite">{moves.said}</span>
		</>
	);
	return { head, resetOrder: moves.resetOrder, extra };
}
