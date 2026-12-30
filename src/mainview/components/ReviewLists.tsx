import { useEffect, useState } from "react";
import { type ReviewDocument, type ReviewFinding, type ReviewerDecisions, ownEntry } from "../../shared/review-artifact";
import { REQUIREMENT_LABELS, diffSize, initials, personName, pickLabel, reviewersText } from "../review-artifact-format";

/**
 * The parts of a review report that only show it, drawn by the window's
 * Review tab (./ReviewPanel.tsx) and the phone's (src/phone/screens,
 * issue 1520). Nothing here reads a store. Every piece of review text is
 * someone else's, drawn as text only.
 */

/** Branch, commit, base, diff size, pull request, and who reviewed. `pullRequest` is its number, as each surface opens a link; `refName` shows the review's ref where nothing else does. */
export function ReviewTarget({ review, pullRequest, refName = null }: { review: ReviewDocument; pullRequest: React.ReactNode; refName?: string | null }) {
	const { target } = review;
	return (
		<dl className="report-target" data-place="target">
			<div><dt>Branch</dt><dd className="report-mono">{target.branch}</dd></div>
			<div><dt>Commit</dt><dd className="report-mono" title={target.commit}>{target.commit.slice(0, 7)}</dd></div>
			<div><dt>Against</dt><dd className="report-mono">{target.base}</dd></div>
			<div><dt>Diff</dt><dd>{diffSize(target.diff)}</dd></div>
			{target.pullRequest !== null && <div><dt>Pull request</dt><dd>{pullRequest}</dd></div>}
			<div><dt>Reviewed by</dt><dd>{reviewersText(review)}, run by {review.ranBy}</dd></div>
			{refName !== null && <div><dt>Ref</dt><dd className="report-mono">{refName}</dd></div>}
		</dl>
	);
}

export function RequirementList({ requirements }: { requirements: ReviewDocument["requirements"] }) {
	return (
		<ul className="report-list">
			{requirements.map((requirement, index) => <li key={index} data-place={`requirement ${index}`}><span className={`report-state state-${requirement.state}`}>{REQUIREMENT_LABELS[requirement.state]}</span> <span className="report-text">{requirement.text}</span></li>)}
		</ul>
	);
}

export function FollowUpList({ followUps }: { followUps: ReviewDocument["followUps"] }) {
	return <ul className="report-list">{followUps.map((followUp, index) => <li key={index} className="report-text" data-place={`follow-up ${index}`}>{followUp}</li>)}</ul>;
}

export function DismissedList({ dismissed }: { dismissed: ReviewDocument["dismissed"] }) {
	return (
		<ul className="report-list">
			{dismissed.map((item, index) => <li key={index} data-place={`dismissed ${index}`}><span className="report-text">{item.check}</span>: <span className="report-text">{item.reason}</span></li>)}
		</ul>
	);
}

/** Everyone else's picks on a finding, each with the note they wrote. `named` shows who as text, where no pointer can rest on the initials. */
export function OthersPicks({ finding, others, named = false }: { finding: ReviewFinding; others: readonly ReviewerDecisions[]; named?: boolean }) {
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
							<span className={named ? "report-chip-name" : "visually-hidden"}>{personName(person)}: </span>
							{pick}
						</span>
						{note !== null && <span className="report-chip-note">{note}</span>}
					</li>
				);
			})}
		</ul>
	);
}

/** Everyone else's answers to a question. */
export function OthersAnswers({ slug, others, named = false }: { slug: string; others: readonly ReviewerDecisions[]; named?: boolean }) {
	const answered = others.filter(person => ownEntry(person.answers, slug) !== undefined);
	if (answered.length === 0) return null;
	return (
		<ul className="report-answers" aria-label="Everyone else's answers">
			{answered.map(person => (
				<li key={person.login} data-place={`${slug} answer ${person.login}`}>
					<span className="report-initials" title={personName(person)} aria-hidden="true">{initials(person)}</span>
					<span className={named ? "report-chip-name" : "visually-hidden"}>{personName(person)}: </span>
					<span className="report-text">{ownEntry(person.answers, slug)}</span>
				</li>
			))}
		</ul>
	);
}

/** The time, again every half minute, so "fetched 2 min ago" stays true while the tab shows. */
export function useSyncClock(): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);
	return now;
}

/** A shot as read, why it cannot be shown, or nothing while it is read. */
export type Shot = { url: string } | { message: string } | undefined;

/** A picture of the round's evidence over its caption. */
export function ShotPicture({ shot, caption }: { shot: Shot; caption: string }) {
	return (
		<>
			{shot && "url" in shot ? <img src={shot.url} alt={caption} /> : <p className="report-byline">{shot ? shot.message : "Reading"}</p>}
			<figcaption className="report-text">{caption}</figcaption>
		</>
	);
}
