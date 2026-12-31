import { useEffect, useId, useLayoutEffect, useRef } from "react";
import { mostUrgent, summarizeStatuses } from "../../shared/session-status";
import { headerColor } from "../../shared/worktree-tags";
import { orchestratorChatIn, orchestratorIn } from "../orchestration-state";
import { unseenStatuses } from "../seen-status";
import { AGENTS_TEXT, type AgentChat, type AgentRepository, agentRepositories, chatShown } from "../sidebar-agents-format";
import { keepChatFocused } from "../sidebar-focus";
import { useAppState, useStore } from "../store/react";
import type { SidebarListView } from "../../shared/layout";
import { describeRepository } from "../shell";
import { tagStyle, useShownTheme } from "../tag-style";
import { useStart } from "./Orchestrator";
import { OrchestratorPicker } from "./OrchestratorPicker";
import { SectionTitle } from "./SectionTitle";
import { AgentMarks } from "./WorktreeRow";

/** The sidebar's switch between its worktrees and their agents' chats (issue 1656). */
export function SidebarSwitch({ shown, onShow }: { shown: SidebarListView; onShow: (view: SidebarListView) => void }) {
	const button = (view: SidebarListView, label: string) => (
		<button type="button" aria-pressed={shown === view} onClick={() => onShow(view)}>{label}</button>
	);
	return (
		<div className="sidebar-switch" role="group" aria-label={AGENTS_TEXT.view}>
			{button("worktrees", AGENTS_TEXT.worktrees)}
			{button("agents", AGENTS_TEXT.agents)}
		</div>
	);
}

/** One chat's row: its name over its worktree, and its chip's mark. A click opens it in its worktree. */
function Chat({ chat, current }: { chat: AgentChat; current: boolean }) {
	const store = useStore();
	return (
		<button type="button" className="agent-chat" data-chat={chat.id} aria-current={current ? "true" : undefined} onClick={() => store.revealSession(chat.id, true)}>
			<span className="agent-chat-text">
				<span className="agent-chat-title" title={chat.title}>{chat.title}</span>
				<span className="agent-chat-detail" title={chat.detail}>{chat.detail}</span>
			</span>
			<span className="agent-chat-marks"><AgentMarks mark={chat.mark} /></span>
			{/* The marks are for the eye; this says the state. */}
			<span className="visually-hidden">{chat.mark.words}</span>
		</button>
	);
}

/** In place of the orchestrator's row while a repository has none: what it is, and the button that starts one. */
function Offer({ repository }: { repository: string }) {
	const store = useStore();
	const tile = orchestratorIn(useAppState(), repository);
	const { busy, failure, start } = useStart(store, repository);
	const runsId = useId();
	const { target, command, note } = tile;
	// With nothing to start, the button is off and the note says why.
	const runs = target === null ? undefined : [command === null ? null : AGENTS_TEXT.runs(command), AGENTS_TEXT.sent].filter(Boolean).join("\n");
	const press = async () => {
		if (target === null || await start(target) !== null) return;
		const chat = orchestratorChatIn(store.getState(), repository);
		if (chat !== null) store.revealSession(chat, true);
	};
	return (
		<div className="agent-offer">
			<span className="agent-offer-title">{AGENTS_TEXT.noOrchestrator}</span>
			<span className="agent-offer-text">{AGENTS_TEXT.offer}</span>
			{note !== null && <span className="agent-offer-text">{note}</span>}
			<button type="button" className="button primary" disabled={busy || target === null} title={runs} aria-describedby={runsId} onClick={() => void press()}>{AGENTS_TEXT.start}</button>
			<span id={runsId} hidden>{runs}</span>
			{failure !== null && <span className="orchestrator-problem" role="alert">{failure}</span>}
		</div>
	);
}

function Chats({ chats, current, className }: { chats: readonly AgentChat[]; current: string | null; className: string }) {
	return chats.length > 0 && (
		<ul className={className}>
			{chats.map(chat => <li key={chat.id}><Chat chat={chat} current={chat.id === current} /></li>)}
		</ul>
	);
}

