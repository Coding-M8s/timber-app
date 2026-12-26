import { type FocusEvent, type PointerEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { CommitFilesResult, CommitSummary } from "../../shared/commit-history";
import { shortCommit } from "../../shared/file-changes";
import type { Worktree } from "../../shared/model";
import { CHOPS_PANEL_ID } from "../chops-panel-format";
import { commitCardTiming, placeCommitCard } from "../commit-card";
import { type CommitBadge, describeBadge, describeOpenedCommit, messageBody } from "../commit-graph-format";
import type { AppStore } from "../store/store";
import { ROUNDING_PIXELS } from "../wheel-routing";

const CARD = ".commit-card";

/** What the graph's rows and the card share. */
export interface CommitCardParts {
	/** The commit whose card shows, or null. */
	shown: string | null;
	/** The id of the card's message, which describes its row. */
	messageId: string;
	/** What a row does with the pointer and the keyboard. */
	row(hash: string): {
		onPointerMove: (event: PointerEvent) => void;
		onPointerLeave: (event: PointerEvent) => void;
		onFocus: (event: FocusEvent<HTMLElement>) => void;
		onBlur: (event: FocusEvent) => void;
	};
	card: {
		onPointerEnter: () => void;
		onPointerLeave: () => void;
		onFocus: () => void;
		onBlur: (event: FocusEvent<HTMLElement>) => void;
	};
	/** Close the card now, as a click on a row does. */
	close(): void;
}

const inCard = (target: EventTarget | null): boolean => target instanceof Element && target.closest(CARD) !== null;

/** Gives the keyboard back to the row of the card that has it. Answers whether a card had it. */
function leaveCard(): boolean {
	const card = document.activeElement?.closest(CARD);
	if (!card) return false;
	// The row is the card's neighbor. `preventScroll`, so closing for a scroll does not scroll back.
	(card.previousElementSibling as HTMLElement | null)?.focus({ preventScroll: true });
	return true;
}

/**
 * While a card shows: Escape closes it, as do a resize of the window and the
 * window losing the focus. Escape is kept from the side panel, which would
 * hide with it, only when pressed in the panel, so a terminal or a dialog
 * still gets its Escape.
 */
function useCardClosing(open: boolean, close: () => void): void {
	useEffect(() => {
		if (!open) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			if (event.target instanceof Element && event.target.closest(`#${CHOPS_PANEL_ID}`)) {
				event.preventDefault();
				event.stopPropagation();
			}
			close();
		};
		window.addEventListener("keydown", onKey, true);
		window.addEventListener("resize", close);
		window.addEventListener("blur", close);
		return () => {
			window.removeEventListener("keydown", onKey, true);
			window.removeEventListener("resize", close);
			window.removeEventListener("blur", close);
		};
	}, [open, close]);
}

/**
 * The graph's one card: which commit it shows, and what opens and closes it.
 * Off (`enabled`), there is none. It closes when the graph is read again
 * (`key`). `scrolled` is for the list's own scrolling.
 */
export function useCommitCard(enabled: boolean, key: string): { parts: CommitCardParts | null; scrolled: () => void } {
	const [shown, setShown] = useState<string | null>(null);
	const [timing] = useState(() => commitCardTiming(setShown));
	const [close] = useState(() => () => {
		leaveCard();
		timing.dismiss();
	});
	const messageId = useId();
	// The row the pointer is on, and where it was last: rows that scroll or move under a resting pointer are not hovered.
	const hovered = useRef<string | null>(null);
	const pointer = useRef("");
	const where = (event: PointerEvent) => `${event.clientX},${event.clientY}`;
	useEffect(() => close, [close, enabled, key]);
	useCardClosing(shown !== null, close);
	const scrolled = () => {
		// Another row may be under the pointer now, so its next move is a new rest.
		hovered.current = null;
		if (leaveCard()) timing.dismiss();
		else timing.scrolled();
	};
	if (!enabled) return { parts: null, scrolled };
	const parts: CommitCardParts = {
		shown,
		messageId,
		row: hash => ({
			onPointerMove: event => {
				const at = where(event);
				if (at === pointer.current) return;
				pointer.current = at;
				if (hovered.current === hash) return;
				hovered.current = hash;
				timing.rest(hash, "pointer");
			},
			onPointerLeave: event => {
				hovered.current = null;
				// A real leave forgets the place, so the next move counts, wherever it is: the next row's comes at this same place.
				if (where(event) !== pointer.current) pointer.current = "";
				timing.leave("pointer");
			},
			onFocus: event => {
				// From another row is the arrow keys, which WebKit does not always call visible focus; a click closes what it asked for.
				const fromRow = event.relatedTarget instanceof Element && event.relatedTarget.matches(".graph-row");
				if (fromRow || event.currentTarget.matches(":focus-visible")) timing.rest(hash, "keys");
			},
			onBlur: event => {
				if (!inCard(event.relatedTarget)) timing.leave("keys");
			},
		}),
		card: {
			onPointerEnter: () => timing.hold(),
			onPointerLeave: () => timing.leave("pointer"),
			onFocus: () => timing.focusCard(true),
			onBlur: event => {
				if (inCard(event.relatedTarget)) return;
				timing.focusCard(false);
				// Back on its row, the row's own focus keeps it.
				if (event.relatedTarget !== event.currentTarget.previousElementSibling) timing.leave();
			},
		},
		close,
	};
	return { parts, scrolled };
}

