import { type ReactNode, useEffect, useRef } from "react";
import {
	CLEAN_UP_EXPIRY_NOTE, CLEAN_UP_IGNORED_NOTE, CLEAN_UP_LABEL, describeCleanUpCommands, describeCleanUpCount, describeCleanUpSessionsTotal, describeCleanUpSubmit, describeCleanUpTitle, describeReadyEffect,
	describeReadySessions,
} from "../../mainview/clean-up-format";
import { DONE_REMOTE_NOTE } from "../../mainview/done-format";
import { worktreeLabel } from "../../mainview/format";
import { type CleanUpRow, type CleanUpSessionState, cleanUpOptions, previewedRows, readyRows, tickedRows } from "../../mainview/store/clean-up-session";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { PullRequestList } from "../../shared/pull-requests";
import type { TerminalSession } from "../../shared/terminal";
import { describeDonePreview } from "../../shared/timber-done";
import type { CleanUpRun, CleanUpSnapshot, CleanUpStanding, RunStatus } from "../clean-up";
import { DONE_REVIEW_LINE } from "../done-format";
import { useBackCloses } from "../use-back-closes";
import { useCleanUp } from "../use-clean-up";
import type { HeldDrafts } from "../use-held-edits";
import { DangerButton } from "./DoneSheet";

/** The row of a repository's sheet that opens Clean up merged (issue 1263). Off, it says why, as Remove repository under it does. */
export function CleanUpMergedRow({ off, busy, onChoose }: { off: string | null; busy: boolean; onChoose: () => void }) {
	const on = off === null && !busy;
	return (
		<div className="sheet-rows">
			<button type="button" className="row action-row" data-action="clean-up-merged" aria-disabled={!on} onClick={() => on && onChoose()}>
				<span className="row-text">
					<span className="row-name">{CLEAN_UP_LABEL}</span>
					{off !== null && <span className="row-detail" data-off="clean-up">{off}</span>}
				</span>
			</button>
		</div>
	);
}

export interface CleanUpHostProps {
	/** Null while the desktop cannot be asked. */
	engine: PhoneEngine | null;
	/** The repository whose sheet is open, as the list has it now. */
	repository: Repository;
	pullRequests: PullRequestList | undefined;
	sessions: readonly TerminalSession[];
	/** This phone's edits not saved yet: a worktree with some is not removed. */
	drafts: HeldDrafts;
	/** Read the repository and its pull requests again. */
	onReadAgain: () => void;
	onClose: () => void;
}

/** The Clean up merged sheet in place of a repository's sheet. The back gesture closes it unless removals run. */
export function CleanUpHost({ engine, repository, pullRequests, sessions, drafts, onReadAgain, onClose }: CleanUpHostProps) {
	const { snapshot, controller } = useCleanUp({ engine, repository, pullRequests, drafts, onRan: onReadAgain });
	const running = snapshot.run?.running === true;
	useBackCloses(true, () => {
		if (running) return false;
		onClose();
		return true;
	});
	const runningIn = (worktree: Worktree) => {
		// The worktree as listed now, as its sessions are closed by.
		const id = repository.worktrees.find(each => each.path === worktree.path)?.id;
		return sessions.filter(session => session.worktree === id && session.state.kind === "running").length;
	};
	return (
		<CleanUpView
			repository={repository.name}
			snapshot={snapshot}
			runningIn={runningIn}
			blocked={controller.blocked}
			onTick={controller.tick}
			onTickAll={controller.tickAll}
			onRefresh={controller.refresh}
			onReadAgain={onReadAgain}
			onRemove={controller.remove}
			onClose={onClose}
		/>
	);
}

export interface CleanUpViewProps {
	/** The repository's name in the list. */
	repository: string;
	snapshot: CleanUpSnapshot;
	/** How many sessions run in the worktree now, which removing it ends. */
	runningIn: (worktree: Worktree) => number;
	/** Why this phone does not remove the worktree at this path, or null. */
	blocked: (path: string) => string | null;
	onTick: (path: string, ticked: boolean) => void;
	onTickAll: (ticked: boolean) => void;
	onRefresh: () => void;
	onReadAgain: () => void;
	/** Remove every ticked Ready row but those at these paths. */
	onRemove: (blocked: ReadonlySet<string>) => void;
	onClose: () => void;
}

