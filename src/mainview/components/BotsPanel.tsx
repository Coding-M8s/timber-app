import { useEffect, useId, useState } from "react";
import { isMac } from "../platform";
import { takesSidePanelKey } from "../side-panel-format";
import {
	BOTS_CLOSE_LABEL, type BotsPanelModel, BOTS_LOG_EMPTY, BOTS_NEEDS_YOU_HEADING, BOTS_FILTER_FROM, BOTS_NEW_LABEL, NEEDS_YOU_SHOWN, BOTS_SKIP_HEADING, type BotRow,
	botSwitchHint, botSwitchLabel, botsPanelModel, describeBotItem, describeIssueKey, botMenuEntries, filterBotRows, newBotBlockedReason, BOTS_NO_WORKTREE,
} from "../bots-format";
import { SLACK_ACTION_WORDS, type SlackLine, slackStateMoves } from "../slack-format";
import type { BotItem, BotsView } from "../store/bots-state";
import { useAppState, useStore } from "../store/react";
import { type AppState, selectedWorktree } from "../store/state";
import type { AppStore } from "../store/store";
import { PanelEmpty, PanelError, PanelFilter, PanelLoading, PanelMenu, type PanelMenuItem } from "./SidePanelStates";
import { SidePanelShell, toggleSidePanel, useSidePanelFocus } from "./SidePanel";
import { estimateTerminalSize } from "../terminal-look";

/*
 * The side panel's Bots view: the bots of the selected worktree's
 * repository, from `.timber/bots/` of its primary checkout (see
 * docs/design.md, "Bots", and docs/architecture.md, "Bots"). At the top, the
 * bot items that need the person; then one row per bot with its state and
 * its switch, its log, and its skip list; New bot in the header.
 */

/** While the view shows and a Slack bot may lose or find Slack by itself, its state is read again this often. */
const SLACK_STATE_EVERY_MS = 10_000;

const timeOf = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function NeedsYou({ store, repository, items }: { store: AppStore; repository: string; items: readonly BotItem[] }) {
	const headingId = useId();
	const [all, setAll] = useState(false);
	if (items.length === 0) return null;
	const shown = all ? items : items.slice(0, NEEDS_YOU_SHOWN);
	const more = items.length - shown.length;
	return (
		<section className="bots-needs-you" aria-labelledby={headingId}>
			<h3 id={headingId} className="bots-heading">{BOTS_NEEDS_YOU_HEADING}</h3>
			<ul className="chops-panel-list">
				{shown.map((item, index) => {
					const words = describeBotItem(item);
					return (
						<li key={`${item.bot}\n${item.key}`} className="chops-panel-item bots-item" data-bot-item={`${item.bot}:${item.key}`}>
							<div className="bots-item-title">{words.title}</div>
							{item.detail !== "" && <div className="bots-item-detail">{item.detail}</div>}
							<div className="bots-actions">
								{words.startAgent && (
									<button type="button" className="button quiet" data-side-panel-focus={index === 0 ? "" : undefined} onClick={() => void store.startBotItem(repository, item, estimateTerminalSize(document.getElementById("workspace-panel")))}>
										Start agent
									</button>
								)}
								<button type="button" className="button quiet" data-side-panel-focus={index === 0 && !words.startAgent ? "" : undefined} onClick={() => void store.openLink(item.url)}>Open issue</button>
								<button type="button" className="button quiet" aria-label={`Dismiss ${words.title}`} onClick={() => store.dismissBotItem(repository, item.bot, item.key)}>Dismiss</button>
							</div>
						</li>
					);
				})}
			</ul>
			{more > 0 && <button type="button" className="text-button bots-needs-you-more" onClick={() => setAll(true)}>{`and ${more} more`}</button>}
		</section>
	);
}

/**
 * A bot's Slack line (issue 672): its state, with Connect Slack or
 * Reconnect when it offers one. Callers… and Disconnect Slack are in the
 * bot's ⋯ menu (issue 757). A teammate's machine is offered nothing: only
 * the owner's machine connects, or a second app would be made for one bot.
 */
