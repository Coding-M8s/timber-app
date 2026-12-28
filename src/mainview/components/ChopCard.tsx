import { type ReactNode, useRef } from "react";
import { type ChopCardLine, type ChopsPanelRow, copyChopLabel, favoriteChopLabel } from "../chops-panel-format";
import { CHOP_CARD_OFFSET } from "../hover-card";
import { CopyIcon, EditIcon, StarIcon, ViewIcon } from "./ChopIcons";
import { type HoverCardParts, useCardPopover } from "./HoverCard";

/** What the card's buttons do. */
export interface ChopCardActions {
	onFavorite: () => void;
	onCopy: () => void;
	/** Edit, or View for a chop from the repository file. */
	onOpen: () => void;
	onRun: (clicks: number) => void;
}

function CardButton({ label, blocked = null, pressed, className = "", onClick, children }: { label: string; blocked?: string | null; pressed?: boolean; className?: string; onClick: () => void; children: ReactNode }) {
	return (
		<button type="button" className={`icon-button ${className}`.trim()} aria-label={label} aria-pressed={pressed} aria-disabled={blocked !== null} title={blocked ?? label} onClick={() => blocked === null && onClick()}>
			{children}
		</button>
	);
}

/**
 * The card of a chop's row (issue 1451): what it is, its whole text, which
 * scrolls when it is long, where it runs or goes, where it comes from, and
 * its sound, so all of it can be read before it runs. Its buttons are the
 * row's menu's and Run. `editBlocked` is why nothing of the person's can
 * change now, or null.
 */
export function ChopCard({ row, lines, editBlocked, parts, actions }: { row: ChopsPanelRow; lines: readonly ChopCardLine[]; editBlocked: string | null; parts: HoverCardParts; actions: ChopCardActions }) {
	const { chop, favorite } = row;
	const element = useRef<HTMLDivElement>(null);
	useCardPopover(element, `${chop.description}\n${chop.text}\n${JSON.stringify(lines)}`, CHOP_CARD_OFFSET);
	const fromFile = chop.source === "repository-file";
	return (
		<div ref={element} className="chop-card" popover="manual" role="group" aria-label={`Details of ${chop.name}`} {...parts.card} data-hover-card="">
			<header className="chop-card-head">
				<h3>{chop.name}</h3>
				{chop.description !== "" && <p>{chop.description}</p>}
			</header>
			{/* Focusable, so a long text that scrolls can be read by keyboard. */}
			<pre className="chop-card-text" tabIndex={0} aria-label={`Text of ${chop.name}`} role="region">{chop.text}</pre>
			<dl className="chop-card-lines">
				{lines.map(line => (
					<div key={line.term}>
						<dt>{line.term}</dt>
						<dd>
							{line.text}
							{line.note !== null && <span className="chop-card-note">{line.note}</span>}
						</dd>
					</div>
				))}
			</dl>
			{/* A press on a button leaves the keyboard where it is, so the card still goes when the pointer does. */}
			<footer className="chop-card-foot" onMouseDown={event => event.preventDefault()}>
				<CardButton label={favoriteChopLabel(favorite)} blocked={editBlocked} pressed={favorite} className={favorite ? "chop-card-star favorite" : "chop-card-star"} onClick={actions.onFavorite}>
					<StarIcon filled={favorite} />
				</CardButton>
				<CardButton label={copyChopLabel(chop.kind)} onClick={actions.onCopy}><CopyIcon /></CardButton>
				<CardButton label={fromFile ? "View" : "Edit"} blocked={fromFile ? null : editBlocked} onClick={actions.onOpen}>{fromFile ? <ViewIcon /> : <EditIcon />}</CardButton>
				<button type="button" className="button primary chop-card-run" aria-label={row.label} aria-disabled={row.blocked !== null} title={row.blocked ?? undefined} onClick={event => actions.onRun(event.detail)}>
					{row.word}
					{parts.by === "keys" && <kbd aria-hidden="true">↵</kbd>}
				</button>
			</footer>
		</div>
	);
}