/** What the sheet draws of its snapshot, so a test can draw every state. */
export function CleanUpView({ repository, snapshot, onClose, ...rest }: CleanUpViewProps) {
	const sheet = useRef<HTMLDivElement>(null);
	// The focus goes in, to the sheet itself, as it did for the sheet this one takes the place of.
	useEffect(() => sheet.current?.focus(), []);
	const { run, standing } = snapshot;
	const running = run?.running === true;
	const title = describeCleanUpTitle(repository);
	return (
		<div className="sheet-backdrop" data-sheet="clean-up" onClick={event => event.target === event.currentTarget && !running && onClose()}>
			<div ref={sheet} className="sheet" role="dialog" aria-modal="true" tabIndex={-1} aria-label={title}>
				<h2 className="sheet-title">{title}</h2>
				{run !== null && <Report repository={repository} run={run} />}
				<Standing standing={standing} {...rest} />
				<button type="button" className="button-second" data-action="cancel" disabled={running} onClick={onClose}>{run === null ? "Cancel" : "Close"}</button>
			</div>
		</div>
	);
}

const STATUS_WORDS: Record<RunStatus["kind"], string> = { waiting: "Waiting", removing: "Removing…", removed: "Removed", "not-started": "Not started", failed: "Not removed", unheard: "No answer" };

/** How far a run is, or how it ended. */
function runLine(repository: string, { rows, running }: CleanUpRun): string {
	const done = rows.filter(row => row.status.kind !== "waiting" && row.status.kind !== "removing").length;
	if (running) return `Removing ${Math.min(done + 1, rows.length)} of ${rows.length}. One already sent finishes on the desktop, also when this phone is locked.`;
	return describeCleanUpCount(repository, rows.filter(row => row.status.kind === "removed").length, rows.length);
}

/** Each worktree sent to Remove with how it stands, and why the ones that did not go. */
function Report({ repository, run }: { repository: string; run: CleanUpRun }) {
	const skipped = run.running ? 0 : run.rows.filter(row => row.status.kind === "not-started").length;
	return (
		<>
			<p className="sheet-note" role="status" data-run="line">{runLine(repository, run)}</p>
			{skipped > 0 && <p className="sheet-note sheet-warning" data-run="stopped">{skipped === 1 ? "1 was" : `${skipped} were`} not started, because the connection was lost or the page was left.</p>}
			<ul className="clean-up-rows" aria-label="Removals">
				{run.rows.map(({ worktree, status }) => (
					<li key={worktree.path} className="clean-up-item" data-run-row={status.kind} data-path={worktree.path}>
						<span className="clean-up-name">{worktreeLabel(worktree)}</span>
						<span className="clean-up-detail">{STATUS_WORDS[status.kind]}</span>
						{"problem" in status && <span className="clean-up-error">{status.problem}</span>}
					</li>
				))}
			</ul>
		</>
	);
}

type StandingProps = Omit<CleanUpViewProps, "repository" | "snapshot" | "onClose">;

function Standing({ standing, onReadAgain, ...rest }: StandingProps & { standing: CleanUpStanding }) {
	switch (standing.kind) {
		case "choosing": return <Choosing session={standing.session} {...rest} />;
		// A read can fail on a live connection, and nothing then reads by itself.
		case "reading": return (
			<>
				<p className="sheet-note" role="status" data-loading="true">Reading the list again…</p>
				<ReadAgain onPress={onReadAgain} />
			</>
		);
		case "unavailable": return (
			<>
				<p className="commit-blocker" data-blocker="sheet">{standing.reason}</p>
				{standing.readAgain && <ReadAgain onPress={onReadAgain} />}
			</>
		);
		default: return null;
	}
}

function ReadAgain({ onPress }: { onPress: () => void }) {
	return <button type="button" className="button-second" data-action="read-again" onClick={onPress}>Read again</button>;
}

type ChoosingProps = Omit<StandingProps, "onReadAgain"> & { session: CleanUpSessionState };

