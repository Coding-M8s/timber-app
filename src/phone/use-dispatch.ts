import { useEffect, useMemo, useRef, useState } from "react";
import type { DispatchIssue, DispatchRequest } from "../shared/dispatch";
import type { SuggestedIssue } from "../shared/issue-search";
import type { IssueTracker, Repository } from "../shared/model";
import { shownStart } from "../shared/phone/dispatch-shown";
import type { PhoneEngine } from "../shared/phone/methods";
import type { PullRequestList } from "../shared/pull-requests";
import type { SetupWait } from "../shared/setup-wait";
import { dispatchFollowUps, dispatchedIssues, workflowPicked } from "../mainview/dispatch-format";
import { limitOf } from "../mainview/dispatch-queue-format";
import { boardBodyOf } from "../mainview/issue-board-body";
import { useModelReads } from "../mainview/use-model-reads";
import { useRowPicks } from "../mainview/use-row-picks";
import { type PhoneDispatchReads, phoneDispatchRows, phoneDispatchSources } from "./dispatch-plan";
import { sendDispatch } from "./dispatch-send";
import { createPhoneIssueBoard } from "./issue-board";
import type { PhoneOrchestration } from "./orchestration-reads";
import { useDispatchAgents } from "./use-agents";
import { useIssueBoard } from "./use-issue-board";
import { useOrchestration } from "./use-orchestration";
import { useWorkflows } from "./use-workflows";
import { askedAgainWhenBusy } from "./when-busy";

/** The engine of the last connection that was there, so a lost connection keeps what was read, and the next one reads it all again. */
function useConnectedEngine(engine: PhoneEngine, connected: boolean): PhoneEngine {
	const [last, setLast] = useState(engine);
	useEffect(() => {
		if (connected) setLast(engine);
	}, [engine, connected]);
	return useMemo(() => ({
		...last,
		readDispatchAgents: askedAgainWhenBusy(last.readDispatchAgents),
		listArenaModels: askedAgainWhenBusy(last.listArenaModels),
		listWorkflows: askedAgainWhenBusy(last.listWorkflows),
		readChopOptions: askedAgainWhenBusy(last.readChopOptions),
		readSetupWait: askedAgainWhenBusy(last.readSetupWait),
	}), [last]);
}

/** What Timber's settings say of waiting for setup, or null until read, when the words say both ways. */
function useSetupWait(engine: PhoneEngine, repository: string): SetupWait | null {
	const [wait, setWait] = useState<SetupWait | null>(null);
	useEffect(() => {
		let alive = true;
		engine.readSetupWait(repository).then(read => alive && setWait(read), () => undefined);
		return () => {
			alive = false;
		};
	}, [engine, repository]);
	return wait;
}

/** The open issues of the tracker picked, read for this screen alone: the Issues screen keeps its own list and tracker. */
function useOpenIssues(engine: PhoneEngine, repository: string, connected: boolean) {
	const current = useRef(engine);
	current.current = engine;
	const [issues] = useState(() => {
		const board = createPhoneIssueBoard(repository, () => current.current);
		void board.pickList("open");
		return board;
	});
	const { board, view } = useIssueBoard(issues, engine, connected);
	const body = boardBodyOf(view, board.trackers, null);
	const found = body.kind === "issues" && body.good.result.outcome === "found" ? body.good.result : null;
	return { board, tracker: view.tracker, body, found, pickTracker: (tracker: IssueTracker) => void issues.pickTracker(tracker), refresh: () => void issues.refresh() };
}

export interface DispatchFormInput {
	engine: PhoneEngine;
	repository: Repository;
	/** The repository's board, whose queue the notes are read against, and which says how a dispatch with no answer went. */
	board: PhoneOrchestration;
	pullRequests: PullRequestList | undefined;
	connected: boolean;
	/** The dispatch began, or may have: back to the board. */
	onDone: () => void;
}

