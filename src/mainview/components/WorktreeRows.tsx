import { Fragment, type KeyboardEvent, type PointerEvent, type ReactNode, useRef, useState } from "react";
import type { Worktree } from "../../shared/model";
import { dragsNow, moveStep, pressBy, worktreeDropPlace, worktreeStaysPut } from "../repository-drag";
import { useStore } from "../store/react";
import { type BlockRank, blockOf } from "../../shared/row-blocks";

export interface WorktreeRowsProps {
	/** The path of the repository the rows belong to. They never move out of it. */
	repository: string;
	/** The rows that move among each other, top to bottom as shown. */
	worktrees: readonly Worktree[];
	/** Whether they can be moved: no filter is typed or on in the Filters menu, and there are at least two. */
	movable: boolean;
	/**
	 * Which block each row is in, by its pin (issue 848) and its tag (issue
	 * 1526). The rows come block after block, and one moves only in its own.
	 */
	rank: BlockRank;
	/** What comes first in the list and never moves: the Issues row. */
	first?: ReactNode;
	/** The row of one worktree. */
	render: (worktree: Worktree) => ReactNode;
	/**
	 * What follows a row and moves with it, such as its list of agent
	 * worktrees (issue 503), or nothing. It is drawn in an item of its own,
	 * which is no place to drop on, and a press or a key in it never moves
	 * the row.
	 */
	after?: (worktree: Worktree) => ReactNode;
}

/** Whether a press is on a control beside the row's button, such as its pull request or Pull, which is pressed, not dragged. */
function onControl(target: EventTarget): boolean {
	const control = (target as Element).closest("button, a, input");
	return control !== null && !control.classList.contains("row");
}

/** A press on a row that has not moved far enough to be a drag yet, or the drag it became. */
interface Press {
	path: string;
	pointerId: number;
	startY: number;
	dragging: boolean;
}

/**
 * The plain rows of a repository, with the Issues row above them. A row can be
 * dragged to a new place among them, or moved a place with Alt+Up and
 * Alt+Down. The places are the other rows of this list and nothing else, so
 * a row never leaves its repository, the Issues row, or its arena. The ones
 * that came before and after it are only drawn here, never measured.
 */
