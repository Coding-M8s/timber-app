import { type ComponentProps, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { type FinishBranch, type FinishPullRequest, type LandedClose, type LandingFinishPlanAnswer, landedCloseCommand } from "../../shared/landing-finish";
import type { Repository } from "../../shared/model";
import { describeDonePreview } from "../../shared/timber-done";
import { CLEAN_UP_EXPIRY_NOTE, CLEAN_UP_IGNORED_NOTE, describeReadySessions } from "../clean-up-format";
import { FINISH_ASKING, FINISH_HOW, FINISH_LABEL, FINISH_LANDING_OWN, FINISH_NO_ROWS, FINISH_OVER_LIMIT, FINISH_SECTIONS, type FinishRow, describeFinishEffect, describeFinishSubmit, describeFinishTitle, describeMerged, finishCommands, finishLossOf, finishOrder, finishRows, finishing } from "../landing-finish";
import { cleanUpOptions, createCleanUpSession, previewedRows } from "../store/clean-up-session";
import { useAppState, useStore } from "../store/react";
import type { DialogRequest } from "../store/state";
import { CleanUpLoading, runningSessionsIn, storeRemovalParts } from "./CleanUpMergedDialog";
import { OperationDialog } from "./OperationDialog";

type FinishRequest = Extract<DialogRequest, { kind: "finish-landing" }>;

export interface LandingFinishViewProps {
	/** The repository's name in the list. */
	repository: string;
	/** The landing's own, merged pull request. */
	pullRequest: FinishPullRequest;
	rows: readonly FinishRow[];
	/** How many worktrees are still being previewed. */
	loading: number;
	/** Every preview command, one a line. */
	previews: string;
	/** How many sessions run in the worktree at this path now, which removing it ends. */
	runningSessions: (path: string) => number;
	onTick: (branch: string, ticked: boolean) => void;
	onTickAll: (ticked: boolean) => void;
	onRefresh: () => void;
	onFinish: () => void;
	onClose: () => void;
}

/** The dialog both before and after there is a plan, under one kind. */
function FinishFrame({ repository, ...dialog }: { repository: string } & Pick<ComponentProps<typeof OperationDialog>, "command" | "submitLabel" | "canSubmit" | "cancelLabel" | "destructive" | "onSubmit" | "onClose" | "children">) {
	return (
		<OperationDialog
			kind="finish-landing"
			title={describeFinishTitle(repository)}
			submission={{ running: false, failure: null }}
			runningLabel="Finishing"
			failureTitle="Nothing was removed or closed"
			{...dialog}
		/>
	);
}

function Name({ row }: { row: FinishRow }) {
	return (
		<>
			{row.worktree !== null && <span className="path">{row.worktree}</span>}
			{row.kind === "landing" && <span className="clean-up-reason">{FINISH_LANDING_OWN}</span>}
		</>
	);
}

function ReadyRow({ row, pullRequest, runningSessions, onTick }: { row: FinishRow } & Pick<LandingFinishViewProps, "pullRequest" | "runningSessions" | "onTick">) {
	const sessions = row.removes ? describeReadySessions(runningSessions(row.worktree!)) : null;
	return (
		<li className="clean-up-row">
			<label className="done-check clean-up-name">
				<input type="checkbox" checked={row.ticked} disabled={row.state === "loading"} onChange={event => onTick(row.branch, event.target.checked)} />
				<span>{row.branch}</span>
			</label>
			<Name row={row} />
			<span className="clean-up-reason">{describeFinishEffect(row, pullRequest)}</span>
			{row.note && <span className="done-warning">{row.note}</span>}
			{sessions && <span className="done-warning">{sessions}</span>}
		</li>
	);
}

/**
 * What Finish merged branches shows (issue 1552): each branch with what would
 * happen to it, or why it is left alone, and every command before it runs.
 * Only Finish removes or closes anything.
 */
export function LandingFinishView(props: LandingFinishViewProps) {
	const { repository, pullRequest, rows, loading, previews, onTickAll } = props;
	const open = rows.filter(row => row.state !== "left");
	const left = rows.filter(row => row.state === "left");
	const ticked = finishing(rows).length;
	return (
		<FinishFrame
			repository={repository}
			command={finishCommands(rows, pullRequest)}
			submitLabel={describeFinishSubmit(ticked)}
			canSubmit={ticked > 0 && loading === 0}
			destructive
			onSubmit={props.onFinish}
			onClose={props.onClose}
		>
			<div className="done-preview clean-up" aria-live="polite">
				<p className="done-line">{describeMerged(pullRequest.number)}.</p>
				<CleanUpLoading count={loading} />
				<div className="clean-up-ready-head">
					<p className="done-files-title">{FINISH_SECTIONS.finish} ({open.length})</p>
					{open.length > 0 && (
						<div className="clean-up-select" role="group" aria-label={FINISH_SECTIONS.finish}>
							<button type="button" className="text-button" onClick={() => onTickAll(true)}>Select all</button>
							<button type="button" className="text-button" onClick={() => onTickAll(false)}>Select none</button>
						</div>
					)}
				</div>
				{open.length === 0 ? <p className="done-line">{FINISH_NO_ROWS}</p> : (
					<ul className="clean-up-list" aria-label={FINISH_SECTIONS.finish}>
						{open.map(row => <ReadyRow key={row.branch} row={row} pullRequest={pullRequest} runningSessions={props.runningSessions} onTick={props.onTick} />)}
					</ul>
				)}
				{left.length > 0 && (
					<>
						<p className="done-files-title">{FINISH_SECTIONS.left} ({left.length})</p>
						<ul className="clean-up-list" aria-label={FINISH_SECTIONS.left}>
							{left.map(row => (
								<li key={row.branch} className="clean-up-row">
									<span className="clean-up-name">{row.branch}</span>
									<Name row={row} />
									<span className="clean-up-reason">{row.reason}</span>
								</li>
							))}
						</ul>
					</>
				)}
				<p className="done-line">{CLEAN_UP_IGNORED_NOTE}</p>
				<p className="done-line">{FINISH_HOW}</p>
				{previews !== "" && (
					<>
						<p className="done-hint">{CLEAN_UP_EXPIRY_NOTE}</p>
						<div className="done-preview-foot">
							<pre className="dialog-command" aria-label="Preview commands">{previews}</pre>
							{loading === 0 && <button type="button" className="button quiet done-refresh" onClick={props.onRefresh}>Preview again</button>}
						</div>
					</>
				)}
			</div>
		</FinishFrame>
	);
}

/** Before there is a plan: asking for it, or why there is none. */
function Unplanned({ repository, message, onClose }: { repository: string; message: string | null; onClose: () => void }) {
	return (
		<FinishFrame
			repository={repository}
			command={null}
			submitLabel={FINISH_LABEL}
			canSubmit={false}
			cancelLabel="Close"
			onSubmit={onClose}
			onClose={onClose}
		>
			<p className="done-line" role="status">{message ?? FINISH_ASKING}</p>
		</FinishFrame>
	);
}

/** The plan's rows with one removal session over its worktrees, which previews each. */
function Planned({ request, repository, pullRequest, branches }: { request: FinishRequest; repository: Repository; pullRequest: FinishPullRequest; branches: readonly FinishBranch[] }) {
	const store = useStore();
	const state = useAppState();
	const close = useRef<LandedClose[]>([]);
	const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
	const [session] = useState(() => {
		const removed = finishOrder(branches).filter(branch => branch.left === null && branch.worktree !== null);
		// Reviews are kept, so the session is not told what else could become of them.
		const { reviewOf: _reviewOf, apply: _apply, ...parts } = storeRemovalParts(store, request.repository);
		return createCleanUpSession({
			...parts,
			candidates: removed.flatMap(branch => parts.current(branch.worktree!) ?? []),
			lossOf: finishLossOf(new Map(removed.map(branch => [branch.worktree!, branch.head ?? ""]))),
			overLimitReason: FINISH_OVER_LIMIT,
			apply: items => {
				// A preview that expired just now takes its row out, and its pull request stays open with it.
				const stays = new Set(removed.filter(branch => !items.some(item => item.worktree.path === branch.worktree)).map(branch => branch.branch));
				void store.finishLanding({ repository: request.repository, id: request.id, close: close.current.filter(one => !stays.has(one.branch)), items });
			},
		});
	});
	const sessionState = useSyncExternalStore(listener => session.subscribe(listener), () => session.getState(), () => session.getState());
	useEffect(() => {
		session.start();
		return () => session.stop();
	}, [session]);

	const rows = finishRows(branches, sessionState, unticked);
	const running = runningSessionsIn(state, repository);
	const tick = (names: readonly string[], ticked: boolean) => {
		const next = new Set(unticked);
		for (const name of names) {
			if (ticked) next.delete(name);
			else next.add(name);
		}
		setUnticked(next);
		session.tickMany(branches.flatMap(branch => (names.includes(branch.branch) && branch.worktree !== null ? [branch.worktree] : [])), ticked);
	};
	const finish = () => {
		const ticked = finishing(rows);
		close.current = ticked.flatMap(row => (row.closes ? [{ branch: row.branch, number: row.closes.number, command: landedCloseCommand(row.closes.number, pullRequest) }] : []));
		if (ticked.some(row => row.removes)) {
			if (!session.remove()) return;
		} else void store.finishLanding({ repository: request.repository, id: request.id, close: close.current, items: [] });
		store.closeDialog();
	};

	return (
		<LandingFinishView
			repository={repository.name}
			pullRequest={pullRequest}
			rows={rows}
			loading={rows.filter(row => row.state === "loading").length}
			previews={previewedRows(sessionState).map(row => describeDonePreview(row.worktree.path, cleanUpOptions(row.review))).join("\n")}
			runningSessions={path => {
				const worktree = repository.worktrees.find(candidate => candidate.path === path);
				return worktree ? running(worktree) : 0;
			}}
			onTick={(branch, ticked) => tick([branch], ticked)}
			onTickAll={ticked => tick(branches.map(branch => branch.branch), ticked)}
			onRefresh={() => session.refresh()}
			onFinish={finish}
			onClose={() => store.closeDialog()}
		/>
	);
}

/**
 * Finish merged branches for one landing (issue 1552). Opening it asks what
 * would happen, which changes nothing. It closes itself when the repository
 * leaves the list or the landing is another one.
 */
export function LandingFinishDialog({ request }: { request: FinishRequest }) {
	const store = useStore();
	const state = useAppState();
	const repository = state.repositories.find(candidate => candidate.path === request.repository && candidate.available);
	const gone = repository === undefined || state.landings[request.repository]?.id !== request.id;
	const [answer, setAnswer] = useState<LandingFinishPlanAnswer | null>(null);
	useEffect(() => {
		if (gone) store.closeDialog();
	}, [gone, store]);
	useEffect(() => {
		let asked = true;
		void store.planLandingFinish({ repository: request.repository, id: request.id }).then(planned => {
			if (asked) setAnswer(planned);
		});
		return () => {
			asked = false;
		};
	}, [store, request.repository, request.id]);
	if (gone) return null;
	if (answer?.outcome !== "planned") return <Unplanned repository={repository.name} message={answer?.message ?? null} onClose={() => store.closeDialog()} />;
	return <Planned request={request} repository={repository} pullRequest={answer.pullRequest} branches={answer.branches} />;
}