/** Each ticked issue with the digest of what the screen shows it starting, which the desktop compares (issue 1237). */
function asShown(issues: readonly DispatchIssue[], { agents, workflows }: ReturnType<typeof phoneDispatchSources>) {
	const listed = workflows?.ok ? workflows.workflows : [];
	return issues.map(issue => ({ ...issue, shown: shownStart(issue, agents, listed.find(({ name }) => name === issue.workflow) ?? null) ?? "none" }));
}

/** The one send of a dispatch. A refusal stays on the screen and counts up `again`, so what the phone shows is read again. */
function useSend({ engine, board, onDone, repository }: Pick<DispatchFormInput, "engine" | "board" | "onDone" | "repository">) {
	const [running, setRunning] = useState(false);
	const [refused, setRefused] = useState<string | null>(null);
	const [again, setAgain] = useState(0);
	const submit = async (request: Omit<DispatchRequest, "repository">) => {
		setRunning(true);
		setRefused(null);
		board.tell(null);
		const sent = await sendDispatch(engine, { repository: repository.path, ...request });
		setRunning(false);
		if (sent.outcome === "refused") {
			setAgain(count => count + 1);
			return setRefused(sent.message);
		}
		if (sent.outcome === "unknown") board.tell(sent.message);
		onDone();
	};
	return { running, refused, again, submit, forget: () => setRefused(null) };
}

/** The rows over what was read and chosen, with Timber's models for the tool of each ticked row's agent. */
function usePhoneRows(engine: PhoneEngine, issues: readonly SuggestedIssue[], reads: PhoneDispatchReads, limit: number, { choices, crew }: Pick<ReturnType<typeof useRowPicks>, "choices" | "crew">) {
	const { lists, read } = useModelReads(reads.repository.path, engine.listArenaModels);
	const sources = phoneDispatchSources(reads, limit, crew, lists);
	const rows = phoneDispatchRows(issues, choices, reads, sources);
	const tools = rows.flatMap(row => row.model?.tool ?? []).join(" ");
	useEffect(() => read(tools), [read, tools]);
	return { sources, rows };
}

/** What the Dispatch screen (issue 1094) holds and does: each issue's choices, the limit, and the one send, over what it reads. */
export function useDispatchForm({ engine, repository, board, pullRequests, connected, onDone }: DispatchFormInput) {
	const { path } = repository;
	const reading = useConnectedEngine(engine, connected);
	const open = useOpenIssues(reading, path, connected);
	const { dispatches } = useOrchestration(board, connected ? reading : null, repository, pullRequests);
	const send = useSend({ engine, board, onDone, repository });
	const agents = useDispatchAgents(reading, send.again);
	const workflows = useWorkflows(reading, path, true, send.again);
	const wait = useSetupWait(reading, path);
	const picks = useRowPicks(send.forget);
	const [picked, setLimit] = useState<number | null>(null);
	const limit = picked ?? limitOf(dispatches ?? undefined);
	const reads = { repository, trackers: open.board.trackers, dispatches, agents, workflows: workflows.read };
	const { sources, rows } = usePhoneRows(reading, open.found?.issues ?? [], reads, limit, picks);
	const issues = dispatchedIssues(rows);
	const { running, refused } = send;
	const { change, crew, pickCrew } = picks;
	return {
		...open, workflows, rows, issues, notOffered: sources.notOffered, agents: sources.agents, locations: sources.locations,
		dispatches, crew, pickCrew,
		limit, setLimit, running, refused, change,
		followUps: dispatchFollowUps(rows, wait ?? undefined),
		pickWorkflow: (key: string, workflow: string | null) => change(key, workflowPicked(workflow, sources)),
		ready: connected && !running && issues.length > 0 && rows.every(row => row.problem === null),
		// The limit goes along only when it was picked here, so one changed at the desktop meanwhile stays.
		submit: () => void send.submit({ issues: asShown(issues, sources), ...picked === null ? {} : { limit: picked } }),
	};
}
export type DispatchForm = ReturnType<typeof useDispatchForm>;
