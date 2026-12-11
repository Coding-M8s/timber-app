import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { type ArenaInspection, arenaInspectCommand, arenaOf } from "../../shared/arenas";
import { type ArenaTile, arenaTiles, describeArenaSummary, previewPlacement } from "../arena-dashboard-format";
import { ARENA_BETA_NOTE, BETA, describeArenaHeader, groupArenaRows } from "../arena-format";
import { useAppState, useStore } from "../store/react";
import type { AppStore } from "../store/store";
import { sessionsOf, sleepsAnAgent } from "../store/state";
import type { TerminalPreview } from "../terminal-preview";
import { NotStartedGlyph, StatusGlyph } from "./StatusGlyph";

/** How long the dashboard waits after an attempt's files or commits change before it counts the changes again. */
const RECOUNT_MILLISECONDS = 1500;

export interface ArenaDashboardViewProps {
	arena: string;
	/** The sidebar header's detail, such as "3 attempts from main @ 92bd17c". */
	detail: string;
	tiles: readonly ArenaTile[];
	/** The read-only command that counts each attempt's changes, shown as it runs by itself. */
	inspectCommand: string;
	/** Why the changes could not be counted, or null. */
	inspectProblem: string | null;
	onCompare: () => void;
	onOpen: (tile: ArenaTile) => void;
	onStartAgent: (tile: ArenaTile) => void;
	/** The live screen of a tile's session, drawn only in a window. */
	screen?: (tile: ArenaTile) => ReactNode;
}

/**
 * An arena's dashboard (issue 782), in place of the selected worktree: one
 * tile per attempt Timber lists, each with its agent's status and screen,
 * live, and how it differs from the arena's base. It holds no state of its
 * own; `ArenaDashboard` gives it what the store has.
 */
export function ArenaDashboardView(props: ArenaDashboardViewProps) {
	const { arena, detail, tiles, inspectCommand, inspectProblem, onCompare } = props;
	return (
		<main className="workspace arena-dashboard" aria-label={`Arena ${arena}`}>
			<header className="arena-dashboard-header">
				<div className="arena-dashboard-title">
					<h2>{`Arena ${arena}`}</h2>
					<span className="arena-beta" title={ARENA_BETA_NOTE}>{BETA}</span>
					<span className="arena-detail">{detail}</span>
					<button type="button" className="button primary arena-dashboard-compare" onClick={onCompare}>Compare…</button>
				</div>
				<p className="arena-dashboard-summary" role="status">{describeArenaSummary(tiles)}</p>
				<p className="arena-dashboard-command" title="Counts each attempt's changes against the arena's base. It only reads.">
					<span>Changes counted with </span><code>{inspectCommand}</code>
				</p>
				{inspectProblem !== null && <p className="field-hint error" role="alert">{inspectProblem}</p>}
			</header>
			<ul className="arena-tiles" aria-label="Attempts">
				{tiles.map(tile => <li key={tile.label}>{tileOf(props, tile)}</li>)}
			</ul>
		</main>
	);
}

function tileGlyph(tile: ArenaTile) {
	if (tile.status !== null) return <StatusGlyph status={tile.status} seen={tile.seen} />;
	return tile.bucket === "not-started" ? <NotStartedGlyph /> : null;
}

function tileOf(props: ArenaDashboardViewProps, tile: ArenaTile) {
	const { onOpen, onStartAgent, screen } = props;
	const classes = ["arena-tile", `bucket-${tile.bucket}`, tile.worktree === null ? "missing" : ""].filter(Boolean).join(" ");
	return (
		<article className={classes} aria-label={`${tile.label}: ${tile.words}`}>
			<div className="arena-tile-head">
				<span className="arena-tile-label">{tile.label}</span>
				<span className={`arena-tile-status${tile.status ? ` status-${tile.status.kind}` : ""}${tile.seen ? " seen" : ""}`}>
					{tileGlyph(tile)}
					{tile.words}
				</span>
			</div>
			<p className="arena-tile-tool">{tile.tool}</p>
			{tile.session !== null && tile.worktree !== null
				? (
					// The Open button is the way in by keyboard and for assistive technology; a click on the screen does the same.
					<div className="arena-tile-screen" aria-hidden="true" title={`Open ${tile.label}'s workspace`} onClick={() => onOpen(tile)}>
						{screen?.(tile)}
					</div>
				)
				: <p className="arena-tile-note">{tile.note}</p>}
			<div className="arena-tile-foot">
				<span className="arena-tile-changes">{tile.changes.map(line => <span key={line}>{line}</span>)}</span>
				{tile.worktree !== null && (
					<span className="arena-tile-actions">
						{tile.offersAgent && <button type="button" className="text-button" onClick={() => onStartAgent(tile)}>Start agent</button>}
						<button type="button" className="text-button" aria-label={`Open ${tile.label}`} onClick={() => onOpen(tile)}>Open</button>
					</span>
				)}
			</div>
		</article>
	);
}

