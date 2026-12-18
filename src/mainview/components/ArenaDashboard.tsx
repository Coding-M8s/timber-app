import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { type ArenaInspection, arenaInspectCommand, arenaLaunchCommand, arenaOf } from "../../shared/arenas";
import { type ArenaTile, arenaTiles, describeArenaSummary, previewPlacement } from "../arena-dashboard-format";
import { ARENA_BETA_NOTE, BETA, describeArenaHeader, groupArenaRows, startAgainNote } from "../arena-format";
import { useAppState, useStore } from "../store/react";
import type { AppStore } from "../store/store";
import { sessionsOf, sleepsAnAgent } from "../store/state";
import type { TerminalPreview } from "../terminal-preview";
import { NotStartedGlyph, StatusGlyph } from "./StatusGlyph";
import { useArenaTools } from "./use-arena-tools";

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
	/** Whether Timber's tools are read: until then Start agent waits, as it may have to ask first (issue 940). */
	toolsRead: boolean;
	/** The label of the tile whose one-turn agent the person asked to start, so that tile asks first, or null. */
	starting: string | null;
	/** Start the agent of the tile that asks, once the person confirmed. */
	onConfirmStart: (tile: ArenaTile) => void;
	/** Leave the question, starting nothing. */
	onCancelStart: () => void;
	/** Gives each tile's Start agent button, so focus can go back to it after Cancel. */
	startButton?: (tile: ArenaTile, button: HTMLButtonElement | null) => void;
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
	const { onOpen, screen } = props;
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
			{tileFoot(props, tile)}
		</article>
	);
}

/** A tile's changes and actions, and its question while it asks before starting its one-turn agent. */
function tileFoot(props: ArenaDashboardViewProps, tile: ArenaTile) {
	const agent = props.starting === tile.label ? tile.oneTurnAgent : null;
	return (
		<>
			<div className="arena-tile-foot">
				<span className="arena-tile-changes">{tile.changes.map(line => <span key={line}>{line}</span>)}</span>
				{tile.worktree !== null && (
					<span className="arena-tile-actions">
						{tile.offersAgent && agent === null && startAgentButton(props, tile)}
						<button type="button" className="text-button" aria-label={`Open ${tile.label}`} onClick={() => props.onOpen(tile)}>Open</button>
					</span>
				)}
			</div>
			{agent !== null && <StartQuestion {...props} tile={tile} agent={agent} />}
		</>
	);
}

function startAgentButton(props: ArenaDashboardViewProps, tile: ArenaTile) {
	const waits = !props.toolsRead;
	return (
		<button type="button" className="text-button" disabled={waits} title={waits ? "Reading Timber's tools first" : undefined} ref={button => props.startButton?.(tile, button)} onClick={() => props.onStartAgent(tile)}>Start agent</button>
	);
}

/**
 * What a tile asks before Start agent runs a one-turn agent's task again
 * (issue 940), in Compare's words, with the command that runs. Cancel has
 * the keyboard, so Enter never starts it: only its own button does.
 */
function StartQuestion(props: ArenaDashboardViewProps & { tile: ArenaTile; agent: string }) {
	const { arena, tile, agent, onConfirmStart, onCancelStart } = props;
	return (
		<div className="arena-tile-question" role="group" aria-label={`Start ${agent} again in ${tile.label}?`}>
			<p>{startAgainNote(agent)}</p>
			<code>{arenaLaunchCommand(arena, tile.label)}</code>
			<span className="arena-tile-actions">
				<button type="button" className="text-button" autoFocus onClick={onCancelStart}>Cancel</button>
				<button type="button" className="text-button" onClick={() => onConfirmStart(tile)}>{`Start ${agent}`}</button>
			</span>
		</div>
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

/**
 * Start agent on the dashboard (issue 940). A tile whose tool Timber lists
 * as ending after its task asks first (`starting`); until the tools are
 * read Start agent cannot be clicked, so it never runs the task again
 * unasked. The question goes away when its tile no longer offers Start
 * agent, as when a session opened meanwhile. After Cancel, focus goes back
 * to the tile's Start agent.
 */
function useTileStart(repository: string, arena: string, tiles: readonly ArenaTile[], toolsRead: boolean) {
	const store = useStore();
	const [starting, setStarting] = useState<string | null>(null);
	const refocus = useRef<string | null>(null);
	const asked = tiles.find(tile => tile.label === starting && tile.oneTurnAgent !== null);
	useEffect(() => {
		if (starting !== null && asked === undefined) setStarting(null);
	}, [starting, asked]);
	// Focus goes back only as Start agent mounts in the render after Cancel, never on a later mount.
	useEffect(() => {
		refocus.current = null;
	});
	const start = (tile: ArenaTile) => {
		if (tile.worktree !== null) store.startAttemptAgent({ repository, worktree: tile.worktree.path, arena, attempt: tile.label }, true);
	};
	return {
		starting: asked === undefined ? null : starting,
		ask(tile: ArenaTile) {
			if (!toolsRead || starting !== null) return;
			if (tile.oneTurnAgent === null) start(tile);
			else setStarting(tile.label);
		},
		confirm(tile: ArenaTile) {
			setStarting(null);
			start(tile);
		},
		cancel() {
			refocus.current = starting;
			setStarting(null);
		},
		startButton(tile: ArenaTile, button: HTMLButtonElement | null) {
			if (button === null || refocus.current !== tile.label) return;
			refocus.current = null;
			button.focus();
		},
	};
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
	const tools = useArenaTools(repository);
	const tiles = arenaTiles(arena, attempts, worktrees, worktree => sessionsOf(state, worktree.id), state.seenStatuses, inspection, worktree => sleepsAnAgent(state, worktree.id), tools);
	const tileStart = useTileStart(repository, arena, tiles, tools !== null);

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
			detail={header ? describeArenaHeader(header, listed?.remotes).detail : ""}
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
			toolsRead={tools !== null}
			starting={tileStart.starting}
			onStartAgent={tileStart.ask}
			onConfirmStart={tileStart.confirm}
			onCancelStart={tileStart.cancel}
			startButton={tileStart.startButton}
			screen={tile => tile.session && <SessionScreen key={tile.session.id} store={store} id={tile.session.id} />}
		/>
	);
}
