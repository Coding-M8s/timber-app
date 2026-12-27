import { useEffect, useMemo, useRef, useState } from "react";
import { type ArenaAttempt, type ArenaInspection, type ArenaList, arenaInspectCommand, arenaOf } from "../../shared/arenas";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { TerminalSession } from "../../shared/terminal";
import { type ArenaTile, arenaTiles, describeArenaSummary } from "../../mainview/arena-dashboard-format";
import { ARENA_BETA_NOTE, BETA, describeArenaHeader, groupArenaRows } from "../../mainview/arena-format";
import { StatusGlyph } from "../../mainview/components/StatusGlyph";
import { seenIn } from "../../mainview/seen-status";
import { TIME_TICK_MS, anyWorking, canKeep, inspectionProblem, offersKeep, timeTaken, type KeepOutcome } from "../arena-view";
import { sessionsIn } from "../phone-format";
import { useArenaInspection } from "../use-arena-inspection";
import { useKeep } from "../use-keep";
import { useKeepPlace } from "../use-keep-place";
import type { HeldDrafts } from "../use-held-edits";
import { KeepSheet } from "./KeepSheet";
import { Chevron, ConnectionStatus, HeaderButtons, SessionIcon, type Status } from "./parts";

export interface ArenaScreenProps {
	engine: PhoneEngine;
	repository: Repository;
	arena: string;
	/** The repository's arenas as Timber listed them. */
	arenas: ArenaList | undefined;
	sessions: readonly TerminalSession[];
	/** The worktrees (`Worktree.id`) where an agent sleeps. */
	sleeping: readonly string[];
	/** The edits of files this phone keeps and has not saved (issue 823): Keep does not run while it would lose one. */
	drafts: HeldDrafts;
	status: Status;
	onBack: () => void;
	/** Open an attempt's worktree; with a session, its Terminal screen. Back from there comes here. */
	onOpen: (worktreeId: string, sessionId?: string) => void;
	onCompare: () => void;
	/** Read the repository and its arenas again, as after a Keep. Resolves once both answered. */
	onReadAgain: () => Promise<void>;
	/** A Keep ended and the arena is no longer listed: leave for Workspace, which says what it came to. */
	onLeft: (outcome: KeepOutcome) => void;
}

/** The moment now, moved on each second while `ticking`, for the time an agent has worked. */
function useNow(ticking: boolean): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!ticking) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), TIME_TICK_MS);
		return () => clearInterval(timer);
	}, [ticking]);
	return now;
}

/** What changes in an attempt's files or commits, so its changes are counted again after a moment. */
function changesKey(attempts: readonly ArenaAttempt[], worktrees: readonly Worktree[]): string {
	return attempts.map(attempt => {
		const worktree = worktrees.find(candidate => candidate.path === attempt.path && !candidate.primary);
		return worktree === undefined ? "-" : `${worktree.head}:${JSON.stringify(worktree.changes)}`;
	}).join("|");
}

/**
 * An arena (issue 920): one card per attempt Timber lists, with its agent's status in the desktop's words and shapes,
 * how long it worked, and how it differs from the arena's base. A card opens the attempt's session, or its worktree;
 * Keep is a button of its own beside it. Compare changes opens the two-attempt comparison. All the words are the
 * desktop's dashboard's (src/mainview/arena-dashboard-format.ts).
 */
