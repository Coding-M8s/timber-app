import { useEffect, useId, useRef, useState } from "react";
import { isMac } from "../platform";
import { takesSidePanelKey } from "../side-panel-format";
import {
	BOTS_CLOSE_LABEL, BOTS_LOG_EMPTY, BOTS_NEEDS_YOU_HEADING, BOTS_NEW_LABEL, BOTS_NO_WORKTREE, BOTS_SKIP_HEADING, type BotRow,
	botSwitchHint, botSwitchLabel, botsPanelModel, describeBotItem, describeIssueKey, newBotBlockedReason,
} from "../bots-format";
import { SLACK_ACTION_WORDS, type SlackLine, slackStateMoves } from "../slack-format";
import type { BotItem } from "../store/bots-state";
import { useAppState, useStore } from "../store/react";
import { selectedWorktree } from "../store/state";
import type { AppStore } from "../store/store";
import { type ChoiceItem, RepositoryMenu } from "./RepositoryMenu";
import { SidePanelShell, toggleSidePanel, useSidePanelFocus } from "./SidePanel";
import { estimateTerminalSize } from "./TerminalPanel";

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
	if (items.length === 0) return null;
	return (
		<section className="bots-needs-you" aria-labelledby={headingId}>
			<h3 id={headingId} className="bots-heading">{BOTS_NEEDS_YOU_HEADING}</h3>
			<ul className="chops-panel-list">
				{items.map(item => {
					const words = describeBotItem(item);
					return (
						<li key={`${item.bot}\n${item.key}`} className="chops-panel-item bots-item" data-bot-item={`${item.bot}:${item.key}`}>
							<div className="bots-item-title">{words.title}</div>
							{item.detail !== "" && <div className="bots-item-detail">{item.detail}</div>}
							<div className="bots-actions">
								{words.startAgent && (
									<button type="button" className="button quiet" onClick={() => void store.startBotItem(repository, item, estimateTerminalSize(document.getElementById("workspace-panel")))}>
										Start agent
									</button>
								)}
								<button type="button" className="button quiet" onClick={() => void store.openLink(item.url)}>Open issue</button>
								<button type="button" className="button quiet" aria-label={`Dismiss ${words.title}`} onClick={() => store.dismissBotItem(repository, item.bot, item.key)}>Dismiss</button>
							</div>
						</li>
					);
				})}
			</ul>
		</section>
	);
}

type SlackMenuChoice = "callers" | "disconnect";

/**
 * A bot's Slack line (issue 672): its state, with Connect Slack or
 * Reconnect when it offers one, and the row's menu with Callers and
 * Disconnect Slack. A teammate's machine is offered nothing: only the
 * owner's machine connects, or a second app would be made for one bot.
 */
function SlackLineView({ store, repository, name, line }: { store: AppStore; repository: string; name: string; line: SlackLine }) {
	const menuButton = useRef<HTMLButtonElement>(null);
	const [menuAt, setMenuAt] = useState<{ left: number; top: number } | null>(null);
	const items: ChoiceItem<SlackMenuChoice>[] = [
		...(line.canPickCallers ? [{ id: "callers", label: "Callers…", description: `Add people of the workspace who may call ${name}`, choice: "callers" as const }] : []),
		...(line.canDisconnect ? [{ id: "disconnect", label: "Disconnect Slack", description: `Forget ${name}'s Slack tokens on this machine`, choice: "disconnect" as const }] : []),
	];
	const closeMenu = (backToOpener: boolean) => {
		setMenuAt(null);
		if (backToOpener) menuButton.current?.focus();
	};
	const act = () => {
		if (line.action === "reconnect") void store.readBots(repository);
		else store.openDialog({ kind: "slack-connect", repository, bot: name });
	};
	return (
		<div className={`bots-slack bots-slack-${line.tone}`} data-bot-slack={line.tone}>
			<span className="bots-slack-text">
				{line.text}
				{line.reason !== null && <> <span className="bots-slack-reason">{line.reason}</span></>}
			</span>
			{line.action !== null && (
				<button type="button" className="button quiet" aria-label={`${SLACK_ACTION_WORDS[line.action]} for ${name}`} onClick={act}>{SLACK_ACTION_WORDS[line.action]}</button>
			)}
			{items.length > 0 && (
				<button
					ref={menuButton}
					type="button"
					className="icon-button bots-slack-menu"
					aria-label={`Slack actions for ${name}`}
					aria-haspopup="menu"
					aria-expanded={menuAt !== null}
					title={`Slack actions for ${name}`}
					onClick={event => {
						if (menuAt !== null) return setMenuAt(null);
						const box = event.currentTarget.getBoundingClientRect();
						setMenuAt({ left: box.left, top: box.bottom });
					}}
				>
					<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
						<circle cx="3.5" cy="8" r="1.3" />
						<circle cx="8" cy="8" r="1.3" />
						<circle cx="12.5" cy="8" r="1.3" />
					</svg>
				</button>
			)}
			{menuAt !== null && (
				<RepositoryMenu
					label={`Slack actions for ${name}`}
					items={items}
					at={menuAt}
					onClose={closeMenu}
					onChoose={choice => {
						closeMenu(true);
						if (choice === "callers") store.openDialog({ kind: "slack-callers", repository, bot: name });
						else void store.disconnectSlack(repository, name);
					}}
				/>
			)}
		</div>
	);
}