/** A repository's header: it folds the repository, as in Worktrees, and while folded says what its agents need. */
function Header({ repository, open }: { repository: AgentRepository; open: boolean }) {
	const store = useStore();
	const state = useAppState();
	const theme = useShownTheme();
	const summaryId = useId();
	const color = headerColor(state.sidebarTags, { kind: "repository", path: repository.path });
	const statuses = open ? [] : unseenStatuses(state.terminals.filter(session => session.repository === repository.path), state.seenStatuses);
	const summary = summarizeStatuses(statuses);
	const className = ["group-head", repository.available ? "" : "unavailable", color === null ? "" : "colored"].filter(Boolean).join(" ");
	return (
		<div className={className} style={color === null ? undefined : tagStyle(color, theme)}>
			<button type="button" className="group-header" aria-expanded={open} aria-describedby={summary ? summaryId : undefined} title={describeRepository(repository)} onClick={() => store.toggleGroup(repository.path)}>
				<SectionTitle open={open} icons={state.sidebarIcons} path={repository.path} name={repository.name} />
				{summary && <span className={`group-status status-${mostUrgent(statuses)}`} aria-hidden="true">{summary}</span>}
			</button>
			{summary && <span id={summaryId} hidden>{`Agents: ${summary}.`}</span>}
		</div>
	);
}

/** The orchestrator's row, with the arrow that picks another chat (issue 1557). */
function Lead({ repository, chat, current }: { repository: string; chat: AgentChat; current: boolean }) {
	return (
		<div className={current ? "agent-lead current" : "agent-lead"}>
			<Chat chat={chat} current={current} />
			<OrchestratorPicker repository={repository} arrow />
		</div>
	);
}

/** A repository's orchestrator, its workers under it, and its other chats. */
function Repository({ repository, open, current }: { repository: AgentRepository; open: boolean; current: string | null }) {
	const orchestration = useAppState().preferences.showOrchestration;
	const { path, name, lead, offer, workers, others } = repository;
	return (
		<section className="group" aria-label={name} data-repository={path}>
			<Header repository={repository} open={open} />
			{open && (
				<>
					{lead !== null && <Lead repository={path} chat={lead} current={lead.id === current} />}
					{offer && <Offer repository={path} />}
					<Chats chats={workers} current={current} className="rows agent-chats agent-workers" />
					{/* With Orchestration off there is nothing for the rest to be other than. */}
					{orchestration && others.length > 0 && <p className="agent-others">{AGENTS_TEXT.others}</p>}
					<Chats chats={others} current={current} className="rows agent-chats" />
				</>
			)}
		</section>
	);
}

/**
 * The list the keyboard is in, kept on its chat when a change of state moves
 * the row: the browser drops the focus of an element that moves in the page.
 */
function useKeptFocus() {
	const list = useRef<HTMLDivElement>(null);
	const focused = list.current?.contains(document.activeElement) ? document.activeElement?.getAttribute("data-chat") : null;
	useLayoutEffect(() => keepChatFocused(list.current, focused, document.activeElement, document.body));
	return list;
}

/** The Agents view of the sidebar (issue 1656): each repository's chats, in the list that scrolls. */
export function SidebarAgents({ filter }: { filter: string }) {
	const store = useStore();
	const state = useAppState();
	const repositories = agentRepositories(state, filter);
	const current = chatShown(state);
	const list = useKeptFocus();
	const orchestration = state.preferences.showOrchestration;
	// Which agents are installed decides the one an offer starts.
	useEffect(() => {
		if (orchestration) void store.locateAgents();
	}, [store, orchestration]);
	const filtering = filter.trim() !== "";
	return (
		<>
			<div className="groups agent-groups" ref={list}>
				{repositories.map(repository => (
					// While a filter is typed, every repository with a match is open, as in Worktrees.
					<Repository key={repository.path} repository={repository} current={current} open={filtering || !state.layout.collapsed.includes(repository.path)} />
				))}
			</div>
			{state.loaded && repositories.length === 0 && <p className="sidebar-note">{filtering ? AGENTS_TEXT.nothing : AGENTS_TEXT.noChats}</p>}
		</>
	);
}
