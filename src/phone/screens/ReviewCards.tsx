import { type ReactNode, useEffect, useId, useState, useRef } from "react";
import { type ReportDecision, type ReviewDocument, type ReviewFinding, type ReviewQuestion, type ReviewerDecisions, describeReviewCommand, ownEntry } from "../../shared/review-artifact";
import { OthersAnswers, OthersPicks } from "../../mainview/components/ReviewLists";
import {
	ANSWER_LABEL, NO_POINTS, SEVERITY_LABELS, decisionOnLeave, findingByline, findingPlace, findingPoints, myAnswer, myPick, noteLabel, ownAnswerText, ownPickText, pendingText,
	pickChoices, pointsOffText, savedPick,
} from "../../mainview/review-artifact-format";
import type { PendingDecision } from "../../mainview/store/state";
import type { DraftPlace, PhoneReview } from "../review-state";
import { Chevron } from "./parts";

/**
 * The phone's finding and question cards (issue 1520). They say what the
 * window's cards say (src/mainview/components/ReviewFinding.tsx) and are
 * their own because a phone has no hover, so each command is always on
 * screen, and no saving on leaving a field, so what is typed is kept as a
 * draft until Save.
 */

/** What every card of one review shares. */
export interface CardContext {
	review: PhoneReview;
	worktreeId: string;
	/** The draft's name but its slug. */
	place: Omit<DraftPlace, "slug">;
	/** The worktree's path, as the commands shown name it. */
	path: string;
	document: ReviewDocument;
	mine: ReviewerDecisions | null;
	others: readonly ReviewerDecisions[];
	pending: Readonly<Record<string, PendingDecision>>;
	/** An older round: decisions show, and nothing can be decided. */
	readOnly: boolean;
	connected: boolean;
}

/** Stands in a command for what is not chosen or typed yet. */
const UNKNOWN = "TIMBER_UNKNOWN";

/** The command a decision runs, as it is shown before it runs. */
function CommandLine({ path, decision }: { path: string; decision: ReportDecision }) {
	return <p className="report-command">Runs {describeReviewCommand("decide", path, decision, true).replace(UNKNOWN, "…")}</p>;
}

function PendingLine({ context, slug }: { context: CardContext; slug: string }) {
	const pending = ownEntry(context.pending, slug);
	if (!pending) return null;
	return (
		<p className={`report-pending ${pending.state}`} role={pending.state === "failed" ? "alert" : "status"}>
			<span>{pendingText(pending)}</span>
			{pending.state === "failed" && <button type="button" className="button-second" disabled={!context.connected} onClick={() => context.review.tabs.retry(context.worktreeId, slug)}>Retry</button>}
		</p>
	);
}

/**
 * The text of a note or an answer field: the draft kept on this phone, else
 * what is saved or being saved. A draft Timber has saved is dropped.
 */
function useDraft(context: CardContext, slug: string, shown: string, saved: string) {
	const place = { ...context.place, slug };
	const [draft, setDraft] = useState(() => context.review.drafts.read(place));
	const [kept, setKept] = useState(true);
	const keep = (text: string) => setKept(context.review.drafts.keep(place, text));
	/** Timber keeps a text trimmed, so spaces around it are no change. */
	const unchanged = draft !== null && draft.trim() === saved.trim();
	// Once what is saved changes, not while typing: a space typed after a saved word stays.
	// A field left at what was saved before takes the newer text too.
	const before = useRef(saved);
	useEffect(() => {
		if (unchanged || draft === before.current) {
			keep("");
			setDraft(null);
		}
		before.current = saved;
	}, [saved]);
	return {
		text: draft ?? shown,
		/** Typed and not saved yet. */
		typed: draft !== null && draft.trim() !== "" && !unchanged,
		kept,
		edit(text: string) {
			setDraft(text);
			keep(text);
		},
		drop() {
			setDraft(null);
			keep("");
		},
	};
}

/** A note or an answer with Save. The field is never cut: what does not fit one message is refused when saved. */
function TextField({ context, label, draft, decision, saved, problem, onSave }: {
	context: CardContext;
	label: string;
	draft: ReturnType<typeof useDraft>;
	decision: ReportDecision;
	saved: ReportDecision | null;
	problem: string | null;
	onSave: (decision: ReportDecision) => void;
}) {
	const id = useId();
	const run = decisionOnLeave(decision, saved);
	return (
		<div className="report-note-field">
			<label htmlFor={id} className="report-field-label">{label}</label>
			<textarea id={id} name="review-text" className="report-textarea" rows={3} value={draft.text} onChange={event => draft.edit(event.target.value)} />
			{!context.connected && draft.typed && draft.kept && <p className="report-byline" role="status">Kept on this phone. Save it once Timber is connected.</p>}
			<div className="report-note-actions">
				{problem !== null && <span className="report-problem" role="alert">{problem}</span>}
				<button type="button" className="button-second" data-action="save-text" disabled={!context.connected || run === null} onClick={() => {
					if (run !== null) onSave(run);
				}}>
					Save
				</button>
			</div>
		</div>
	);
}

/**
 * Fix, Leave, each alternative, and Other: a tap records it at once, except
 * Other, which waits for its note and Save.
 */