function BotRowView({ store, repository, row }: { store: AppStore; repository: string; row: BotRow }) {
	const { bot } = row;
	const stateId = useId();
	return (
		<li className="chops-panel-item bots-row" data-bot={bot.name} data-bot-state={row.state}>
			<div className="bots-row-head">
				<span className="bots-row-name">{bot.name}</span>
				<span id={stateId} className={`bots-state bots-state-${row.state}`}>{row.stateWords}</span>
				{row.canSwitch && (
					<button
						type="button"
						role="switch"
						className="bots-switch"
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
			{row.summary !== null && <div className="bots-row-summary">{row.summary}</div>}
			{row.problem !== null && <div className="bots-row-problem" role="note">{row.problem}</div>}
			{row.slack !== null && <SlackLineView store={store} repository={repository} name={bot.name} line={row.slack} />}
			{row.last !== null && <div className="bots-row-last">Last: {row.last}</div>}
			<div className="bots-actions">
				{row.canApprove && (
					<button type="button" className="button quiet" onClick={() => void store.askBotApproval(repository, bot.name)}>Approve</button>
				)}
				<button type="button" className="button quiet" aria-label={`Edit ${bot.name}`} onClick={() => store.openBotFile(repository, bot.name)}>Edit</button>
			</div>
			<details className="bots-log">
				<summary>Log{row.log.length > 0 ? ` (${row.log.length})` : ""}</summary>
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
			</details>
		</li>
	);
}

export function BotsPanel() {
	const store = useStore();
	const state = useAppState();
	const titleId = useId();
	useSidePanelFocus("bots");
	const repository = selectedWorktree(state)?.repository.path ?? null;
	// Read as the view shows, and again when another repository is selected; later reads come with reloads and changes.
	useEffect(() => {
		if (repository !== null) void store.readBots(repository);
	}, [store, repository]);
	const view = repository === null ? undefined : state.bots[repository];
	const list = view?.list ?? null;
	// A Slack socket drops or comes back by itself: while one may, its state is read again now and then.
	const slackMoves = Object.values(view?.slack ?? {}).some(slackStateMoves);
	useEffect(() => {
		if (repository === null || !slackMoves) return;
		const timer = setInterval(() => void store.readSlackStates(repository), SLACK_STATE_EVERY_MS);
		return () => clearInterval(timer);
	}, [store, repository, slackMoves]);
	const model = botsPanelModel(list, view);
	const newBlocked = repository === null ? BOTS_NO_WORKTREE : newBotBlockedReason(list);
	const repositoryName = repository === null ? null : state.repositories.find(candidate => candidate.path === repository)?.name ?? null;

	const body = () => {
		if (repository === null) return <p className="dialog-note">{BOTS_NO_WORKTREE}</p>;
		return (
			<>
				<NeedsYou store={store} repository={repository} items={view?.needsYou ?? []} />
				{model.kind === "message"
					? <p className="dialog-note" role={model.problem ? "alert" : undefined}>{model.text}</p>
					: (
						<ul className="chops-panel-list bots-list" aria-label={`Bots of ${repositoryName ?? "the repository"}`}>
							{model.rows.map(row => <BotRowView key={row.bot.name} store={store} repository={repository} row={row} />)}
						</ul>
					)}
			</>
		);
	};

	return (
		<SidePanelShell
			view="bots"
			className="bots-panel"
			bodyClassName="bots-panel-body"
			titleId={titleId}
			context={repositoryName}
			closeLabel={BOTS_CLOSE_LABEL}
			actions={
				// Not `disabled`, which would drop the keyboard to the page.
				<button
					type="button"
					className="icon-button chops-panel-new"
					aria-label={BOTS_NEW_LABEL}
					aria-disabled={newBlocked !== null}
					title={newBlocked ?? BOTS_NEW_LABEL}
					onClick={() => {
						if (newBlocked === null && repository !== null) store.openDialog({ kind: "new-bot", repository });
					}}
				>
					<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
						<path d="M8 3v10M3 8h10" />
					</svg>
				</button>
			}
		>
			{body()}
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