/**
 * The live screen of one session: its own read-only terminal, loaded only in
 * a window as the session terminals are, drawn at the session's size and
 * shrunk to the tile's width, with the rows down to its cursor in sight. It
 * draws only while the tile is on screen.
 */
function SessionScreen({ store, id }: { store: AppStore; id: string }) {
	const frame = useRef<HTMLDivElement>(null);
	const host = useRef<HTMLDivElement>(null);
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
			seen.observe(box);
		});
		return () => {
			gone = true;
			resized.disconnect();
			seen.disconnect();
			preview?.dispose();
		};
	}, [store, id]);
	return (
		<div className="arena-tile-frame" ref={frame}>
			<div className="arena-tile-terminal" ref={host} />
		</div>
	);
}

/** The dashboard of the arena the store shows. */
export function ArenaDashboard({ repository, arena }: { repository: string; arena: string }) {
	const store = useStore();
	const state = useAppState();
	const [inspection, setInspection] = useState<ArenaInspection | null>(null);
	const asking = useRef(0);
	const counted = useRef(false);
	const listed = state.repositories.find(candidate => candidate.path === repository);
	const worktrees = listed?.worktrees ?? [];
	const found = arenaOf(state.arenas[repository], arena);
	const attempts = found?.outcome === "read" ? found.attempts : [];
	const header = groupArenaRows(worktrees, state.arenas[repository]).arenas.find(candidate => candidate.name === arena);
	const tiles = arenaTiles(arena, attempts, worktrees, worktree => sessionsOf(state, worktree.id), state.seenStatuses, inspection, worktree => sleepsAnAgent(state, worktree.id));

	const inspect = useCallback(async () => {
		const ticket = ++asking.current;
		const answer = await store.inspectArena({ repository, arena });
		// Only the newest read counts, so an older answer never replaces it.
		if (ticket === asking.current) setInspection(answer);
	}, [store, repository, arena]);
	// Counted when the dashboard opens, after Compare closes (a pick changes the attempts), and a moment after an attempt's files or commits change.
	const changes = tiles.map(tile => tile.worktree === null ? "-" : `${tile.worktree.head}:${JSON.stringify(tile.worktree.changes)}`).join("|");
	const comparing = state.dialog?.kind === "arena-compare";
	useEffect(() => {
		if (comparing) return;
		const wait = counted.current ? RECOUNT_MILLISECONDS : 0;
		counted.current = true;
		const timer = setTimeout(() => void inspect(), wait);
		return () => clearTimeout(timer);
	}, [inspect, changes, comparing]);

	const problem = inspection?.state === "failed" ? `The changes could not be counted: ${inspection.message}`
		: inspection?.state === "unsupported" ? "The Timber found cannot compare arena attempts, so only uncommitted files are counted. Install a newer Timber."
		: null;
	return (
		<ArenaDashboardView
			arena={arena}
			detail={header ? describeArenaHeader(header).detail : ""}
			tiles={tiles}
			inspectCommand={arenaInspectCommand(arena)}
			inspectProblem={problem}
			onCompare={() => store.openDialog({ kind: "arena-compare", repository, arena })}
			onOpen={tile => {
				if (tile.session !== null) store.revealSession(tile.session.id);
				else if (tile.worktree !== null) {
					store.select(tile.worktree.id);
					store.showTab("workspace");
				}
			}}
			onStartAgent={tile => {
				if (tile.worktree !== null) store.startAttemptAgent({ repository, worktree: tile.worktree.path, arena, attempt: tile.label }, true);
			}}
			screen={tile => tile.session && <SessionScreen key={tile.session.id} store={store} id={tile.session.id} />}
		/>
	);
}