function DecisionRow({ context, finding }: { context: CardContext; finding: ReviewFinding }) {
	const shown = myPick(finding.slug, context.mine, context.pending);
	const stored = myPick(finding.slug, context.mine, {});
	const savedNote = stored.pick === "other" ? stored.note ?? "" : "";
	const draft = useDraft(context, finding.slug, shown.pick === "other" ? shown.note ?? "" : "", savedNote);
	const [writing, setWriting] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const checked = writing || draft.typed ? "other" : shown.pick;
	const decide = (decision: ReportDecision) => setProblem(context.review.decide(context.worktreeId, decision));
	const choose = (pick: string) => {
		setProblem(null);
		if (pick === "other") return setWriting(true);
		draft.drop();
		setWriting(false);
		if (pick !== shown.pick) decide({ kind: "finding", slug: finding.slug, pick, note: null });
	};
	const noted: ReportDecision = { kind: "finding", slug: finding.slug, pick: "other", note: draft.text };
	return (
		<div className="report-decision" data-place={`${finding.slug} decision`}>
			<div className="report-choices" role="group" aria-label={`Your decision on ${finding.label}`}>
				{pickChoices(finding).map(choice => (
					<button key={choice.pick} type="button" className={choice.pick === "fix" || choice.pick === "leave" || choice.pick === "other" ? "report-choice" : "report-choice alternative"}
						data-pick={choice.pick} aria-pressed={checked === choice.pick} disabled={!context.connected} onClick={() => choose(choice.pick)}>
						{choice.label}
					</button>
				))}
			</div>
			{(checked === "other" || finding.fix === null) && (
				<TextField context={context} label={noteLabel(finding)} draft={draft} decision={noted} saved={savedPick(finding.slug, shown)} problem={null} onSave={decide} />
			)}
			{problem !== null && <p className="report-problem" role="alert">{problem}</p>}
			<CommandLine path={context.path} decision={{ kind: "finding", slug: finding.slug, pick: checked ?? UNKNOWN, note: checked === "other" ? UNKNOWN : null }} />
			<PendingLine context={context} slug={finding.slug} />
		</div>
	);
}

/** One finding: its severity and points, what it is, where it is, the fix, the person's decision, and everyone else's. */
export function FindingCard({ context, finding, onOpenLine }: { context: CardContext; finding: ReviewFinding; onOpenLine: (path: string, line: number | null) => Promise<string | null> }) {
	const [problem, setProblem] = useState<string | null>(null);
	const [opening, setOpening] = useState(false);
	const points = findingPoints(context.document, finding.slug);
	const place = findingPlace(finding);
	const open = async () => {
		setOpening(true);
		setProblem(await onOpenLine(finding.path, finding.line));
		setOpening(false);
	};
	const own = myPick(finding.slug, context.mine, context.pending);
	let decision: ReactNode = <DecisionRow context={context} finding={finding} />;
	if (context.readOnly) decision = <p className="report-read-only" data-place={`${finding.slug} decision`}>{ownPickText(finding, own.pick, own.note)}</p>;
	return (
		<article className={`report-finding severity-${finding.severity}`} aria-label={`${SEVERITY_LABELS[finding.severity]}: ${finding.label}`} data-finding={finding.slug}>
			<header className="report-finding-head">
				<span className={`report-pill severity-${finding.severity}`}>{SEVERITY_LABELS[finding.severity]}</span>
				{points !== null && <span className="report-no-points">{points.total === 0 ? NO_POINTS : <span className="report-points">{pointsOffText(points.total)}</span>}</span>}
				<span className="report-byline">{findingByline(finding, context.document)}</span>
			</header>
			<h4 className="report-finding-title">{finding.label}</h4>
			<button type="button" className="report-place" data-action="open-line" disabled={opening} onClick={() => void open()}><span>{place}</span><Chevron size={12} /></button>
			{problem !== null && <p className="report-problem" role="alert">{problem}</p>}
			<p className="report-text">{finding.problem}</p>
			{finding.fix !== null && <p className="report-text report-fix"><span className="report-fix-label">Fix: </span>{finding.fix}</p>}
			{decision}
			<OthersPicks finding={finding} others={context.others} named />
		</article>
	);
}

/** The person's own answer to an open question, with Save. */
function AnswerField({ context, question }: { context: CardContext; question: ReviewQuestion }) {
	const answer = myAnswer(question.slug, context.mine, context.pending);
	const draft = useDraft(context, question.slug, answer ?? "", myAnswer(question.slug, context.mine, {}) ?? "");
	const [problem, setProblem] = useState<string | null>(null);
	const typed: ReportDecision = { kind: "question", slug: question.slug, answer: draft.text };
	return (
		<div className="report-decision" data-place={`${question.slug} own`}>
			<TextField context={context} label={ANSWER_LABEL} draft={draft} decision={typed} saved={answer === null ? null : { kind: "question", slug: question.slug, answer }}
				problem={problem} onSave={decision => setProblem(context.review.decide(context.worktreeId, decision))} />
			<CommandLine path={context.path} decision={{ kind: "question", slug: question.slug, answer: UNKNOWN }} />
			<PendingLine context={context} slug={question.slug} />
		</div>
	);
}

export function QuestionCard({ context, question }: { context: CardContext; question: ReviewQuestion }) {
	return (
		<article className="report-question">
			{question.path !== null && <p className="report-byline">{findingPlace({ path: question.path, line: question.line, endLine: null })}</p>}
			<p className="report-text">{question.text}</p>
			<OthersAnswers slug={question.slug} others={context.others} named />
			{context.readOnly
				? <p className="report-read-only" data-place={`${question.slug} own`}>{ownAnswerText(myAnswer(question.slug, context.mine, context.pending))}</p>
				: <AnswerField context={context} question={question} />}
		</article>
	);
}
