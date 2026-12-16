import { useId, useState } from "react";
import { type ReportDecision, type ReviewDocument, type ReviewFinding, type ReviewQuestion, type ReviewerDecisions, describeReviewCommand, ownEntry } from "../../shared/review-artifact";
import {
	SEVERITY_LABELS, findingByline, findingPlace, initials, myAnswer, myPick, pendingText, personName, pickChoices, pickLabel,
} from "../review-artifact-format";
import { useStore } from "../store/react";
import type { PendingDecision } from "../store/state";

/** What every card of one review shares. */
export interface CardContext {
	worktreeId: string;
	/** The worktree's path, as the commands shown name it. */
	path: string;
	review: ReviewDocument;
	mine: ReviewerDecisions | null;
	others: readonly ReviewerDecisions[];
	pending: Readonly<Record<string, PendingDecision>>;
	/** An older round: decisions show, and nothing can be decided. */
	readOnly: boolean;
}

/** The command a decision runs, as it is shown before it runs. */
const commandOf = (context: CardContext, decision: ReportDecision) => `Runs ${describeReviewCommand("decide", context.path, decision)}`;

/** Everyone else's picks on a finding, as initials chips, each with the note they wrote. */
function OthersPicks({ finding, others }: { finding: ReviewFinding; others: readonly ReviewerDecisions[] }) {
	const picked = others.filter(person => ownEntry(person.picks, finding.slug) !== undefined);
	if (picked.length === 0) return null;
	return (
		<ul className="report-chips" aria-label="Everyone else's decisions">
			{picked.map(person => {
				const pick = pickLabel(finding, ownEntry(person.picks, finding.slug)!);
				const note = ownEntry(person.notes, finding.slug) ?? null;
				return (
					<li key={person.login} className="report-chip-entry">
						<span className="report-chip" title={`${personName(person)}: ${pick}`}>
							<span className="report-initials" aria-hidden="true">{initials(person)}</span>
							<span className="visually-hidden">{personName(person)}: </span>
							{pick}
						</span>
						{note !== null && <span className="report-chip-note">{note}</span>}
					</li>
				);
			})}
		</ul>
	);
}

/** What a decision waiting for Timber, or one it did not save, says, with Retry for the latter. */
function PendingLine({ context, slug }: { context: CardContext; slug: string }) {
	const store = useStore();
	const pending = ownEntry(context.pending, slug);
	if (!pending) return null;
	return (
		<p className={`report-pending ${pending.state}`} role={pending.state === "failed" ? "alert" : "status"}>
			{pendingText(pending)}
			{pending.state === "failed" && (
				<button type="button" className="report-inline-button" title={commandOf(context, pending.decision)} onClick={() => store.retryReviewDecision(context.worktreeId, slug)}>Retry</button>
			)}
		</p>
	);
}

/** The note for Other, and for a finding with no fix to take: what to do instead, saved with Save. */
function OtherNote({ context, finding, note, onHint }: { context: CardContext; finding: ReviewFinding; note: string | null; onHint: (text: string | null) => void }) {
	const store = useStore();
	const id = useId();
	const [text, setText] = useState(note ?? "");
	const [problem, setProblem] = useState<string | null>(null);
	const decision: ReportDecision = { kind: "finding", slug: finding.slug, pick: "other", note: text };
	const save = () => setProblem(store.decideReview(context.worktreeId, decision));
	return (
		<div className="report-note-field">
			<label htmlFor={id} className="report-field-label">{finding.fix === null ? "What to do" : "What to do instead"}</label>
			<textarea id={id} className="field report-textarea" rows={2} value={text} onChange={event => setText(event.target.value)} />
			<div className="report-note-actions">
				<button type="button" className="button quiet" disabled={text.trim() === "" || text.trim() === (note ?? "").trim()} title={commandOf(context, decision)}
					onFocus={() => onHint(commandOf(context, decision))} onBlur={() => onHint(null)} onMouseEnter={() => onHint(commandOf(context, decision))} onMouseLeave={() => onHint(null)} onClick={save}>
					Save
				</button>
				{problem !== null && <span className="report-problem" role="alert">{problem}</span>}
			</div>
		</div>
	);
}

/**
 * The person's own decision on a finding: Fix, Leave, each alternative, and
 * Other with a note, as one group of choices. Picking one records it at
 * once, except Other, which waits for its note. Each choice shows the
 * command it runs, in its tooltip and under the row while it has the
 * pointer or the keyboard.
 */
