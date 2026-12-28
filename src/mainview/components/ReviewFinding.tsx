import { type KeyboardEvent, type Ref, useId, useLayoutEffect, useReducer, useRef, useState } from "react";
import { type ReportDecision, type ReviewDocument, type ReviewFinding, type ReviewQuestion, type ReviewerDecisions, describeReviewCommand, ownEntry } from "../../shared/review-artifact";
import {
	type FindingPoints, SEVERITY_LABELS, decisionOnLeave, findingByline, findingPlace, findingPoints, initials, myAnswer, myPick, pendingText, personName, pickChoices, pickLabel, pointsLabel, savedPick,
} from "../review-artifact-format";
import type { ReviewPlace } from "../review-place";
import { useStore } from "../store/react";
import type { PendingDecision } from "../store/state";
import { type TypedText, useTypedText } from "./review-typed-text";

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
	/** Where the person left off in this round, with the findings whose points they had open. */
	place: ReviewPlace;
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
					<li key={person.login} className="report-chip-entry" data-place={`${finding.slug} pick ${person.login}`}>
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

/** The note for Other, and for a finding with no fix to take: what to do instead, saved on leaving it or with Save. */
function OtherNote({ finding, field, note, unsaved, command, problem, onHint }: {
	finding: ReviewFinding;
	field: Ref<HTMLTextAreaElement>;
	note: TypedText;
	/** Whether the note typed is not what is saved, so Save has something to do. */
	unsaved: boolean;
	command: string;
	problem: string | null;
	onHint: (text: string | null) => void;
}) {
	const id = useId();
	return (
		<div className="report-note-field">
			<label htmlFor={id} className="report-field-label">{finding.fix === null ? "What to do" : "What to do instead"}</label>
			<textarea ref={field} id={id} className="field report-textarea" rows={2} value={note.text} onChange={event => note.edit(event.target.value)} />
			<div className="report-note-actions">
				<button type="button" className="button quiet" disabled={!unsaved} title={command}
					onFocus={() => onHint(command)} onBlur={() => onHint(null)} onMouseEnter={() => onHint(command)} onMouseLeave={() => onHint(null)} onClick={note.leave}>
					Save
				</button>
				{problem !== null && <span className="report-problem" role="alert">{problem}</span>}
			</div>
		</div>
	);
}

/**
 * Puts the cursor at the end of Other's note when Other is clicked, or Space
 * pressed on it (issue 1471). A render never moves it: a sync, another round,
 * or the tab opening. `field` goes on the note, `choices` on the group of
 * radios, and `other` on Other's radio.
 */
function useNoteCursor() {
	const field = useRef<HTMLTextAreaElement>(null);
	// A browser clicks a radio that an arrow key selects, as it does for Space and the pointer: this tells them apart.
	const arrowing = useRef(false);
	const [asked, ask] = useReducer((times: number) => times + 1, 0);
	// After the render, which the same click may need to show the note. At once, as a click that focused no radio
	// (WebKit on macOS) would else read as leaving the row, and again a task later: WebKitGTK focuses the radio last.
	useLayoutEffect(() => {
		if (asked === 0) return;
		const toEnd = () => {
			const note = field.current;
			note?.focus();
			note?.setSelectionRange(note.value.length, note.value.length);
		};
		toEnd();
		const timer = setTimeout(toEnd, 0);
		return () => clearTimeout(timer);
	}, [asked]);
	return {
		field,
		choices: {
			onKeyDown: (event: KeyboardEvent) => { arrowing.current = event.key.startsWith("Arrow"); },
			onKeyUp: () => { arrowing.current = false; },
			onPointerDown: () => { arrowing.current = false; },
		},
		other: {
			onClick: () => { if (!arrowing.current) ask(); },
			// Chrome clicks no radio for Space on the one already checked.
			onKeyUp: (event: KeyboardEvent<HTMLInputElement>) => { if (event.key === " " && event.currentTarget.checked) ask(); },
		},
	};
}

/**
 * The person's own decision on a finding: Fix, Leave, each alternative, and
 * Other with a note, as one group of choices. Picking one records it at
 * once, except Other, which waits for its note: the note is saved when the
 * person leaves the row, with Save, or when the row goes away (issue 951).
 * Picking another choice drops a note not saved, and leaving Other with no
 * note shows the saved choice again. Each choice shows the command it runs,
 * in its tooltip and under the row while it has the pointer or the keyboard.
 *
 * Clicking Other, or Space on it, puts the cursor in its note. Arrowing onto
 * it does not, so the arrows keep moving through the choices.
 */
