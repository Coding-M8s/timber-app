import { type RefObject, useEffect, useRef, useState } from "react";
import type { Repository } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import type { RepositoryGroups } from "../shared/repository-groups";
import type { DragState } from "./move-drag";
import { type DragLook, NO_DRAG, moreOf } from "./move-held";
import { type Movable, type ShownList, hiddenIn, structureKey } from "./moves";
import { type PressTarget, type PressedPart, movableOf, pressedPart } from "./press";
import { type PressTouch, createPressTouch } from "./press-touch";
import { type Moves, useMoves } from "./use-moves";

/** What the list draws for a press in this state. */
function lookOf(state: DragState): DragLook {
	if (state.phase === "lifted" || state.phase === "dropped") return { lifted: state.movable, mark: state.landing.mark };
	return NO_DRAG;
}

export interface ListPressOptions {
	scroller: RefObject<HTMLElement | null>;
	/** Null until the first answer. */
	repositories: readonly Repository[] | null;
	/** Each repository's arenas (issue 920): an arena's attempts do not move. */
	arenas: ShownList["arenas"];
	/** The tags and each worktree's: a worktree moves among those of its tag (issue 1526). */
	tags: ShownList["tags"];
	sidebarTags: ShownList["sidebarTags"];
	rowArrangement: ShownList["rowArrangement"];
	groups: RepositoryGroups;
	folded: readonly string[];
	/** The engine asked for the moves, or null while there is none. */
	engine: PhoneEngine | null;
	connected: boolean;
	vibrate: (milliseconds: number) => void;
	cancelPull: () => void;
	/** Read the whole list again: a move was saved and the list shows no change. */
	onReadAgain: () => void;
}

/** What a press and hold on the list has come to. */
export interface ListPress {
	/** The list as drawn, or null before it is read. */
	list: ShownList | null;
	/** What the list draws of a drag. */
	look: DragLook;
	moves: Moves;
	/** What the open sheet is for, as the list has it now, or null while none is open. */
	part: PressedPart | null;
	/** Open the sheet of a thing. `opener` gets the focus back when it closes. */
	open: (target: PressTarget, opener?: HTMLElement | null) => void;
	close: () => void;
}

/** Where the focus goes when a thing's sheet closes and what opened it is no longer drawn, as its row was drawn again in another place: its More button, or that of the folded group that hides it now. */
function standIn(scroller: ParentNode, list: ShownList | null, movable: Movable): HTMLElement | null {
	const group = list === null ? null : hiddenIn(list, movable);
	return moreOf(scroller, movable) ?? (group === null ? null : moreOf(scroller, { kind: "group", id: group }));
}

/**
 * A press and hold on the Workspace list: held and moved it drags a repository, a group, or a worktree (issue 913), and
 * held and let go it opens the sheet with its tag or color and its moves (issue 912). One recognizer decides which, in
 * ./press-touch.ts by the rules in ./move-drag.ts; this keeps it fed with the list and the connection as drawn, and
 * keeps the sheet: it goes away on its own once its thing leaves the list, and gives the focus back to what opened it.
 */
export function useListPress(options: ListPressOptions): ListPress {
	const { scroller, repositories, arenas, tags, sidebarTags, rowArrangement, groups, folded, engine, connected, onReadAgain } = options;
	const list = repositories === null ? null : { repositories, arenas, tags, sidebarTags, rowArrangement, groups, folded };
	const moves = useMoves({ engine, list, scroller, onReadAgain });
	const [look, setLook] = useState<DragLook>(NO_DRAG);
	const [sheet, setSheet] = useState<{ target: PressTarget; opener: HTMLElement | null } | null>(null);
	const open = (target: PressTarget, opener: HTMLElement | null = null) => {
		// The sentence of an earlier move is not about this one.
		if (!moves.running) moves.dismiss();
		setSheet({ target, opener });
	};

	const live = useRef({ ...options, list, moves, open });
	live.current = { ...options, list, moves, open };
	const touch = useRef<PressTouch | null>(null);
	useEffect(() => {
		const element = scroller.current;
		if (element === null) return;
		const made = createPressTouch({
			scroller: element,
			read: () => ({ list: live.current.list, connected: live.current.connected, busy: live.current.moves.running }),
			vibrate: milliseconds => live.current.vibrate(milliseconds),
			cancelPull: () => live.current.cancelPull(),
			run: (call, movable) => live.current.moves.run(movable, call),
			onOpen: (target, opener) => live.current.open(target, opener),
			onNote: text => live.current.moves.note(text),
			onChange: state => setLook(lookOf(state)),
		});
		touch.current = made;
		return () => {
			made.detach();
			touch.current = null;
		};
	}, [scroller]);
	const key = list === null ? null : structureKey(list);
	useEffect(() => touch.current?.structure(key), [key]);
	useEffect(() => touch.current?.connection(connected), [connected]);

	const part = sheet === null ? null : pressedPart(sheet.target, repositories, groups);
	useEffect(() => {
		if (sheet !== null && part === null) setSheet(null);
	}, [sheet, part]);
	// After the sheet is gone: a thing that just moved may be drawn in another place by then.
	useEffect(() => {
		if (sheet === null) return;
		return () => {
			if (sheet.opener === null) return;
			const opener = sheet.opener.isConnected ? sheet.opener : standIn(scroller.current ?? document, live.current.list, movableOf(sheet.target));
			opener?.focus();
		};
	}, [sheet]);
	return { list, look, moves, part, open, close: () => setSheet(null) };
}