function DecisionRow({ context, finding }: { context: CardContext; finding: ReviewFinding }) {
	const store = useStore();
	const name = useId();
	const saved = myPick(finding.slug, context.mine, context.pending);
	// Other was picked here and its note is being written; nothing is recorded until Save.
	const [writing, setWriting] = useState(false);
	const [hint, setHint] = useState<string | null>(null);
	const checked = writing ? "other" : saved.pick;
	// A finding with no fix to take always offers the field for what to do.
	const noteShown = writing || saved.pick === "other" || finding.fix === null;
	const choose = (pick: string) => {
		setWriting(pick === "other");
		if (pick !== "other" && pick !== saved.pick) store.decideReview(context.worktreeId, { kind: "finding", slug: finding.slug, pick, note: null });
	};
	return (
		<div className="report-decision">
			<div className="report-choices" role="radiogroup" aria-label={`Your decision on ${finding.label}`}>
				<span className="report-field-label" aria-hidden="true">Decision</span>
				{pickChoices(finding).map(choice => {
					const decision: ReportDecision = { kind: "finding", slug: finding.slug, pick: choice.pick, note: null };
					const command = choice.pick === "other" ? "Write what to do, then Save." : commandOf(context, decision);
					return (
						<label key={choice.pick} className={checked === choice.pick ? "report-choice chosen" : "report-choice"} title={command}
							onMouseEnter={() => setHint(command)} onMouseLeave={() => setHint(null)}>
							<input type="radio" name={name} value={choice.pick} checked={checked === choice.pick}
								onChange={() => choose(choice.pick)} onFocus={() => setHint(command)} onBlur={() => setHint(null)} />
							{choice.label}
						</label>
					);
				})}
			</div>
			{noteShown && <OtherNote key={saved.note ?? ""} context={context} finding={finding} note={saved.pick === "other" ? saved.note : null} onHint={setHint} />}
			<p className="report-command" aria-live="polite" title={hint ?? undefined}>{hint ?? ""}</p>
			<PendingLine context={context} slug={finding.slug} />
		</div>
	);
}

/** On an older round: the person's own pick, as text. */
function ReadOnlyPick({ context, finding }: { context: CardContext; finding: ReviewFinding }) {
	const { pick, note } = myPick(finding.slug, context.mine, context.pending);
	return <p className="report-read-only">Your decision: {pick === null ? "none" : pickLabel(finding, pick)}{note ? ` (${note})` : ""}</p>;
}

/** One finding as a raised card, with a stripe colored by severity: where it is, the problem, the fix, the person's decision, and everyone else's. */
export function FindingCard({ context, finding }: { context: CardContext; finding: ReviewFinding }) {
	const store = useStore();
	const [problem, setProblem] = useState<string | null>(null);
	const place = findingPlace(finding);
	const open = async () => setProblem(await store.openReviewLine(context.worktreeId, finding.path, finding.line, finding.endLine));
	return (
		<article className={`report-finding severity-${finding.severity}`} aria-label={`${SEVERITY_LABELS[finding.severity]}: ${finding.label}`}>
			<header className="report-finding-head">
				<span className={`report-pill severity-${finding.severity}`}>{SEVERITY_LABELS[finding.severity]}</span>
				<button type="button" className="report-place" title={`Open ${place} in the diff against the base`} onClick={() => void open()}>{place}</button>
				<span className="report-byline">{findingByline(finding, context.review)}</span>
			</header>
			{problem !== null && <p className="report-problem" role="alert">{problem}</p>}
			<h4 className="report-finding-title">{finding.label}</h4>
			<p className="report-text">{finding.problem}</p>
			{finding.fix !== null && <p className="report-text report-fix"><span className="report-fix-label">Fix: </span>{finding.fix}</p>}
			{context.readOnly ? <ReadOnlyPick context={context} finding={finding} /> : <DecisionRow context={context} finding={finding} />}
			<OthersPicks finding={finding} others={context.others} />
		</article>
	);
}

/** One open question: where it is, the text, everyone else's answers, and the person's own, saved with Save. */
export function QuestionCard({ context, question }: { context: CardContext; question: ReviewQuestion }) {
	const store = useStore();
	const id = useId();
	const answer = myAnswer(question.slug, context.mine, context.pending);
	const [text, setText] = useState(answer ?? "");
	const [problem, setProblem] = useState<string | null>(null);
	const decision: ReportDecision = { kind: "question", slug: question.slug, answer: text };
	const answered = context.others.filter(person => ownEntry(person.answers, question.slug) !== undefined);
	return (
		<article className="report-question">
			{question.path !== null && <p className="report-byline">{findingPlace({ path: question.path, line: question.line, endLine: null })}</p>}
			<p className="report-text">{question.text}</p>
			{answered.length > 0 && (
				<ul className="report-answers" aria-label="Everyone else's answers">
					{answered.map(person => (
						<li key={person.login}>
							<span className="report-initials" title={personName(person)} aria-hidden="true">{initials(person)}</span>
							<span className="visually-hidden">{personName(person)}: </span>
							<span className="report-text">{ownEntry(person.answers, question.slug)}</span>
						</li>
					))}
				</ul>
			)}
			{context.readOnly ? (
				<p className="report-read-only">Your answer: {answer ?? "none"}</p>
			) : (
				<div className="report-note-field">
					<label htmlFor={id} className="report-field-label">Your answer</label>
					<textarea id={id} className="field report-textarea" rows={2} value={text} onChange={event => setText(event.target.value)} />
					<div className="report-note-actions">
						<button type="button" className="button quiet" disabled={text.trim() === "" || text.trim() === (answer ?? "").trim()} title={commandOf(context, decision)}
							onClick={() => setProblem(store.decideReview(context.worktreeId, decision))}>
							Save
						</button>
						{problem !== null && <span className="report-problem" role="alert">{problem}</span>}
					</div>
					<PendingLine context={context} slug={question.slug} />
				</div>
			)}
		</article>
	);
}