function DecisionRow({ context, finding }: { context: CardContext; finding: ReviewFinding }) {
	const store = useStore();
	const name = useId();
	const saved = myPick(finding.slug, context.mine, context.pending);
	const savedDecision = savedPick(finding.slug, saved);
	// Other was picked here and has no note saved yet.
	const [writing, setWriting] = useState(false);
	const [hint, setHint] = useState<string | null>(null);
	const [problem, setProblem] = useState<string | null>(null);
	const toNote = useNoteCursor();
	const typedDecision = (text: string): ReportDecision => ({ kind: "finding", slug: finding.slug, pick: "other", note: text });
	const note = useTypedText(context.worktreeId, saved.pick === "other" ? saved.note ?? "" : "", text => {
		const run = decisionOnLeave(typedDecision(text), savedDecision);
		const refused = run === null ? null : store.decideReview(context.worktreeId, run);
		setProblem(refused);
		if (refused === null) setWriting(false);
		return refused === null;
	// Other left with no note: nothing was saved, so the saved choice shows again.
	}, () => setWriting(false));
	const checked = writing || note.typed ? "other" : saved.pick;
	// A finding with no fix to take always offers the field for what to do.
	const noteShown = checked === "other" || finding.fix === null;
	const choose = (pick: string) => {
		if (pick === "other") return setWriting(true);
		note.drop();
		setWriting(false);
		setProblem(null);
		if (pick !== saved.pick) store.decideReview(context.worktreeId, { kind: "finding", slug: finding.slug, pick, note: null });
	};
	return (
		<div className="report-decision" data-place={`${finding.slug} decision`} {...note.group}>
			<div className="report-choices" role="radiogroup" aria-label={`Your decision on ${finding.label}`} {...toNote.choices}>
				<span className="report-field-label" aria-hidden="true">Decision</span>
				{pickChoices(finding).map(choice => {
					const decision: ReportDecision = { kind: "finding", slug: finding.slug, pick: choice.pick, note: null };
					const command = choice.pick === "other" ? "Write what to do. It is saved when you leave the note, or with Save." : commandOf(context, decision);
					return (
						<label key={choice.pick} className={checked === choice.pick ? "report-choice chosen" : "report-choice"} title={command}
							onMouseEnter={() => setHint(command)} onMouseLeave={() => setHint(null)}>
							<input type="radio" name={name} value={choice.pick} checked={checked === choice.pick}
								onChange={() => choose(choice.pick)} {...(choice.pick === "other" ? toNote.other : null)}
								// The pointer may still be on the choice when the cursor moves to the note: its hint stays then.
								onFocus={() => setHint(command)} onBlur={event => { if (!event.currentTarget.parentElement?.matches(":hover")) setHint(null); }} />
							{choice.label}
						</label>
					);
				})}
			</div>
			{noteShown && (
				<OtherNote finding={finding} field={toNote.field} note={note} unsaved={decisionOnLeave(typedDecision(note.text), savedDecision) !== null}
					command={commandOf(context, typedDecision(note.text))} problem={problem} onHint={setHint} />
			)}
			<p className="report-command" aria-live="polite" title={hint ?? undefined}>{hint ?? ""}</p>
			<PendingLine context={context} slug={finding.slug} />
		</div>
	);
}

/** On an older round: the person's own pick, as text. */
function ReadOnlyPick({ context, finding }: { context: CardContext; finding: ReviewFinding }) {
	const { pick, note } = myPick(finding.slug, context.mine, context.pending);
	return <p className="report-read-only" data-place={`${finding.slug} decision`}>Your decision: {pick === null ? "none" : pickLabel(finding, pick)}{note ? ` (${note})` : ""}</p>;
}

/** What the finding took off the score, next to its severity: a button that shows why, or that it took none. */
function PointsButton({ points, open, reasons, onToggle }: { points: FindingPoints; open: boolean; reasons: string; onToggle: () => void }) {
	if (points.total === 0) return <span className="report-no-points">no points off</span>;
	return (
		<button type="button" className="report-points-button" aria-expanded={open} aria-controls={open ? reasons : undefined} aria-label={pointsLabel(points.total)}
			title={points.deductions.map(deduction => `-${deduction.points} ${deduction.reason}`).join("\n")} onClick={onToggle}>
			-{points.total}
		</button>
	);
}