export function ArenaScreen(props: ArenaScreenProps) {
	const { engine, repository, arena, arenas, sessions, status, onBack, onOpen, onCompare, onReadAgain, onLeft } = props;
	const scroller = useRef<HTMLDivElement>(null);
	useKeepPlace(scroller);
	const { found, winner, rows, tiles, inspection, read } = useArena(props);
	const keep = useKeep({ engine, repository: repository.path, arena, sessions, worktrees: repository.worktrees, sleeping: props.sleeping, connected: canKeep(status), drafts: props.drafts, inspection, readInspection: read, readAgain: onReadAgain });
	const left = found !== null && rows === undefined;
	useLeaveAfterKeep(keep, arenas?.state === "listed" && rows === undefined, onLeft);
	const now = useNow(anyWorking(tiles));
	const header = rows === undefined ? null : describeArenaHeader(rows, repository.remotes);
	return (
		<main className="screen" data-screen="arena" data-arena={arena}>
			<header className="header worktree-header arena-header">
				<button type="button" className="back" aria-label="Back to Workspace" onClick={onBack}>
					<Chevron back size={20} />
				</button>
				<div className="worktree-title">
					<h1>{`Arena ${arena}`}</h1>
					<span className="row-detail"><span className="arena-beta" title={ARENA_BETA_NOTE}>{BETA}</span>{header === null ? "" : ` ${header.detail}`}</span>
				</div>
				<HeaderButtons />
				<ConnectionStatus status={status} />
			</header>
			<div ref={scroller} className="scroller arena-scroller">
				{found === null && <p className="empty" data-arena-gone="true">This arena is not in the list now.</p>}
				{left && <p className="empty" data-arena-gone="true">None of this arena's attempts are in the worktree list now.</p>}
				{found !== null && <Attempts {...{ arena, tiles, inspection, now, status, onOpen, onCompare }} winner={winner} onKeep={keep.open} />}
			</div>
			{keep.shown !== null && <KeepSheet winner={keep.shown.winner} arena={arena} pick={keep.shown.pick} blocker={keep.shown.blocker} onDiscardEdits={keep.shown.onlyEdits ? keep.discardEdits : null} outcome={keep.outcome} running={keep.running} onKeep={keep.keep} onClose={keep.close} />}
		</main>
	);
}

/** The arena as Timber lists it, its rows among the worktrees, the comparison with its base, and a tile for each attempt. */
function useArena({ engine, repository, arena, arenas, sessions, sleeping }: ArenaScreenProps) {
	const found = arenaOf(arenas, arena);
	const { attempts, winner } = found?.outcome === "read" ? found : { attempts: [], winner: null };
	const rows = groupArenaRows(repository.worktrees, arenas).arenas.find(candidate => candidate.name === arena);
	const { inspection, read } = useArenaInspection(engine, repository.path, arena, changesKey(attempts, repository.worktrees));
	const tiles = useMemo(
		() => arenaTiles(arena, attempts, repository.worktrees, worktree => sessionsIn(sessions, worktree), seenIn(sessions), inspection, worktree => sleeping.includes(worktree.id)),
		[arena, attempts, repository.worktrees, sessions, inspection, sleeping],
	);
	return { found, winner, rows, tiles, inspection, read };
}

interface AttemptsProps extends Pick<ArenaScreenProps, "arena" | "status" | "onOpen" | "onCompare"> {
	tiles: readonly ArenaTile[];
	inspection: ArenaInspection | null;
	/** The attempt already kept, or null. */
	winner: string | null;
	now: number;
	onKeep: (winner: string) => void;
}

/** The summary line, the command that counts the changes, Compare changes, and a card for each attempt. */
function Attempts({ arena, tiles, inspection, winner, now, status, onOpen, onCompare, onKeep }: AttemptsProps) {
	const problem = inspectionProblem(inspection);
	return (
		<>
			<p className="arena-summary" role="status" data-arena-summary="true">{describeArenaSummary(tiles)}</p>
			<p className="arena-command" data-arena-command="true">
				<span>Changes counted with</span>
				<code>{arenaInspectCommand(arena)}</code>
			</p>
			{problem !== null && <p className="repository-problem" role="alert" data-problem="inspect">{problem}</p>}
			<button type="button" className="button-second arena-compare-open" data-action="compare" onClick={onCompare}>Compare changes</button>
			<ul className="arena-cards" aria-label="Attempts">
				{tiles.map(tile => <li key={tile.label}><Card tile={tile} now={now} keepOffered={offersKeep({ inspection, winner, hasWorktree: tile.worktree !== null, status })} onOpen={onOpen} onKeep={onKeep} /></li>)}
			</ul>
		</>
	);
}

/** An attempt: what it is and where it stands, one button that opens it, and Keep when it is offered. */
function Card({ tile, now, keepOffered, onOpen, onKeep }: { tile: ArenaTile; now: number; keepOffered: boolean; onOpen: ArenaScreenProps["onOpen"]; onKeep: (winner: string) => void }) {
	const time = timeTaken(tile.session, now);
	const body = (
		<>
			<span className="arena-card-icon" aria-hidden="true">{tile.session !== null && <SessionIcon session={tile.session} />}</span>
			<span className="row-text">
				<span className="row-line arena-card-head">
					<span className="row-name arena-label">{tile.label}</span>
					<CardStatus tile={tile} />
				</span>
				<span className="row-detail arena-tool">{tile.tool}</span>
				{time !== null && <span className="row-detail arena-time" data-time="true">{time}</span>}
				{tile.changes.map(line => <span key={line} className="row-detail arena-changes">{line}</span>)}
				{tile.worktree === null && tile.note !== null && <span className="row-detail arena-note">{tile.note}</span>}
			</span>
		</>
	);
	return (
		<article className={`arena-card bucket-${tile.bucket}`} data-attempt={tile.label} data-bucket={tile.bucket} aria-label={`${tile.label}: ${tile.words}`}>
			{tile.worktree === null
				? <div className="arena-card-main static">{body}</div>
				: (
					<button type="button" className="arena-card-main" data-open={tile.label} aria-label={`Open ${tile.label}`} onClick={() => onOpen(tile.worktree!.id, tile.session?.id)}>
						{body}
						<Chevron />
					</button>
				)}
			{keepOffered && <button type="button" className="button-second arena-keep" data-keep={tile.label} aria-label={`Keep ${tile.label}`} onClick={() => onKeep(tile.label)}>Keep</button>}
		</article>
	);
}

/** Where an attempt stands: its status's shape, when its agent has one, and the desktop's words. */
function CardStatus({ tile }: { tile: ArenaTile }) {
	return (
		<span className={`arena-status${tile.status ? ` status-${tile.status.kind}` : ""}${tile.seen ? " seen" : ""}`}>
			{tile.status !== null && <StatusGlyph status={tile.status} seen={tile.seen} />}
			<span className="arena-words">{tile.words}</span>
		</span>
	);
}

/** Only a Keep that ended, with the lists read again after it, takes the screen away: `gone` is false for a list that could not be read. */
function useLeaveAfterKeep({ settled, outcome }: Pick<ReturnType<typeof useKeep>, "settled" | "outcome">, gone: boolean, onLeft: ArenaScreenProps["onLeft"]): void {
	useEffect(() => {
		if (settled && outcome !== null && gone) onLeft(outcome);
	}, [settled, outcome, gone, onLeft]);
}
