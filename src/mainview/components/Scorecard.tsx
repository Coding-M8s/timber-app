import { useCallback, useEffect, useState } from "react";
import { appPrHistoryCommand } from "../../shared/pull-request-history";
import type { ScorecardRecord } from "../../shared/scorecard";
import { SCORECARD_PERIODS, SCORECARD_TEXT, type ScorecardCell, type ScorecardPeriod, type ScorecardRow, scorecardTable } from "../scorecard-format";
import { useStore } from "../store/react";

/** The scorecard as the window has it: being read, or its record, null when it could not be. */
export type ScorecardRead = { state: "loading" } | { state: "read"; record: ScorecardRecord | null };

export interface ScorecardViewProps {
	/** The repository's name. */
	name: string;
	read: ScorecardRead;
	period: ScorecardPeriod;
	/** The time the periods are counted back from. */
	now: number;
	/** Why the record was not cleared, or null. */
	refused?: string | null;
	onPeriod: (period: ScorecardPeriod) => void;
	onBack: () => void;
	onClear: () => void;
	onOpenPullRequest: (url: string) => void;
}

function cellText({ text, few }: ScorecardCell) {
	return <>{text}{few && <span className="scorecard-few"> {SCORECARD_TEXT.few}</span>}</>;
}

/** One agent, model, and effort level, and under it each pull request with its own numbers. */
function rowSection({ onOpenPullRequest }: ScorecardViewProps, row: ScorecardRow) {
	const { columns } = SCORECARD_TEXT;
	return (
		<li key={row.key} className="scorecard-row">
			<h3 className="scorecard-row-title">{row.agent}</h3>
			<dl className="scorecard-values">
				<div><dt>{columns.model}</dt><dd>{row.model}</dd></div>
				<div><dt>{columns.effort}</dt><dd>{row.effort}</dd></div>
				<div><dt>{columns.issues}</dt><dd>{row.issues}</dd></div>
				<div><dt>{columns.rounds}</dt><dd>{cellText(row.rounds)}</dd></div>
				<div><dt>{columns.checks}</dt><dd>{cellText(row.checks)}</dd></div>
				<div><dt>{columns.merge}</dt><dd>{cellText(row.merge)}</dd></div>
			</dl>
			{row.few && <p className="scorecard-note">{SCORECARD_TEXT.fewIssues}</p>}
			{row.several > 0 && <p className="scorecard-note">{row.several === 1 ? "1 issue" : `${row.several} issues`} had more than one agent.</p>}
			<details>
				<summary>{SCORECARD_TEXT.pulls} ({row.pulls.length})</summary>
				<ul className="scorecard-pulls">{row.pulls.map(pull => (
					<li key={pull.url}>
						<button type="button" className="text-button" onClick={() => onOpenPullRequest(pull.url)}>{pull.label}</button>
						<span>{pull.task}</span>
						<span>{columns.rounds}: {pull.rounds}</span>
						<span>{columns.checks}: {pull.checks}</span>
						<span>{columns.merge}: {pull.merge}</span>
					</li>
				))}</ul>
			</details>
		</li>
	);
}

/** What is missing from the dates and first checks, and why. */
function missing(record: ScorecardRecord) {
	if (record.unread === 0) return null;
	const pulls = record.unread === 1 ? "1 pull request" : `${record.unread} pull requests`;
	return <p className="scorecard-note" role="status">Dates or first checks are still missing for {pulls}.{record.problem === undefined ? "" : ` ${record.problem}`}</p>;
}

function table(props: ScorecardViewProps, record: ScorecardRecord) {
	const { rows, undated } = scorecardTable(record.entries, props.period, props.now);
	return (
		<>
			{missing(record)}
			{undated > 0 && <p className="scorecard-note">{undated === 1 ? "1 pull request is" : `${undated} pull requests are`} only under All time: when {undated === 1 ? "it" : "they"} merged is not known.</p>}
			{rows.length === 0
				? <p className="scorecard-empty">{SCORECARD_TEXT.empty}</p>
				: <ul className="scorecard-rows">{rows.map(row => rowSection(props, row))}</ul>}
		</>
	);
}

