import { type CSSProperties, type ReactNode, type RefObject, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import type { Repository, Worktree } from "../../shared/model";
import { type ReviewDeduction, type ReviewDocument, type ReviewRecord, describeReviewCommand } from "../../shared/review-artifact";
import { COPY_LINK_LABEL } from "../review-link-format";
import {
	REQUIREMENT_LABELS, VERDICT_LABELS, VERIFICATION_LABELS, actSummary, buildDecisionsMessage, diffSize, findingsToAct, linksDeductions, reviewHeading, reviewersText,
	noReviewText, roundLabel, safeLink, splitDecisions, syncLook,
} from "../review-artifact-format";
import type { ReviewFold, ReviewPlace } from "../review-place";
import { useAppState, useStore } from "../store/react";
import type { AppState, OlderRound, ReviewTab } from "../store/state";
import type { AppStore } from "../store/store";
import { type CardContext, FindingCard, QuestionCard } from "./ReviewFinding";
import { useReviewPlace } from "./use-review-place";

/** What the parts of the tab share. */
interface PanelParts {
	state: AppState;
	repository: Repository;
	worktree: Worktree;
	tab: ReviewTab;
	record: ReviewRecord;
	/** The round shown: the latest, or an older one read from the ref. */
	review: ReviewDocument;
	context: CardContext;
	loginKnown: boolean;
	/** Where the person left off in this round, and which sections they had open. */
	place: ReviewPlace;
	/** The verdict's box: while it is scrolled away, the score bar shows. */
	verdict: RefObject<HTMLDivElement | null>;
}

/** A section that folds out, open when it was open the last time this round showed (issue 1175). Keyed by the round where it is drawn. */
function Fold({ place, name, summary, className, onOpen, children }: {
	place: ReviewPlace;
	name: ReviewFold;
	summary: string;
	className?: string;
	/** Runs each time the section shows open, by a click or because it was left open. */
	onOpen?: () => void;
	children: ReactNode;
}) {
	const [open, setOpen] = useState(() => place.open.has(name));
	const opened = useEffectEvent(() => onOpen?.());
	useEffect(() => {
		if (open) opened();
	}, [open]);
	return (
		<details className={className ? `report-details ${className}` : "report-details"} open={open} onToggle={event => {
			const now = event.currentTarget.open;
			if (now) place.open.add(name);
			else place.open.delete(name);
			setOpen(now);
		}}>
			<summary data-place={`fold ${name}`}>{summary}</summary>
			{children}
		</details>
	);
}

/** The round picker: older rounds can be read, and only the latest takes decisions. */
function RoundPicker({ parts }: { parts: PanelParts }) {
	const store = useStore();
	const id = useId();
	const { record, tab, worktree } = parts;
	const latest = record.round ?? 1;
	const shown = tab.round?.round ?? latest;
	return (
		<span className="report-round">
			<label htmlFor={id}>round</label>
			<select id={id} className="report-round-select" value={shown} onChange={event => void store.showReviewRound(worktree.id, Number(event.target.value))}>
				{[...record.rounds].reverse().map(round => <option key={round} value={round}>{roundLabel(round, latest)}</option>)}
			</select>
		</span>
	);
}

/** The verdict and the score, in one box colored by the verdict. */
function VerdictBox({ parts: { review, verdict } }: { parts: PanelParts }) {
	return (
		<div ref={verdict} tabIndex={-1} className={`report-verdict verdict-${review.verdict.state}`} role="group" aria-label="Verdict">
			<span className="report-verdict-label">{VERDICT_LABELS[review.verdict.state]}</span>
			{review.score !== null && <span className="report-score">{review.score.value} / 100</span>}
		</div>
	);
}

/** The verdict and the score in a thin bar over the top of the tab, while their box is scrolled away (issue 1176). It is outside what scrolls, so neither showing it nor the keyboard on its button moves the report. */
function ScoreBar({ review, verdict }: { review: ReviewDocument; verdict: RefObject<HTMLDivElement | null> }) {
	/** While shown, how wide the tab's scroll bar is, which stays uncovered; null while hidden. */
	const [beside, setBeside] = useState<number | null>(null);
	useEffect(() => {
		const box = verdict.current;
		const panel = box?.closest<HTMLElement>(".report-tab");
		if (!box || !panel) return;
		const seen = new IntersectionObserver(entries => setBeside(entries.at(-1)!.isIntersecting ? null : panel.offsetWidth - panel.clientWidth), { root: panel });
		seen.observe(box);
		return () => seen.disconnect();
	}, [verdict]);
	const toTop = () => {
		verdict.current?.closest(".report-tab")?.scrollTo({ top: 0 });
		// The button goes with the bar, so the keyboard goes on from the box the bar stood for.
		verdict.current?.focus({ preventScroll: true });
	};
	return (
		<div className={beside === null ? "report-score-bar" : "report-score-bar shown"} style={{ right: beside ?? 0 }} role="group" aria-label="Score">
			<span className={`report-verdict-label verdict-${review.verdict.state}`}>{VERDICT_LABELS[review.verdict.state]}</span>
			<span className="report-mono">{review.score?.value} / 100</span>
			<button type="button" className="report-inline-button" onClick={toTop}>Back to top</button>
		</div>
	);
}

/** Branch, commit, base, diff size, pull request, and who reviewed. */
function TargetDetails({ parts }: { parts: PanelParts }) {
	const store = useStore();
	const { target } = parts.review;
	const link = target.pullRequest === null ? null : safeLink(target.pullRequest.url);
	return (
		<dl className="report-target" data-place="target">
			<div><dt>Branch</dt><dd className="report-mono">{target.branch}</dd></div>
			<div><dt>Commit</dt><dd className="report-mono" title={target.commit}>{target.commit.slice(0, 7)}</dd></div>
			<div><dt>Against</dt><dd className="report-mono">{target.base}</dd></div>
			<div><dt>Diff</dt><dd>{diffSize(target.diff)}</dd></div>
			{target.pullRequest !== null && (
				<div>
					<dt>Pull request</dt>
					<dd>
						{link === null ? `#${target.pullRequest.number}` : (
							<button type="button" className="report-inline-button" title={`Open ${link} in the browser`} onClick={() => void store.openLink(link)}>#{target.pullRequest.number}</button>
						)}
					</dd>
				</div>
			)}
			<div><dt>Reviewed by</dt><dd>{reviewersText(parts.review)}, run by {parts.review.ranBy}</dd></div>
		</dl>
	);
}

/** Whether the remote has every decision made here, when it was last fetched, and Fetch, with Push decisions when it has not. */
function SyncBar({ parts }: { parts: PanelParts }) {
	const store = useStore();
	const { tab, worktree, record } = parts;
	const [now, setNow] = useState(() => Date.now());
	// "fetched 2 min ago" stays true while the tab shows.
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);
	const look = syncLook(tab, now);
	const command = `Runs ${describeReviewCommand("sync", tab.path)}`;
	return (
		<div className={`report-sync ${look.state}`} role="status" data-place="sync">
			<span className="report-sync-dot" aria-hidden="true" />
			<span className="report-sync-text">{look.text}</span>
			{record.ref !== null && <span className="report-sync-ref report-mono">{record.ref}</span>}
			<span className="report-sync-actions">
				{look.push && <button type="button" className="button primary" disabled={tab.syncing} title={command} onClick={() => void store.syncReview(worktree.id)}>{look.state === "failed" ? "Retry" : "Push decisions"}</button>}
				<button type="button" className="button quiet" disabled={tab.syncing} title={command} onClick={() => void store.syncReview(worktree.id)}>Fetch</button>
			</span>
		</div>
	);
}

