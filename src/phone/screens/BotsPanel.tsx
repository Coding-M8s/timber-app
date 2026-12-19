import { useId, useLayoutEffect, useRef } from "react";
import { describeIssueKey } from "../../mainview/bots-format";
import type { BotOverviewRow } from "../../shared/bot-overview";
import { describeShownStatus } from "../../shared/session-status";
import type { TerminalSession } from "../../shared/terminal";
import { BOTS_READING, type BotSession, approvalNote, botSessions, botTime, botsMessage, canTurn, switchLabel, switchWaits } from "../bots-view";
import { sessionKindLabel, sessionStatus, statusClass } from "../phone-format";
import type { BotsState } from "../use-bots";
import { type Places, useHoldPlace } from "../use-hold-place";
import { useKeepPlace } from "../use-keep-place";
import { usePull } from "../use-pull";
import { Chevron, PullStrip, SessionIcon } from "./parts";

export interface BotsPanelProps {
	bots: BotsState;
	/** The sessions of every worktree of the repository that can be opened: a bot works in worktrees of its own. */
	sessions: readonly TerminalSession[];
	/** Open a session's Terminal screen, in its own worktree. */
	onOpenSession: (session: TerminalSession) => void;
}

/** The place in the list is held by the bot at its top. */
const BOT_PLACES: Places = { selector: "[data-bot]", keyOf: element => element.getAttribute("data-bot") };

/**
 * The repository's bots (issue 917), as the desktop's Bots view shows them: each with its state, its problem, what it
 * did last, its Slack state, and the sessions it started. A switch turns one on or off. Approving, making, and editing
 * a bot, and connecting Slack, stay on the desktop.
 */
export function BotsPanel({ bots, sessions, onOpenSession }: BotsPanelProps) {
	const scroller = useRef<HTMLDivElement>(null);
	const { read, load, problem } = bots;
	const { pull, touch } = usePull(scroller, load);
	useKeepPlace(scroller);
	useHoldPlace(scroller, BOT_PLACES);
	useLayoutEffect(() => {
		if (scroller.current) scroller.current.scrollTop = bots.scrollTop.current;
	}, [bots.scrollTop]);
	const overview = read.result;
	const failed = problem ?? read.problem;
	return (
		<div ref={scroller} className="scroller bots-view" role="region" aria-label="Bots" data-panel="bots" onScroll={event => { bots.scrollTop.current = event.currentTarget.scrollTop; }} {...touch}>
			<PullStrip refreshing={read.reading && overview !== null} pull={pull} />
			{failed !== null && <p className="repository-problem" role="alert">{failed}</p>}
			{overview === null && read.problem === null && <p className="empty" data-loading="true">{BOTS_READING}</p>}
			{overview !== null && (overview.state === "listed"
				? overview.bots.map(row => <BotRow key={row.name} row={row} bots={bots} sessions={botSessions(row, sessions)} onOpenSession={onOpenSession} />)
				: <p className={overview.state === "failed" ? "repository-problem" : "empty"} data-bots={overview.state}>{botsMessage(overview)}</p>)}
		</div>
	);
}

function BotRow({ row, bots, sessions, onOpenSession }: { row: BotOverviewRow; bots: BotsState; sessions: readonly BotSession[]; onOpenSession: (session: TerminalSession) => void }) {
	const stateId = useId();
	const hintId = useId();
	const note = approvalNote(row);
	const waits = !bots.connected || switchWaits(bots.turning, row.name);
	return (
		<section className="bot" data-bot={row.name} data-bot-state={row.state}>
			<div className="bot-head">
				<span className="bot-name">{row.name}</span>
				<span id={stateId} className={`bot-state bot-state-${row.state}`}>{row.stateWords}</span>
				{canTurn(row) && (
					<button type="button" role="switch" className="bot-switch" aria-checked={row.on} aria-label={switchLabel(row.name)} aria-describedby={row.switchHint === null ? stateId : `${stateId} ${hintId}`} aria-busy={bots.turning?.name === row.name} disabled={waits} onClick={() => bots.turn(row.name, !row.on)}>
						<span className="switch" data-on={row.on} aria-hidden="true" />
					</button>
				)}
			</div>
			{canTurn(row) && row.switchHint !== null && <p id={hintId} className="bot-line" data-bot-hint="">{row.switchHint}</p>}
			{row.summary !== null && <p className="bot-line">{row.summary}</p>}
			{row.problem !== null && <p className="bot-line bot-problem">{row.problem}</p>}
			{note !== null && <p className="bot-line">{note}</p>}
			{row.slack !== null && <p className={`bot-line bot-slack-${row.slack.tone}`} data-bot-slack={row.slack.tone}>{row.slack.reason === null ? row.slack.text : `${row.slack.text} ${row.slack.reason}`}</p>}
			{row.last !== null && <p className="bot-line" data-bot-last="">Last, {botTime(row.last.at, Date.now())}: {row.last.text}</p>}
			{sessions.map(each => <BotSessionRow key={each.session.id} {...each} onOpen={() => onOpenSession(each.session)} />)}
		</section>
	);
}

/** A session the bot started: its issue, and its status as the Sessions tab says it. */
function BotSessionRow({ session, issue, title, onOpen }: BotSession & { onOpen: () => void }) {
	const status = sessionStatus(session);
	return (
		<button type="button" className="row bot-session" data-session={session.id} onClick={onOpen}>
			<SessionIcon session={session} />
			<span className="row-text">
				<span className="row-name">{`${describeIssueKey(issue)} ${title}`.trim()}</span>
				{status === null
					? <span className="row-detail">{sessionKindLabel(session)}</span>
					: <span className={`row-detail ${statusClass(status.kind)}`} data-status={status.kind}>{describeShownStatus(status)}</span>}
			</span>
			<Chevron />
		</button>
	);
}