/** Clear, which asks once more before it does. */
function ClearRecord({ onClear }: { onClear: () => void }) {
	const [asking, setAsking] = useState(false);
	if (!asking) return <button type="button" className="button quiet" onClick={() => setAsking(true)}>{SCORECARD_TEXT.clear}</button>;
	return (
		<span className="scorecard-confirm" role="group" aria-label={SCORECARD_TEXT.clear}>
			<span>{SCORECARD_TEXT.confirmClear}</span>
			<button type="button" className="button danger" onClick={() => { setAsking(false); onClear(); }}>{SCORECARD_TEXT.confirm}</button>
			<button type="button" className="button quiet" onClick={() => setAsking(false)}>{SCORECARD_TEXT.cancel}</button>
		</span>
	);
}

/**
 * A repository's scorecard (issue 1248), in place of the Orchestration
 * board's groups. Only its body scrolls.
 */
export function ScorecardView(props: ScorecardViewProps) {
	const { name, read, period, refused = null } = props;
	return (
		<main className="workspace orchestration-board scorecard" aria-label={`${SCORECARD_TEXT.heading} of ${name}`}>
			<header className="orchestration-header">
				<div className="orchestration-heading">
					<h2>{SCORECARD_TEXT.heading}</h2>
					<span className="orchestration-repository">{name}</span>
					<button type="button" className="button scorecard-back" onClick={props.onBack}>{SCORECARD_TEXT.back}</button>
				</div>
				<label className="scorecard-period">
					{SCORECARD_TEXT.period}{" "}
					<select className="field-input" value={period} onChange={event => props.onPeriod(event.target.value as ScorecardPeriod)}>
						{SCORECARD_PERIODS.map(each => <option key={each.id} value={each.id}>{each.label}</option>)}
					</select>
				</label>
			</header>
			<div className="scorecard-body">
				{read.state === "loading" && <p className="scorecard-empty" role="status">{SCORECARD_TEXT.loading}</p>}
				{read.state === "read" && (read.record === null ? <p className="scorecard-empty" role="alert">{SCORECARD_TEXT.unreadable}</p> : table(props, read.record))}
				<ul className="scorecard-counting">{SCORECARD_TEXT.notes.map(note => <li key={note}>{note}</li>)}</ul>
				<p className="scorecard-note">Dates and first checks are read with <code>{appPrHistoryCommand("<branch>")}</code>.</p>
				<p className="scorecard-note">{SCORECARD_TEXT.local}</p>
				{refused !== null && <p className="scorecard-note" role="alert">{refused}</p>}
				<div className="scorecard-actions"><ClearRecord onClear={props.onClear} /></div>
			</div>
		</main>
	);
}

/** The scorecard of a repository, read when it opens and again once cleared. */
export function Scorecard({ repository, name, onBack }: { repository: string; name: string; onBack: () => void }) {
	const store = useStore();
	const [read, setRead] = useState<ScorecardRead>({ state: "loading" });
	const [period, setPeriod] = useState<ScorecardPeriod>("month");
	const [refused, setRefused] = useState<string | null>(null);
	const load = useCallback(() => store.readScorecard(repository).then(record => setRead({ state: "read", record })), [store, repository]);
	useEffect(() => void load(), [load]);
	const clear = () => void store.clearScorecard(repository).then(answer => {
		setRefused(answer.outcome === "refused" ? answer.message : null);
		return load();
	});
	return (
		<ScorecardView
			name={name} read={read} period={period} now={Date.now()} refused={refused}
			onPeriod={setPeriod} onBack={onBack} onClear={clear}
			onOpenPullRequest={url => void store.openLink(url)}
		/>
	);
}