/** The message of the card: the subject its row has until the whole message was read, or why it was not. */
function CardMessage({ id, subject, answer }: { id: string; subject: string; answer: CommitFilesResult | null }) {
	// The read message's own first line: Git's subject joins a first paragraph of several lines into one.
	const message = answer?.outcome === "read" ? answer.message : subject;
	const first = message.split("\n")[0];
	const rest = messageBody(message);
	return (
		<div id={id}>
			<p className="commit-card-subject">{first || "No subject"}</p>
			{rest !== "" && <p className="commit-card-body">{rest}</p>}
			{answer === null && <p className="commit-card-note">Reading the message</p>}
			{answer !== null && answer.outcome !== "read" && <p className="commit-card-note problem">{answer.message}</p>}
		</div>
	);
}

/**
 * The card of one commit (issue 1214): its short hash, author, and date, its
 * whole message, and what is on it. A popover, so no panel clips it, while it
 * stays after its row for Tab to reach. The message is read when it shows.
 */
export function CommitCard({ store, worktree, commit, badges, parts }: { store: AppStore; worktree: Worktree; commit: CommitSummary; badges: readonly CommitBadge[]; parts: CommitCardParts }) {
	const [answer, setAnswer] = useState<CommitFilesResult | null>(null);
	const element = useRef<HTMLDivElement>(null);
	useEffect(() => {
		let left = false;
		void store.readCommitFiles(worktree.id, commit.hash).then(read => {
			if (!left) setAnswer(read);
		});
		return () => {
			left = true;
		};
	}, [store, worktree.id, commit.hash]);
	useLayoutEffect(() => {
		const card = element.current!;
		card.showPopover?.();
		// A wheel over a card with nothing to scroll must not scroll the rows under it, which would close it.
		const onWheel = (event: WheelEvent) => {
			// As the router counts a box that scrolls, so no wheel is left between the two.
			if (card.scrollHeight <= card.clientHeight + ROUNDING_PIXELS) event.preventDefault();
		};
		card.addEventListener("wheel", onWheel, { passive: false });
		return () => {
			card.removeEventListener("wheel", onWheel);
			card.hidePopover?.();
		};
	}, []);
	// Placed again when the message comes, as it changes the card's height.
	useLayoutEffect(() => {
		const card = element.current!;
		const row = card.previousElementSibling!.getBoundingClientRect();
		const panel = card.closest(`#${CHOPS_PANEL_ID}`)?.getBoundingClientRect() ?? row;
		const size = card.getBoundingClientRect();
		const at = placeCommitCard(row, panel, size, { width: window.innerWidth, height: window.innerHeight });
		card.style.left = `${at.left}px`;
		card.style.top = `${at.top}px`;
	}, [answer]);
	return (
		<div ref={element} className="commit-card" popover="manual" role="group" aria-label={`Commit ${shortCommit(commit.hash)}`} tabIndex={0} {...parts.card}>
			<p className="commit-card-head">{describeOpenedCommit(commit)}</p>
			<CardMessage id={parts.messageId} subject={commit.subject} answer={answer} />
			{badges.length > 0 && (
				<ul className="commit-card-refs" aria-label="On this commit">
					{badges.map((badge, at) => <li key={at}>{describeBadge(badge)}</li>)}
				</ul>
			)}
		</div>
	);
}