function SlackLineView({ store, repository, name, line }: { store: AppStore; repository: string; name: string; line: SlackLine }) {
	const act = () => {
		if (line.action === "reconnect") void store.readBots(repository);
		else store.openDialog({ kind: "slack-connect", repository, bot: name });
	};
	return (
		<div className={`bots-slack bots-slack-${line.tone}`} data-bot-slack={line.tone}>
			<span className="bots-slack-text" title={line.reason === null ? line.text : `${line.text} ${line.reason}`}>
				{line.text}
				{line.reason !== null && <> <span className="bots-slack-reason">{line.reason}</span></>}
			</span>
			{line.action !== null && (
				<button type="button" className="button small bots-slack-action" aria-label={`${SLACK_ACTION_WORDS[line.action]} for ${name}`} onClick={act}>{SLACK_ACTION_WORDS[line.action]}</button>
			)}
		</div>
	);
}

/** A bot's ⋯ menu: Edit, and Callers… and Disconnect Slack when its Slack line offers them. */
function botMenuItems(store: AppStore, repository: string, row: BotRow): PanelMenuItem[] {
	const name = row.bot.name;
	const actions = {
		edit: () => store.openBotFile(repository, name),
		callers: () => store.openDialog({ kind: "slack-callers", repository, bot: name }),
		disconnect: () => void store.disconnectSlack(repository, name),
	};
	return botMenuEntries(row.slack).map(entry => ({ label: entry.label, onSelect: actions[entry.id] }));
}

/** A bot's Log, unfolded in its row under its actions line: its latest lines, newest first, then the skip list with Retry on each. */
function BotLog({ store, repository, row, id, open }: { store: AppStore; repository: string; row: BotRow; id: string; open: boolean }) {
	const { bot } = row;
	return (
		<div id={id} className="bots-log" hidden={!open}>
			{row.log.length === 0 ? <p className="bots-log-empty">{BOTS_LOG_EMPTY}</p> : (
				<ol className="bots-log-list" data-bot-log={bot.name}>
					{[...row.log].reverse().map((entry, index) => (
						<li key={`${entry.at}-${index}`}><time dateTime={new Date(entry.at).toISOString()}>{timeOf(entry.at)}</time> {entry.text}</li>
					))}
				</ol>
			)}
			{row.skip.length > 0 && (
				<>
					<h4 className="bots-heading">{BOTS_SKIP_HEADING}</h4>
					<ul className="bots-skip-list" data-bot-skip={bot.name}>
						{row.skip.map(key => (
							<li key={key}>
								<span>{describeIssueKey(key)}</span>
								<button type="button" className="button quiet" aria-label={`Retry ${describeIssueKey(key)} for ${bot.name}`} onClick={() => store.retryBotKey(repository, bot.name, key)}>Retry</button>
							</li>
						))}
					</ul>
				</>
			)}
		</div>
	);
}

/** A bot's actions line, as the approved mock (issue 757): Approve… when it needs it and Log on the left, its ⋯ menu at the right. */
function BotActions({ store, repository, row, first, logOpen, logId, onLog }: { store: AppStore; repository: string; row: BotRow; first: boolean; logOpen: boolean; logId: string; onLog: () => void }) {
	const { bot } = row;
	return (
		<div className="bots-actions">
			{row.canApprove && (
				<button type="button" className="button small primary" onClick={() => void store.askBotApproval(repository, bot.name)}>Approve…</button>
			)}
			<button type="button" className="button small quiet bots-log-toggle" aria-expanded={logOpen} aria-controls={logId} onClick={onLog}>
				<svg aria-hidden="true" width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
					<path d={logOpen ? "M3 6l5 5 5-5" : "M6 3l5 5-5 5"} />
				</svg>
				{`Log${row.log.length > 0 ? ` (${row.log.length})` : ""}`}
			</button>
			<span className="bots-actions-end">
				<PanelMenu label={`Actions for ${bot.name}`} items={botMenuItems(store, repository, row)} focusTarget={first && !row.canSwitch} />
			</span>
		</div>
	);
}

