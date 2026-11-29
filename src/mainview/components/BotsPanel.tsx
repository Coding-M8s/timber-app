import { useEffect, useId } from "react";
import { CHOPS_PANEL_ID } from "../chops-panel-format";
import {
	BOTS_CLOSE_LABEL, BOTS_LOG_EMPTY, BOTS_NEEDS_YOU_HEADING, BOTS_NEW_LABEL, BOTS_NO_WORKTREE, BOTS_PANEL_TITLE, BOTS_SKIP_HEADING, type BotRow,
	botSwitchHint, botSwitchLabel, botsPanelModel, describeBotItem, describeIssueKey, newBotBlockedReason,
} from "../bots-format";
import type { BotItem } from "../store/bots-state";
import { useAppState, useStore } from "../store/react";
import { selectedWorktree } from "../store/state";
import type { AppStore } from "../store/store";
import { SidePanelTitle, hideSidePanel, useSidePanelFocus } from "./SidePanel";
import { estimateTerminalSize } from "./TerminalPanel";

/*
 * The side panel's Bots view: the bots of the selected worktree's
 * repository, from `.timber/bots/` of its primary checkout (see
 * docs/design.md, "Bots", and docs/architecture.md, "Bots"). At the top, the
 * bot items that need the person; then one row per bot with its state and
 * its switch, its log, and its skip list; New bot in the header.
 */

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
	const model = botsPanelModel(list, view);
	const newBlocked = repository === null ? BOTS_NO_WORKTREE : newBotBlockedReason(list);

	const body = () => {
		if (repository === null) return <p className="dialog-note">{BOTS_NO_WORKTREE}</p>;
		return (
			<>
				<NeedsYou store={store} repository={repository} items={view?.needsYou ?? []} />
				{model.kind === "message"
					? <p className="dialog-note" role={model.problem ? "alert" : undefined}>{model.text}</p>
					: (
						<ul className="chops-panel-list bots-list" aria-label={`Bots of ${state.repositories.find(candidate => candidate.path === repository)?.name ?? "the repository"}`}>
							{model.rows.map(row => <BotRowView key={row.bot.name} store={store} repository={repository} row={row} />)}
						</ul>
					)}
			</>
		);
	};

	return (
		<aside id={CHOPS_PANEL_ID} className="chops-panel bots-panel" data-view="bots" aria-labelledby={titleId} tabIndex={-1}>
			<div className="chops-panel-head">
				<SidePanelTitle view="bots" titleId={titleId} title={BOTS_PANEL_TITLE} />
				{/* Not `disabled`, which would drop the keyboard to the page. */}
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
				<button type="button" className="icon-button chops-panel-close" aria-label={BOTS_CLOSE_LABEL} title={BOTS_CLOSE_LABEL} onClick={() => hideSidePanel(store)}>
					<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
						<path d="M4 4l8 8M12 4l-8 8" />
					</svg>
				</button>
			</div>
			<div className="chops-panel-body bots-panel-body">{body()}</div>
		</aside>
	);
}