function Lead({ parts }: { parts: PanelParts }) {
	const { review, worktree, tab, record } = parts;
	const issue = worktree.issue?.kind === "linked" ? worktree.issue.key : null;
	return (
		<header className="report-lead">
			<div className="report-lead-text">
				<p className="report-heading" data-place="heading">
					{reviewHeading(issue)} · <RoundPicker parts={parts} />
				</p>
				<p className="report-verdict-text" data-place="verdict">{review.verdict.text}</p>
				<TargetDetails parts={parts} />
			</div>
			<VerdictBox parts={parts} />
			<SyncBar parts={parts} />
			{tab.round !== null && <p className="report-older" role="status" data-place="older">Round {tab.round.round} of {record.round}: older rounds are read-only. Decide on the latest round.</p>}
			{record.warnings.length > 0 && (
				<ul className="report-warnings" data-place="warnings" aria-label="Timber's notes">
					{record.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
				</ul>
			)}
		</header>
	);
}

/** How long a finding stays marked after a click on its deduction. */
const MARK_MS = 1500;

/** Scroll a finding of the panel `from` is in to the top, clear of the score bar (`scroll-padding-top`), with the keyboard on it, and mark it briefly. */
function showFinding(from: HTMLElement, slug: string): void {
	const card = from.closest(".report-tab")?.querySelector<HTMLElement>(`[data-finding="${CSS.escape(slug)}"]`);
	if (!card) return;
	card.scrollIntoView({ block: "start" });
	card.focus({ preventScroll: true });
	const mark = { outline: "2px solid var(--focus)", outlineOffset: "2px" };
	card.animate([mark, mark], MARK_MS);
}

/** Why the points were taken off: a link to the finding when it is for one, and marked when it is for none in a review that links the others. */
function DeductionReason({ deduction, linked }: { deduction: ReviewDeduction; linked: boolean }) {
	const { finding, reason } = deduction;
	if (finding !== null) return <button type="button" className="report-inline-button report-text" title="Show the finding" onClick={event => showFinding(event.currentTarget, finding)}>{reason}</button>;
	return <span className="report-text">{reason}{linked && <span className="report-no-points"> (not from a finding)</span>}</span>;
}

function ScoreDetails({ review, place }: { review: ReviewDocument; place: ReviewPlace }) {
	if (review.score === null || review.score.deductions.length === 0) return null;
	const linked = linksDeductions(review);
	return (
		<Fold place={place} name="score" summary="How the score was reached">
			<ul className="report-deductions">
				{review.score.deductions.map((deduction, index) => <li key={index} data-place={`deduction ${index}`}><span className="report-points">-{deduction.points}</span><DeductionReason deduction={deduction} linked={linked} /></li>)}
			</ul>
		</Fold>
	);
}

/** A section under the findings, with its count in the heading. */
function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
	const id = useId();
	if (count === 0) return null;
	return (
		<section className="report-section" aria-labelledby={id}>
			<h3 className="report-section-title" id={id} data-place={`section ${title}`}>{title} ({count})</h3>
			{children}
		</section>
	);
}