function BotRowView({ store, repository, row, first }: { store: AppStore; repository: string; row: BotRow; first: boolean }) {
	const { bot } = row;
	const stateId = useId();
	const logId = useId();
	const [logOpen, setLogOpen] = useState(false);
	return (
		<li className="chops-panel-item bots-row" data-bot={bot.name} data-bot-state={row.state}>
			<div className="bots-row-head">
				<span className="bots-row-name" title={bot.name}>{bot.name}</span>
				<span id={stateId} className={`bots-state bots-state-${row.state}`}>{row.stateWords}</span>
				{row.canSwitch && (
					<button
						type="button"
						role="switch"
						className="bots-switch"
						data-side-panel-focus={first ? "" : undefined}
						aria-checked={bot.on}
						aria-label={botSwitchLabel(bot.name)}
						aria-describedby={stateId}
						title={botSwitchHint(row)}
						onClick={() => void (bot.on ? store.turnBotOff(repository, bot.name) : store.turnBotOn(repository, bot.name))}
					>
						<span className="bots-switch-knob" aria-hidden="true" />
					</button>
				)}
			</div>
			{row.summary !== null && <div className="bots-row-summary" title={row.summary}>{row.summary}</div>}
			{row.problem !== null && <div className="bots-row-problem" role="note">{row.problem}</div>}
			{row.slack !== null && <SlackLineView store={store} repository={repository} name={bot.name} line={row.slack} />}
			{row.last !== null && <div className="bots-row-last" title={`Last: ${row.last}`}>Last: {row.last}</div>}
			<BotActions store={store} repository={repository} row={row} first={first} logOpen={logOpen} logId={logId} onLog={() => setLogOpen(value => !value)} />
			<BotLog store={store} repository={repository} row={row} id={logId} open={logOpen} />
		</li>
	);
}

/** Read the bots as the view shows and when another repository is selected, and a moving Slack state now and then. */
function useBotsReading(store: AppStore, repository: string | null, view: BotsView | undefined): void {
	// Read as the view shows, and again when another repository is selected; later reads come with reloads and changes.
	useEffect(() => {
		if (repository !== null) void store.readBots(repository);
	}, [store, repository]);
	// A Slack socket drops or comes back by itself: while one may, its state is read again now and then.
	const slackMoves = Object.values(view?.slack ?? {}).some(slackStateMoves);
	useEffect(() => {
		if (repository === null || !slackMoves) return;
		const timer = setInterval(() => void store.readSlackStates(repository), SLACK_STATE_EVERY_MS);
		return () => clearInterval(timer);
	}, [store, repository, slackMoves]);
}

interface BotsBodyProps {
	store: AppStore;
	repository: string;
	view: BotsView | undefined;
	model: BotsPanelModel;
	filter: string;
	repositoryName: string | null;
	newBlocked: string | null;
}

/** What the view shows in place of its list: grey rows while reading, a failed read with Retry, or the empty view with New bot. */
function BotsMessage({ store, repository, shown, newBlocked }: { store: AppStore; repository: string; shown: Extract<BotsPanelModel, { kind: "message" }>; newBlocked: string | null }) {
	switch (shown.state) {
		case "reading":
			return <PanelLoading label={shown.text} rows={6} />;
		case "failed":
			return <PanelError title="Could not list the bots" detail={shown.text} onRetry={() => void store.readBots(repository)} />;
		case "empty":
			return (
				<PanelEmpty
					icon="bots"
					title="No bots in this repository"
					text={shown.text}
					action={newBlocked === null && (
						<button type="button" className="button small" data-side-panel-focus="state" onClick={() => store.openDialog({ kind: "new-bot", repository })}>{BOTS_NEW_LABEL}</button>
					)}
				/>
			);
		default:
			return <PanelEmpty icon="bots" title="Bots need a newer Timber" text={shown.text} />;
	}
}