export function WorktreeRows({ repository, worktrees, movable, rank, first, render, after }: WorktreeRowsProps) {
	const store = useStore();
	const list = useRef<HTMLUListElement>(null);
	const press = useRef<Press | null>(null);
	// The click that ends a drag must not also select the row. Only that one is swallowed.
	const dragEnded = useRef(false);
	const [drag, setDrag] = useState<{ path: string; before: string | null } | null>(null);

	const rowOf = (path: string) => [...(list.current?.querySelectorAll<HTMLElement>("li[data-row-path]") ?? [])].find(item => item.dataset.rowPath === path);

	const paths = worktrees.map(worktree => worktree.path);
	// The rows a row moves among: those of its block.
	const blockPaths = (path: string) => blockOf(paths, rank, path);
	const movesHere = (path: string) => movable && blockPaths(path).length >= 2;

	/** The row the pointer is at, among the others of its block: the path it would go before, or null for the block's end. */
	const placeAt = (path: string, y: number): string | null => {
		const block = blockPaths(path);
		const slots = worktrees.filter(worktree => worktree.path !== path && block.includes(worktree.path)).flatMap(worktree => {
			const box = rowOf(worktree.path)?.getBoundingClientRect();
			return box ? [{ path: worktree.path, middle: box.top + box.height / 2 }] : [];
		});
		return worktreeDropPlace(slots, y);
	};

	function onPointerDown(path: string, event: PointerEvent<HTMLLIElement>) {
		// Whatever press was left over, such as one released outside the list, is over.
		press.current = null;
		if (event.button !== 0 || !movesHere(path) || onControl(event.target)) return;
		press.current = { path, pointerId: event.pointerId, startY: event.clientY, dragging: false };
	}

	/** The press ended where this list heard nothing. */
	function dropPress() {
		press.current = null;
		if (drag) setDrag(null);
	}

	/** Show the row dragged before this one, or at the end, unless it shows there already. */
	function showDrag(path: string, before: string | null) {
		if (drag?.path !== path || drag.before !== before) setDrag({ path, before });
	}

	function onPointerMove(event: PointerEvent<HTMLLIElement>) {
		const current = pressBy(press.current, event.pointerId);
		if (!current) return;
		// The button was let go where this list heard nothing: that was the end of the press.
		if ((event.buttons & 1) === 0) {
			dropPress();
			return;
		}
		if (!dragsNow(current, event)) return;
		showDrag(current.path, placeAt(current.path, event.clientY));
	}

	function onPointerUp(event: PointerEvent<HTMLLIElement>) {
		const current = pressBy(press.current, event.pointerId);
		if (!current) return;
		press.current = null;
		setDrag(null);
		if (!current.dragging) return;
		dragEnded.current = true;
		setTimeout(() => {
			dragEnded.current = false;
		}, 0);
		void store.moveWorktree(repository, current.path, placeAt(current.path, event.clientY));
	}

	function onPointerCancel() {
		press.current = null;
		setDrag(null);
	}

	function onKeyDown(path: string, event: KeyboardEvent<HTMLLIElement>) {
		// Only the row's own button: a control beside it keeps its keys.
		if (!movesHere(path) || !(event.target as Element).classList.contains("row")) return;
		const step = moveStep(event);
		if (step === 0) return;
		event.preventDefault();
		void store.stepWorktree(repository, path, step);
		// The row was moved in the page, so give it the keyboard back.
		requestAnimationFrame(() => rowOf(path)?.querySelector<HTMLElement>(".row")?.focus());
	}

	// Measured in the dragged row's block, so the line for the block's end shows under its last row.
	const block = drag ? blockPaths(drag.path) : paths;
	const mark = drag && !worktreeStaysPut(block, drag.path, drag.before) ? drag : null;
	const last = block[block.length - 1];
	return (
		<ul className="rows" ref={list}>
			{first}
			{worktrees.map(worktree => {
				const following = after?.(worktree);
				const marks = rowMarks(worktree.path, drag?.path ?? null, mark, last, following);
				return (
					<Fragment key={worktree.id}>
						<li
							data-row-path={worktree.path}
							className={marks.row}
							onPointerDown={event => onPointerDown(worktree.path, event)}
							onPointerMove={onPointerMove}
							onPointerUp={onPointerUp}
							onPointerCancel={onPointerCancel}
							onKeyDown={event => onKeyDown(worktree.path, event)}
							onClickCapture={event => {
								if (!dragEnded.current) return;
								dragEnded.current = false;
								event.preventDefault();
								event.stopPropagation();
							}}
						>
							{render(worktree)}
						</li>
						{marks.follower !== null && <li className={marks.follower}>{following}</li>}
					</Fragment>
				);
			})}
		</ul>
	);
}

/** Whether something follows a row: anything but nothing. */
const isSomething = (node: ReactNode) => node !== undefined && node !== null && node !== false;

/**
 * The classes of a row's item and of what follows it, or null for no
 * follower. Both fade while the row is dragged, and the line for the end
 * goes below the follower of the last row, never between a row and its own
 * list.
 */
export function rowMarks(path: string, dragged: string | null, mark: { before: string | null } | null, last: string | undefined, following: ReactNode): { row: string | undefined; follower: string | null } {
	const dragging = dragged === path ? "dragging" : "";
	const atEnd = mark !== null && mark.before === null && path === last ? "drop-after" : "";
	const follows = isSomething(following);
	const row = [dragging, mark !== null && mark.before === path ? "drop-before" : "", follows ? "" : atEnd].filter(Boolean).join(" ");
	return { row: row === "" ? undefined : row, follower: follows ? ["row-follower", dragging, atEnd].filter(Boolean).join(" ") : null };
}