/** The round's pictures, read from the ref when the section shows open, never before. */
function Evidence({ parts }: { parts: PanelParts }) {
	const store = useStore();
	const { evidence } = parts.review;
	const [shots, setShots] = useState<Record<string, { url: string } | { message: string }>>({});
	const load = () => {
		for (const item of evidence) {
			if (shots[item.image]) continue;
			void store.readReviewShot(parts.worktree.id, item.image).then(answer => setShots(now => ({ ...now, [item.image]: answer.ok ? { url: answer.url } : { message: answer.message } })));
		}
	};
	if (evidence.length === 0) return null;
	return (
		<Fold place={parts.place} name="evidence" className="report-evidence" summary={`Evidence (${evidence.length})`} onOpen={load}>
			{evidence.map(item => {
				const shot = shots[item.image];
				return (
					<figure key={item.image} className="report-shot" data-place={`shot ${item.image}`}>
						{shot && "url" in shot ? <img src={shot.url} alt={item.caption} /> : <p className="report-byline">{shot ? shot.message : "Reading"}</p>}
						<figcaption className="report-text">{item.caption}</figcaption>
					</figure>
				);
			})}
		</Fold>
	);
}

function Verification({ review }: { review: ReviewDocument }) {
	return (
		<Section title="Verification" count={review.verification.length}>
			<div className="report-table-scroll">
				<table className="report-table">
					<thead><tr><th scope="col">Step</th><th scope="col">Command</th><th scope="col">Result</th><th scope="col" className="report-verify-state">State</th></tr></thead>
					<tbody>
						{review.verification.map((step, index) => (
							<tr key={index} data-place={`step ${index}`}>
								<td className="report-text"><div className="report-verify-step">{step.step}</div></td>
								<td className="report-mono report-text"><div className="report-verify-command">{step.command ?? ""}</div></td>
								<td className="report-text">{step.result}</td>
								<td className={`report-verify-state report-state state-${step.state}`}>{VERIFICATION_LABELS[step.state]}</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</Section>
	);
}

/** Questions, requirements, verification, evidence, follow-ups, and the checks dismissed. */
function BelowFindings({ parts }: { parts: PanelParts }) {
	const { review, context, place } = parts;
	return (
		<>
			<Section title="Open questions" count={review.questions.length}>
				{review.questions.map(question => <QuestionCard key={question.slug} context={context} question={question} />)}
			</Section>
			<Section title="Requirements" count={review.requirements.length}>
				<ul className="report-list">
					{review.requirements.map((requirement, index) => <li key={index} data-place={`requirement ${index}`}><span className={`report-state state-${requirement.state}`}>{REQUIREMENT_LABELS[requirement.state]}</span> <span className="report-text">{requirement.text}</span></li>)}
				</ul>
			</Section>
			<Verification review={review} />
			<Evidence key={`evidence ${place.round}`} parts={parts} />
			<Section title="Follow-ups" count={review.followUps.length}>
				<ul className="report-list">{review.followUps.map((followUp, index) => <li key={index} className="report-text" data-place={`follow-up ${index}`}>{followUp}</li>)}</ul>
			</Section>
			{review.dismissed.length > 0 && (
				<Fold key={`dismissed ${place.round}`} place={place} name="dismissed" summary={`Checked and dismissed (${review.dismissed.length})`}>
					<ul className="report-list">
						{review.dismissed.map((item, index) => <li key={index} data-place={`dismissed ${index}`}><span className="report-text">{item.check}</span>: <span className="report-text">{item.reason}</span></li>)}
					</ul>
				</Fold>
			)}
		</>
	);
}

/** How many findings the person decided to act on; Copy link, for a teammate; and Copy and Send to agent, which give the findings to the worktree's agent. */
function Footer({ parts }: { parts: PanelParts }) {
	const store = useStore();
	const { record, context, worktree } = parts;
	const latest = record.review;
	// Counted on the latest round whichever round shows, as the message is: decisions are only ever made on it.
	const count = latest === null ? 0 : findingsToAct(latest, context.mine, context.pending).length;
	const message = latest === null ? null : buildDecisionsMessage({ record, review: latest, mine: context.mine, others: context.others, pending: context.pending });
	return (
		<footer className="report-footer">
			<p className="report-footer-text">{actSummary(count, parts.loginKnown || Object.keys(context.pending).length > 0)}</p>
			<button type="button" className="button quiet" title="Copies a link to this round of the review, for a teammate to open with Open review link…" onClick={() => void store.copyReviewLink(worktree.id)}>{COPY_LINK_LABEL}</button>
			<button type="button" className="button quiet" title="Copies the findings to act on as one message" disabled={message === null} onClick={() => {
				if (message !== null) void store.copyDecisions(message);
			}}>
				Copy
			</button>
			<button type="button" className="button primary" disabled={message === null} onClick={() => store.openDialog({ kind: "send-decisions", worktree: worktree.id })}>Send to agent…</button>
		</footer>
	);
}

/** Where the person left off in the round shown: the latest, or an older one, also while it is read. */
const placeShown = (store: AppStore, worktreeId: string, tab: ReviewTab, latest: number | null): ReviewPlace =>
	store.reviewPlace(worktreeId, tab.branch, tab.round?.round ?? latest ?? 1);

/** The parts every piece of the tab reads, or null when there is no review to show. */
function panelParts(store: AppStore, state: AppState, repository: Repository, worktree: Worktree, verdict: RefObject<HTMLDivElement | null>): PanelParts | null {
	const tab = state.reviewTabs[worktree.id];
	const record = tab?.record;
	if (!tab || !record?.review) return null;
	const review = tab.round?.state === "read" ? tab.round.review : record.review;
	const login = record.me?.login ?? state.layout.reviewLogins[repository.path] ?? null;
	const { mine, others } = splitDecisions(record.decisions, login);
	const place = placeShown(store, worktree.id, tab, record.round);
	return {
		state, repository, worktree, tab, record, review, loginKnown: login !== null, place, verdict,
		context: { worktreeId: worktree.id, path: worktree.path, review, mine, others, pending: tab.pending, readOnly: tab.round !== null, place },
	};
}

/**
 * The Review tab (issue 662): a branch's review report from
 * `refs/timber/reviews/<branch>`, everyone's decisions on it, and the
 * person's own. Everything shown from the review is other people's text,
 * drawn as text only. Text sizes are in `em` from the tab's one root size,
 * which the Review text size setting scales (issue 663).
 */

/** The tab's root, its text drawn at the Review text size the person chose, at the place they left off (none without a review). `bar` lies over its top. */
function ReportTab({ place, bar, children }: { place: ReviewPlace | null; bar?: ReactNode; children: ReactNode }) {
	const size = useAppState().preferences.reviewTextSize;
	const panel = useRef<HTMLDivElement>(null);
	const body = useRef<HTMLDivElement>(null);
	useReviewPlace(panel, body, place);
	return (
		<div className="report-frame" style={{ "--review-text-size": String(size) } as CSSProperties}>
			{bar}
			<div ref={panel} className="report-tab"><div ref={body}>{children}</div></div>
		</div>
	);
}

/** No review to show: none on the ref, or why it cannot be read. */
function NoReview({ tab }: { tab: ReviewTab | undefined }) {
	const { title, text } = noReviewText(tab);
	return (
		<ReportTab place={null}>
			<div className="empty">
				<p className="empty-title">{title}</p>
				<p className="empty-text">{text}</p>
			</div>
		</ReportTab>
	);
}

/** An older round not read yet shows nothing of another round: its picker and why it is not there. */
function RoundNotRead({ parts, round }: { parts: PanelParts; round: Exclude<OlderRound, { state: "read" }> }) {
	const { worktree } = parts;
	return (
		<ReportTab place={parts.place}>
			<p className="report-heading">{reviewHeading(worktree.issue?.kind === "linked" ? worktree.issue.key : null)} · <RoundPicker parts={parts} /></p>
			{round.state === "reading"
				? <p className="report-byline" role="status">Reading round {round.round}</p>
				: <p className="report-problem" role="alert">{round.message}</p>}
		</ReportTab>
	);
}

export function ReviewPanel({ repository, worktree }: { repository: Repository; worktree: Worktree }) {
	const store = useStore();
	const state = useAppState();
	const verdict = useRef<HTMLDivElement>(null);
	const parts = panelParts(store, state, repository, worktree, verdict);
	if (parts === null) return <NoReview tab={state.reviewTabs[worktree.id]} />;
	const { review, tab: shown } = parts;
	if (shown.round !== null && shown.round.state !== "read") return <RoundNotRead parts={parts} round={shown.round} />;
	return (
		<ReportTab place={parts.place} bar={review.score !== null && <ScoreBar review={review} verdict={verdict} />}>
			<Lead parts={parts} />
			<ScoreDetails key={`score ${parts.place.round}`} review={review} place={parts.place} />
			<section className="report-section" aria-label="Findings">
				<h3 className="report-section-title" data-place="findings">Findings ({review.findings.length})</h3>
				{review.findings.map(finding => <FindingCard key={`${shown.round?.round ?? "latest"} ${finding.slug}`} context={parts.context} finding={finding} />)}
			</section>
			<BelowFindings key={shown.round?.round ?? "latest"} parts={parts} />
			<Footer parts={parts} />
		</ReportTab>
	);
}
