import { useEffect, useRef, useState } from "react";
import type { ArenaList, ArenaToolList } from "../shared/arenas";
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
import { type PhoneDispatchReads, phoneDispatchRows, phoneDispatchSources, whyTooLarge } from "./dispatch-plan";
import { sendDispatch } from "./dispatch-send";
import { createPhoneIssueBoard } from "./issue-board";
import type { PhoneOrchestration } from "./orchestration-reads";
import { useDispatchAgents } from "./use-agents";
import { useIssueBoard } from "./use-issue-board";
import { useOrchestration } from "./use-orchestration";
import { useWorkflows } from "./use-workflows";

/** The engine of the last connection that was there, so a lost connection keeps what was read, and the next one reads it all again. */
export function useConnectedEngine(engine: PhoneEngine, connected: boolean): PhoneEngine {
	const [last, setLast] = useState(engine);
	useEffect(() => {
		if (connected) setLast(engine);
	}, [engine, connected]);
	return last;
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

/** The tools Timber's arenas run (issue 1324), or null until read and after a read that got no answer, when Timber says for itself. */
function useArenaTools(engine: PhoneEngine, repository: string, again: number): ArenaToolList | null {
	const [tools, setTools] = useState<ArenaToolList | null>(null);
	useEffect(() => {
		let alive = true;
		engine.listArenaTools(repository).then(read => alive && setTools(read), () => alive && setTools(null));
		return () => {
			alive = false;
		};
	}, [engine, repository, again]);
	return tools;
}

/** What a race is judged against from the desktop (issue 1324): the arena tools, and whether its Timber has arenas. */
const useRaceReads = (engine: PhoneEngine, repository: string, again: number, arenas: ArenaList | undefined) =>
	({ tools: useArenaTools(engine, repository, again), unsupported: arenas?.state === "unsupported" });

/** The dispatch as it would be sent, and why it cannot be. The limit goes along only when it was picked here, so one changed at the desktop meanwhile stays. */
function dispatchOf(repository: string, issues: readonly DispatchIssue[], sources: ReturnType<typeof phoneDispatchSources>, limit: number | null) {
	const request = { issues: asShown(issues, sources), ...limit === null ? {} : { limit } };
	return { request, tooLarge: whyTooLarge({ repository, ...request }) };
}

/** Whether something is ticked, every row can start as chosen, and the request fits. */
const canSend = (issues: readonly DispatchIssue[], rows: ReturnType<typeof phoneDispatchRows>, tooLarge: string | null) =>
	tooLarge === null && issues.length > 0 && rows.every(row => row.problem === null);

/** Workers at once: the desktop's, until one is picked here. */
function useLimit(dispatches: ReturnType<typeof useOrchestration>["dispatches"]) {
	const [picked, setLimit] = useState<number | null>(null);
	return { picked, limit: picked ?? limitOf(dispatches ?? undefined), setLimit };
}

/** What each row's Race box and its agents are drawn from, or undefined where nothing can be raced. */
function racingOf({ race, agents, locations }: ReturnType<typeof phoneDispatchSources>, choices: ReturnType<typeof useRowPicks>["choices"]) {
	return race === undefined ? undefined : { sources: race, agents, locations, choices };
}

/** The open issues of the tracker picked, read for this screen alone: the Issues screen keeps its own list and tracker. */
export function useOpenIssues(engine: PhoneEngine, repository: string, connected: boolean) {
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
	/** The repository's arenas, which say whether the Timber found has any, so whether an issue can be raced. */
	arenas?: ArenaList | undefined;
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
	const tools = rows.flatMap(row => [row, ...row.race?.racers ?? []]).flatMap(each => each.model?.tool ?? []).join(" ");
	useEffect(() => read(tools), [read, tools]);
	return { sources, rows };
}

/** What the Dispatch screen (issue 1094) holds and does: each issue's choices, the limit, and the one send, over what it reads. */
export function useDispatchForm({ engine, repository, board, pullRequests, arenas, connected, onDone }: DispatchFormInput) {
	const { path } = repository;
	const reading = useConnectedEngine(engine, connected);
	const open = useOpenIssues(reading, path, connected);
	const { dispatches } = useOrchestration(board, connected ? reading : null, repository, pullRequests);
	const send = useSend({ engine, board, onDone, repository });
	const agents = useDispatchAgents(reading, send.again);
	const workflows = useWorkflows(reading, path, true, send.again);
	const wait = useSetupWait(reading, path);
	const race = useRaceReads(reading, path, send.again, arenas);
	const picks = useRowPicks(send.forget);
	const { picked, limit, setLimit } = useLimit(dispatches);
	const reads = { repository, trackers: open.board.trackers, dispatches, agents, workflows: workflows.read, race };
	const { sources, rows } = usePhoneRows(reading, open.found?.issues ?? [], reads, limit, picks);
	const issues = dispatchedIssues(rows);
	const { running, refused } = send;
	const { change, crew, pickCrew, choices } = picks;
	const { request, tooLarge } = dispatchOf(path, issues, sources, picked);
	return {
		...open, workflows, rows, issues, notOffered: sources.notOffered, agents: sources.agents, locations: sources.locations,
		dispatches, crew, pickCrew, tooLarge,
		racing: racingOf(sources, choices),
		limit, setLimit, running, refused, change,
		followUps: dispatchFollowUps(rows, wait ?? undefined),
		pickWorkflow: (key: string, workflow: string | null) => change(key, workflowPicked(workflow, sources)),
		ready: connected && !running && canSend(issues, rows, tooLarge),
		submit: () => void send.submit(request),
	};
}
export type DispatchForm = ReturnType<typeof useDispatchForm>;