/** The view's body: the cards that need the person, then the bots, filtered by name. */
function BotsBody({ store, repository, view, model, filter, repositoryName, newBlocked }: BotsBodyProps) {
	const needsYou = view?.needsYou ?? [];
	if (model.kind === "message") {
		return (
			<>
				<NeedsYou store={store} repository={repository} items={needsYou} />
				<BotsMessage store={store} repository={repository} shown={model} newBlocked={newBlocked} />
			</>
		);
	}
	const rows = filterBotRows(model.rows, filter);
	return (
		<>
			<NeedsYou store={store} repository={repository} items={needsYou} />
			{rows.length === 0
				? <PanelEmpty icon="search" title="No bots match" text={`"${filter.trim()}" matches no bot's name.`} />
				: (
					<ul className="chops-panel-list bots-list" aria-label={`Bots of ${repositoryName ?? "the repository"}`}>
						{rows.map((row, index) => <BotRowView key={row.bot.name} store={store} repository={repository} row={row} first={index === 0 && needsYou.length === 0} />)}
					</ul>
				)}
		</>
	);
}

/** What the Bots view shows for the selected worktree's repository. */
function botsPanelFacts(state: AppState) {
	const repository = selectedWorktree(state)?.repository.path ?? null;
	if (repository === null) return { repository, view: undefined, model: botsPanelModel(null, undefined), newBlocked: BOTS_NO_WORKTREE, repositoryName: null };
	const view: BotsView | undefined = state.bots[repository];
	const list = view?.list ?? null;
	const repositoryName = state.repositories.find(candidate => candidate.path === repository)?.name ?? null;
	return { repository, view, model: botsPanelModel(list, view), newBlocked: newBotBlockedReason(list), repositoryName };
}

/** New bot, in the header. Not `disabled`, which would drop the keyboard to the page. */
function NewBotButton({ store, repository, blocked }: { store: AppStore; repository: string | null; blocked: string | null }) {
	return (
		<button
			type="button"
			className="icon-button chops-panel-new"
			aria-label={BOTS_NEW_LABEL}
			aria-disabled={blocked !== null}
			title={blocked ?? BOTS_NEW_LABEL}
			onClick={() => {
				if (blocked === null && repository !== null) store.openDialog({ kind: "new-bot", repository });
			}}
		>
			<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
				<path d="M8 3v10M3 8h10" />
			</svg>
		</button>
	);
}

export function BotsPanel() {
	const store = useStore();
	const state = useAppState();
	const titleId = useId();
	const [filter, setFilter] = useState("");
	useSidePanelFocus("bots");
	const { repository, view, model, newBlocked, repositoryName } = botsPanelFacts(state);
	useBotsReading(store, repository, view);
	const filtering = model.kind === "listed" && model.rows.length > BOTS_FILTER_FROM;

	return (
		<SidePanelShell
			view="bots"
			className="bots-panel"
			bodyClassName="bots-panel-body"
			titleId={titleId}
			context={repositoryName}
			closeLabel={BOTS_CLOSE_LABEL}
			toolbar={filtering && <PanelFilter label="Filter bots" value={filter} onChange={setFilter} />}
			actions={<NewBotButton store={store} repository={repository} blocked={newBlocked} />}
		>
			{repository === null
				? <PanelEmpty icon="bots" title="No worktree selected" text="Pick a worktree in the sidebar to see its repository's bots." />
				: <BotsBody store={store} repository={repository} view={view} model={model} filter={filter} repositoryName={repositoryName} newBlocked={newBlocked} />}
		</SidePanelShell>
	);
}

/**
 * Shows or hides the Bots view from the keyboard, as its rail button does
 * (issue 757). It draws nothing. It listens on the window in the capture
 * phase, so it hears the keys of a focused terminal too. The key is taken
 * only when it can show or hide the panel.
 */
export function BotsShortcut() {
	const store = useStore();
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (!takesSidePanelKey(event, store.getState(), isMac(), "bots")) return;
			event.preventDefault();
			// A held chord shows or hides the panel once.
			if (!event.repeat) toggleSidePanel(store, "bots");
		};
		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, [store]);
	return null;
}