/** One finding as a raised card, with a stripe colored by severity: where it is, the problem, the fix, the person's decision, and everyone else's. */
export function FindingCard({ context, finding }: { context: CardContext; finding: ReviewFinding }) {
	const store = useStore();
	const [problem, setProblem] = useState<string | null>(null);
	const place = findingPlace(finding);
	const points = findingPoints(context.review, finding.slug);
	const reasons = useId();
	const fold = `points ${finding.slug}` as const;
	// Read from the place each time, as the card outlives its round when the next one still has the finding.
	const explained = context.place.open.has(fold);
	const [, redraw] = useReducer((times: number) => times + 1, 0);
	const explain = () => {
		if (explained) context.place.open.delete(fold);
		else context.place.open.add(fold);
		redraw();
	};
	const open = async () => setProblem(await store.openReviewLine(context.worktreeId, finding.path, finding.line, finding.endLine));
	return (
		<article className={`report-finding severity-${finding.severity}`} aria-label={`${SEVERITY_LABELS[finding.severity]}: ${finding.label}`} data-finding={finding.slug} tabIndex={-1}>
			<header className="report-finding-head" data-place={`${finding.slug} head`}>
				<span className={`report-pill severity-${finding.severity}`}>{SEVERITY_LABELS[finding.severity]}</span>
				{points !== null && <PointsButton points={points} open={explained} reasons={reasons} onToggle={explain} />}
				<button type="button" className="report-place" title={`Open ${place} in the diff against the base`} onClick={() => void open()}>{place}</button>
				<span className="report-byline">{findingByline(finding, context.review)}</span>
			</header>
			{explained && points !== null && points.total > 0 && (
				<ul id={reasons} className="report-deductions report-why" aria-label="Points off the score" data-place={`${finding.slug} points`}>
					{points.deductions.map((deduction, index) => <li key={index}><span className="report-points">-{deduction.points}</span><span className="report-text">{deduction.reason}</span></li>)}
				</ul>
			)}
			{problem !== null && <p className="report-problem" role="alert">{problem}</p>}
			<h4 className="report-finding-title" data-place={`${finding.slug} title`}>{finding.label}</h4>
			<p className="report-text" data-place={`${finding.slug} problem`}>{finding.problem}</p>
			{finding.fix !== null && <p className="report-text report-fix" data-place={`${finding.slug} fix`}><span className="report-fix-label">Fix: </span>{finding.fix}</p>}
			{context.readOnly ? <ReadOnlyPick context={context} finding={finding} /> : <DecisionRow context={context} finding={finding} />}
			<OthersPicks finding={finding} others={context.others} />
		</article>
	);
}

/** One open question: where it is, the text, everyone else's answers, and the person's own, saved on leaving it or with Save (issue 951). */
export function QuestionCard({ context, question }: { context: CardContext; question: ReviewQuestion }) {
	const store = useStore();
	const id = useId();
	const answer = myAnswer(question.slug, context.mine, context.pending);
	const [problem, setProblem] = useState<string | null>(null);
	const typedDecision = (text: string): ReportDecision => ({ kind: "question", slug: question.slug, answer: text });
	const savedDecision = answer === null ? null : typedDecision(answer);
	const typed = useTypedText(context.worktreeId, answer ?? "", text => {
		const run = decisionOnLeave(typedDecision(text), savedDecision);
		const refused = run === null ? null : store.decideReview(context.worktreeId, run);
		setProblem(refused);
		return refused === null;
	});
	const decision = typedDecision(typed.text);
	const answered = context.others.filter(person => ownEntry(person.answers, question.slug) !== undefined);
	return (
		<article className="report-question">
			{question.path !== null && <p className="report-byline" data-place={`${question.slug} place`}>{findingPlace({ path: question.path, line: question.line, endLine: null })}</p>}
			<p className="report-text" data-place={`${question.slug} text`}>{question.text}</p>
			{answered.length > 0 && (
				<ul className="report-answers" aria-label="Everyone else's answers">
					{answered.map(person => (
						<li key={person.login} data-place={`${question.slug} answer ${person.login}`}>
							<span className="report-initials" title={personName(person)} aria-hidden="true">{initials(person)}</span>
							<span className="visually-hidden">{personName(person)}: </span>
							<span className="report-text">{ownEntry(person.answers, question.slug)}</span>
						</li>
					))}
				</ul>
			)}
			{context.readOnly ? (
				<p className="report-read-only" data-place={`${question.slug} own`}>Your answer: {answer ?? "none"}</p>
			) : (
				<div className="report-note-field" data-place={`${question.slug} own`} {...typed.group}>
					<label htmlFor={id} className="report-field-label">Your answer</label>
					<textarea id={id} className="field report-textarea" rows={2} value={typed.text} onChange={event => typed.edit(event.target.value)} />
					<div className="report-note-actions">
						<button type="button" className="button quiet" disabled={decisionOnLeave(decision, savedDecision) === null} title={commandOf(context, decision)} onClick={typed.leave}>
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
