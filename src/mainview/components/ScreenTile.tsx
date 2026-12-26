import { type ReactNode, useEffect, useRef } from "react";
import { previewPlacement } from "../arena-dashboard-format";
import type { ShownStatus } from "../../shared/session-status";
import { useAppState } from "../store/react";
import type { AppStore } from "../store/store";
import type { TerminalPreview } from "../terminal-preview";
import { NotStartedGlyph, StatusGlyph } from "./StatusGlyph";

/**
 * One agent's tile, shared by an arena's dashboard (issue 782) and the
 * Orchestration board (issue 1090): a head with its name and its agent's
 * state, a line under it, the live screen of its session or why there is
 * none, and a foot of changes and actions. It holds no state; each board
 * gives it its parts.
 */
export interface ScreenTileProps {
	/** What a screen reader names the tile by. */
	label: string;
	/** The head's name, such as an attempt's label or an issue's key and title. */
	name: ReactNode;
	/** The agent's state in words, such as "Working" or "Needs you: approval". */
	words: string;
	/** Its shape and color, or null with no agent session. */
	status: ShownStatus | null;
	/** Whether the person has seen this Done, Error, or crash, so it shows quiet. */
	seen: boolean;
	/** Draw the not-started glyph when there is no status. */
	notStarted?: boolean;
	/** The line under the head, such as what an attempt runs, or the agent's and worktree's names. */
	detail: ReactNode;
	/** The live screen, drawn only in a window (false outside one), or null when there is none to show. */
	screen: ReactNode | null;
	/** What a click on the screen does, as Open does. */
	onScreenClick: () => void;
	/** The screen's tooltip. */
	screenTitle: string;
	/** Why there is no screen, shown in its place. */
	note: string | null;
	/** The changes, one line each. */
	changes: readonly string[];
	/** The foot's buttons. */
	actions?: ReactNode;
	/** Shown under the foot, such as an arena tile's question before Start agent. */
	after?: ReactNode;
	/** The highlighted border, as for an agent that needs you. */
	highlighted?: boolean;
	/** More classes for the board's own rules. */
	className?: string;
}

export function ScreenTile(props: ScreenTileProps) {
	const { label, name, words, status, seen, notStarted, detail, screen, onScreenClick, screenTitle, note, changes, actions, after, highlighted, className } = props;
	const classes = ["screen-tile", highlighted ? "highlighted" : "", className ?? ""].filter(Boolean).join(" ");
	return (
		<article className={classes} aria-label={label}>
			<div className="screen-tile-head">
				<span className="screen-tile-label">{name}</span>
				<span className={`screen-tile-status${status ? ` status-${status.kind}` : ""}${seen ? " seen" : ""}`}>
					{status !== null ? <StatusGlyph status={status} seen={seen} /> : notStarted ? <NotStartedGlyph /> : null}
					{words}
				</span>
			</div>
			<p className="screen-tile-detail">{detail}</p>
			{screen !== null
				? (
					// The Open button is the way in by keyboard and for assistive technology; a click on the screen does the same.
					<div className="screen-tile-screen" aria-hidden="true" title={screenTitle} onClick={onScreenClick}>
						{screen}
					</div>
				)
				: <p className="screen-tile-note">{note}</p>}
			<div className="screen-tile-foot">
				<span className="screen-tile-changes">{changes.map(line => <span key={line}>{line}</span>)}</span>
				{actions !== undefined && <span className="screen-tile-actions">{actions}</span>}
			</div>
			{after}
		</article>
	);
}

/**
 * The live screen of one session: its own read-only terminal, loaded only in
 * a window as the session terminals are, drawn at the session's size and
 * shrunk to the tile's width, with the rows down to its cursor in sight. It
 * draws only while some of the tile is on screen: scrolled out of its board,
 * it draws nothing until it comes back. `onDrawing` gets the terminal once it
 * is there, and null once it goes; keep it the same function.
 */
export function SessionScreen({ store, id, onDrawing }: { store: AppStore; id: string; onDrawing?: (drawing: TerminalPreview | null) => void }) {
	const frame = useRef<HTMLDivElement>(null);
	const host = useRef<HTMLDivElement>(null);
	// A phone that lends or takes back columns changes the session's size, which a terminal reads only as it starts.
	const session = useAppState().terminals.find(candidate => candidate.id === id);
	const width = `${session?.phoneColumns ?? 0} ${session?.phoneFits === true}`;
	useEffect(() => {
		const box = frame.current;
		const inner = host.current;
		if (!box || !inner) return;
		let preview: TerminalPreview | null = null;
		let gone = false;
		const fit = () => {
			const screen = inner.querySelector<HTMLElement>(".xterm-screen");
			if (!screen || screen.offsetWidth === 0) return;
			const { rows, cursor } = preview?.rows() ?? { rows: 1, cursor: 0 };
			const { scale, top } = previewPlacement({ width: box.clientWidth, height: box.clientHeight }, { width: screen.offsetWidth, height: screen.offsetHeight }, rows, cursor);
			inner.style.transform = `translate(0, ${top}px) scale(${scale})`;
		};
		const resized = new ResizeObserver(() => fit());
		resized.observe(box);
		const seen = new IntersectionObserver(entries => preview?.show(entries.some(entry => entry.isIntersecting)));
		void import("../terminal-preview").then(module => {
			if (gone) return;
			let waiting = false;
			// At most once a frame, however often the session prints.
			preview = module.createTerminalPreview(store, id, inner, () => {
				if (waiting) return;
				waiting = true;
				requestAnimationFrame(() => {
					waiting = false;
					if (!gone) fit();
				});
			});
			// The whole tile: its question (issue 1228) is read while its screen is scrolled just out of sight.
			seen.observe(box.closest(".screen-tile") ?? box);
			onDrawing?.(preview);
		});
		return () => {
			gone = true;
			resized.disconnect();
			seen.disconnect();
			onDrawing?.(null);
			preview?.dispose();
		};
	}, [store, id, width, onDrawing]);
	return (
		<div className="screen-tile-frame" ref={frame}>
			<div className="screen-tile-terminal" ref={host} />
		</div>
	);
}