/** The rows to choose among, what Remove does, the commands, and Remove. */
function Choosing({ session, runningIn, blocked, onTick, onTickAll, onRefresh, onRemove }: ChoosingProps) {
	const ready = readyRows(session);
	// A worktree with edits on this phone stays Ready, as on the desktop, but its box is off and Remove leaves it.
	const held = new Map(ready.flatMap(row => {
		const reason = blocked(row.worktree.path);
		return reason === null ? [] : [[row.worktree.path, reason] as const];
	}));
	const ticked = tickedRows(session).filter(row => !held.has(row.worktree.path));
	const loading = session.rows.filter(row => row.kind === "loading").length;
	const total = describeCleanUpSessionsTotal(ticked.reduce((sum, row) => sum + runningIn(row.worktree), 0));
	const paths = ticked.map(row => row.worktree.path);
	return (
		<>
			{loading > 0 && <p className="sheet-note" role="status" data-loading="true">Asking Timber what removing {loading === 1 ? "1 worktree" : `${loading} worktrees`} would do. Nothing is removed by asking.</p>}
			<ReadyHead count={ready.length} onTickAll={onTickAll} />
			<ul className="clean-up-rows" aria-label="Ready">
				{ready.map(row => (
					<ReadyItem key={row.worktree.path} row={row} ticked={!held.has(row.worktree.path) && !session.unticked.has(row.worktree.path)} held={held.get(row.worktree.path) ?? null} sessions={describeReadySessions(runningIn(row.worktree))} onTick={onTick} />
				))}
			</ul>
			<Skipped session={session} />
			<p className="sheet-note">{CLEAN_UP_IGNORED_NOTE}</p>
			<p className="sheet-note">{DONE_REMOTE_NOTE} {DONE_REVIEW_LINE}</p>
			<p className="sheet-note">{CLEAN_UP_EXPIRY_NOTE}</p>
			<Commands label="Previewed with" name="preview">{previewedRows(session).map(row => describeDonePreview(row.worktree.path, cleanUpOptions(row.review))).join("\n")}</Commands>
			{loading === 0 && <button type="button" className="button-second" data-action="preview-again" onClick={onRefresh}>Preview again</button>}
			<Commands label="Runs on the desktop" name="sheet">{describeCleanUpCommands(paths, ready.length)}</Commands>
			{total !== null && <p className="sheet-note sheet-warning" role="alert" data-warning="sessions">{total}</p>}
			<DangerButton key={JSON.stringify([paths, total])} action="remove" label={describeCleanUpSubmit(paths.length)} disabled={paths.length === 0 || loading > 0} onPress={() => onRemove(new Set(held.keys()))} />
		</>
	);
}

function ReadyHead({ count, onTickAll }: { count: number; onTickAll: (ticked: boolean) => void }) {
	return (
		<div className="clean-up-head">
			<div className="commit-label">Ready ({count})</div>
			{count > 0 && (
				<>
					<button type="button" className="text-button" data-action="select-all" onClick={() => onTickAll(true)}>Select all</button>
					<button type="button" className="text-button" data-action="select-none" onClick={() => onTickAll(false)}>Select none</button>
				</>
			)}
		</div>
	);
}

function ReadyItem({ row, ticked, held, sessions, onTick }: { row: Extract<CleanUpRow, { kind: "ready" }>; ticked: boolean; held: string | null; sessions: string | null; onTick: (path: string, ticked: boolean) => void }) {
	return (
		<li className="clean-up-item" data-ready={row.worktree.path}>
			<label className="clean-up-check">
				<input type="checkbox" checked={ticked} disabled={held !== null} onChange={event => onTick(row.worktree.path, event.target.checked)} />
				<span className="clean-up-name">{worktreeLabel(row.worktree)}</span>
			</label>
			<span className="clean-up-detail mono">{row.worktree.path}</span>
			<span className="clean-up-detail">{describeReadyEffect(row.worktree)}</span>
			{row.warning !== null && <span className="clean-up-warning">{row.warning}</span>}
			{sessions !== null && <span className="clean-up-warning">{sessions}</span>}
			{held !== null && <span className="clean-up-warning" data-held="true">{held}</span>}
		</li>
	);
}

function Skipped({ session }: { session: CleanUpSessionState }) {
	const skipped = session.rows.filter((row): row is Extract<CleanUpRow, { kind: "skipped" }> => row.kind === "skipped");
	if (skipped.length === 0) return null;
	return (
		<>
			<div className="commit-label">Skipped ({skipped.length})</div>
			<ul className="clean-up-rows" aria-label="Skipped">
				{skipped.map(row => (
					<li key={row.worktree.path} className="clean-up-item" data-skipped={row.worktree.path}>
						<span className="clean-up-name">{worktreeLabel(row.worktree)}</span>
						<span className="clean-up-detail mono">{row.worktree.path}</span>
						<span className="clean-up-detail">{row.reason}</span>
						{row.failure !== null && <span className="clean-up-detail">Timber says: {row.failure.diagnostic}</span>}
					</li>
				))}
			</ul>
		</>
	);
}

function Commands({ label, name, children }: { label: string; name: string; children: ReactNode }) {
	return (
		<>
			<div className="commit-label">{label}</div>
			<pre className="commands" data-commands={name}>{children}</pre>
		</>
	);
}
