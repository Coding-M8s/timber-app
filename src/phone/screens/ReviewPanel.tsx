import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import type { Repository, Worktree } from "../../shared/model";
import { describeReviewCommand, type ReviewDocument } from "../../shared/review-artifact";
import { webLink } from "../../shared/terminal";
import { DismissedList, FollowUpList, RequirementList, ReviewTarget, ShotPicture, useSyncClock, type Shot } from "../../mainview/components/ReviewLists";
import {
	NOT_FROM_FINDING, REVIEW_HEADINGS, VERDICT_LABELS, VERIFICATION_LABELS, decidedText, linksDeductions, noReviewText, olderRoundText, readingRoundText, reportShown, roundLabel,
	syncLook,
} from "../../mainview/review-artifact-format";
import type { ReviewTab } from "../../mainview/store/state";
import type { SpotKeeper } from "../places";
import { type PhoneReview, type ReviewFold, openFolds } from "../review-state";
import { useKeepPlace } from "../use-keep-place";
import { useReadAgain } from "../use-read";
import { useSpot } from "../use-spot";
import { FoldSection, type Status, useHeldHeading } from "./parts";
import { type CardContext, FindingCard, QuestionCard } from "./ReviewCards";
import { SendReview, type SendReviewProps } from "./SendReview";

/**
 * The Review tab of the Worktree screen (issue 1520): a branch's review from
 * its review ref, everyone's decisions on it, and the person's own. It runs on
 * the window's review state (../review-state.ts) and says what the window's
 * tab says, stacked for a narrow screen. Everything shown from the review is
 * other people's text, drawn as text only.
 */

export interface ReviewPanelProps {
	review: PhoneReview;
	repository: Repository;
	worktree: Worktree;
	status: Status;
	reloadTick: number;
	/** Tell the desktop a round was shown, so the row's mark goes on both. */
	onSeen: (round: number) => void;
	/** Open the diff of a finding's file, or answer why it cannot. */
	onOpenLine: (path: string, line: number | null) => Promise<string | null>;
	spot: SpotKeeper;
	/** What Copy and "Send to agent…" at the end need (issue 1521). */
	send: Pick<SendReviewProps, "engine" | "sessions" | "clipboard" | "onSent">;
}

const subscribeVisible = (listener: () => void) => {
	document.addEventListener("visibilitychange", listener);
	return () => document.removeEventListener("visibilitychange", listener);
};
const pageVisible = () => document.visibilityState === "visible";

/** Reads the review when the tab shows, keeps it up to date, and says a round was seen. Returns the worktree's review as it is now. */
function useReview({ review, repository, worktree, status, reloadTick, onSeen }: ReviewPanelProps): ReviewTab | undefined {
	const state = useSyncExternalStore(review.subscribe, review.snapshot, review.snapshot);
	const tab = state.reviewTabs[worktree.id];
	const connected = status !== "not-connected";
	useFirstLook(review, repository.path, worktree, connected);
	useReadAgain(reloadTick, () => review.tabs.changed(repository.path, worktree.path));
	useCatchUp(review, worktree, connected, tab);
	useMarkSeen(worktree, connected, tab, onSeen);
	return tab;
}

/** Read with no network, then fetched once, as opening the window's tab does. */
function useFirstLook(review: PhoneReview, repository: string, worktree: Worktree, connected: boolean): void {
	const { id, path, branch } = worktree;
	useEffect(() => {
		if (!connected) return;
		// The desktop may have another Timber by now, so ask even after one said it has no reviews.
		review.tabs.forgetSupport();
		void review.tabs.look(repository, id, path, branch, false).then(() => review.tabs.opened(id));
	}, [review, connected, repository, id, path, branch]);
}

/** A round the list knows of and the review does not is read. */
function useCatchUp(review: PhoneReview, worktree: Worktree, connected: boolean, tab: ReviewTab | undefined): void {
	const listed = worktree.review?.round ?? null;
	useEffect(() => {
		if (connected && listed !== null && tab?.record) void review.tabs.catchUp(worktree.id, listed, true);
	}, [review, connected, listed, tab?.record]);
}

/** Says the person saw a new round, once the latest one shows on a page in view. */
function useMarkSeen(worktree: Worktree, connected: boolean, tab: ReviewTab | undefined, onSeen: (round: number) => void): void {
	// A page drawn with no document, as the tests draw one, is in view.
	const visible = useSyncExternalStore(subscribeVisible, pageVisible, () => true);
	const unseen = worktree.newReview?.round ?? null;
	const round = tab?.round === null && tab.record?.review ? tab.record.round : null;
	useEffect(() => {
		if (connected && visible && unseen !== null && round !== null && round >= unseen) onSeen(round);
	}, [connected, visible, unseen, round]);
}

/** Whether the remote has every decision, when it was last fetched, and Fetch or Push with the command it runs. */
function SyncBar({ review, worktreeId, tab }: { review: PhoneReview; worktreeId: string; tab: ReviewTab }) {
	const look = syncLook(tab, useSyncClock(), "on the desktop");
	const sync = () => void review.tabs.sync(worktreeId);
	return (
		<>
			<div className={`report-sync ${look.state}`} role="status" data-place="sync">
				<span className="report-sync-dot" aria-hidden="true" />
				<span className="report-sync-text">{look.text}</span>
				{look.push
					? <button type="button" className="button-second" data-action="push-review" disabled={tab.syncing} onClick={sync}>{tab.record?.shared === false ? "Push" : "Retry"}</button>
					: <button type="button" className="button-second" data-action="fetch-review" disabled={tab.syncing} onClick={sync}>Fetch</button>}
			</div>
			<p className="report-command">Runs {describeReviewCommand("sync", tab.path, undefined, true)}</p>
		</>
	);
}

function RoundPicker({ review, worktreeId, tab }: { review: PhoneReview; worktreeId: string; tab: ReviewTab }) {
	const record = tab.record!;
	const latest = record.round ?? 1;
	return (
		<label className="report-round">
			<span>Round</span>
			<select name="review-round" className="report-round-select" value={tab.round?.round ?? latest} onChange={event => void review.tabs.showRound(worktreeId, Number(event.target.value))}>
				{[...record.rounds].reverse().map(round => <option key={round} value={round}>{roundLabel(round, latest)}</option>)}
			</select>
		</label>
	);
}

/** In the sync bar's place while the phone is not connected. */
function OfflineNote() {
	return (
		<div className="report-sync failed report-offline" role="status">
			<span className="report-sync-dot" aria-hidden="true" />
			<span className="report-sync-text">Not connected to Timber. You can read this review, and decide once it is back.</span>
		</div>
	);
}

/** An older round takes no decisions: why, with the way back to the latest. */
function OlderNote({ review, worktreeId, tab }: { review: PhoneReview; worktreeId: string; tab: ReviewTab }) {
	const latest = tab.record?.round ?? null;
	if (tab.round === null || latest === null) return null;
	return (
		<div className="report-sync older report-older" role="status">
			<span className="report-sync-dot" aria-hidden="true" />
			<span className="report-sync-text">{olderRoundText(tab.round.round, latest)}</span>
			<button type="button" className="button-second" onClick={() => void review.tabs.showRound(worktreeId, latest)}>Latest</button>
		</div>
	);
}

/** The pictures read so far, by round and name. */
type Shots = [Readonly<Record<string, Shot>>, Dispatch<SetStateAction<Readonly<Record<string, Shot>>>>];

function Evidence({ review, worktreeId, shown, round, shots: [shots, setShots] }: { review: PhoneReview; worktreeId: string; shown: ReviewDocument; round: number; shots: Shots }) {
	const nameOf = (image: string) => `${worktreeId} ${round} ${image}`;
	// Drawn only while the section is open, so no picture loads before that.
	useEffect(() => {
		for (const { image } of shown.evidence) {
			// A read that failed is tried again the next time the section opens.
			const have = shots[nameOf(image)];
			if (have !== undefined && "url" in have) continue;
			void review.tabs.readShot(worktreeId, image).then(answer => setShots(now => ({ ...now, [nameOf(image)]: answer.ok ? { url: answer.url } : { message: answer.message } })));
		}
	}, [review, worktreeId, round]);
	return (
		<>
			{shown.evidence.map(item => {
				const shot = shots[nameOf(item.image)];
				return (
					<figure key={item.image} className="review-shot">
						<ShotPicture shot={shot} caption={item.caption} />
					</figure>
				);
			})}
		</>
	);
}

function Verification({ verification }: { verification: ReviewDocument["verification"] }) {
	return (
		<ul className="report-list">
			{verification.map((step, index) => (
				<li key={index} className="report-step">
					<span className={`report-state state-${step.state}`}>{VERIFICATION_LABELS[step.state]}</span>
					<span className="report-text">{step.step}</span>
					<span className="report-text">{step.result}</span>
					{step.command !== null && <span className="report-text report-mono">{step.command}</span>}
				</li>
			))}
		</ul>
	);
}

function Deductions({ shown }: { shown: ReviewDocument }) {
	const linked = linksDeductions(shown);
	return (
		<ul className="report-deductions">
			{shown.score!.deductions.map((deduction, index) => (
				<li key={index}>
					<span className="report-points">-{deduction.points}</span>
					<span className="report-text">{deduction.reason}{linked && deduction.finding === null && <span className="report-no-points">{NOT_FROM_FINDING}</span>}</span>
				</li>
			))}
		</ul>
	);
}

interface Section {
	fold: ReviewFold;
	heading: string;
	body: ReactNode;
}

/** The sections under the findings that have something to show, in the window's order. */
function sectionsBelow(review: PhoneReview, context: CardContext, round: number, shots: Shots): Section[] {
	const { document: shown, worktreeId } = context;
	const counted = (fold: ReviewFold, heading: string, count: number, body: ReactNode): Section[] => count === 0 ? [] : [{ fold, heading: `${heading} (${count})`, body }];
	return [
		...counted("questions", REVIEW_HEADINGS.questions, shown.questions.length, shown.questions.map(question => <QuestionCard key={`${round} ${question.slug}`} context={context} question={question} />)),
		...counted("requirements", REVIEW_HEADINGS.requirements, shown.requirements.length, <RequirementList requirements={shown.requirements} />),
		...counted("verification", REVIEW_HEADINGS.verification, shown.verification.length, <Verification verification={shown.verification} />),
		...counted("evidence", REVIEW_HEADINGS.evidence, shown.evidence.length, <Evidence review={review} worktreeId={worktreeId} shown={shown} round={round} shots={shots} />),
		...counted("followUps", REVIEW_HEADINGS.followUps, shown.followUps.length, <FollowUpList followUps={shown.followUps} />),
		...counted("dismissed", REVIEW_HEADINGS.dismissed, shown.dismissed.length, <DismissedList dismissed={shown.dismissed} />),
	];
}

/** The verdict and the score, what the review says, and the round, with the sync bar under them. */
function Lead({ review, worktreeId, tab, shown, connected }: { review: PhoneReview; worktreeId: string; tab: ReviewTab; shown: ReviewDocument | null; connected: boolean }) {
	const record = tab.record!;
	return (
		<header className="report-lead">
			{shown !== null && (
				<>
					<div className={`report-verdict verdict-${shown.verdict.state}`} role="group" aria-label="Verdict">
						<span className="report-verdict-label">{VERDICT_LABELS[shown.verdict.state]}</span>
						{shown.score !== null && <span className="report-score report-mono">{shown.score.value} / 100</span>}
					</div>
					<p className="report-text">{shown.verdict.text}</p>
				</>
			)}
			<RoundPicker review={review} worktreeId={worktreeId} tab={tab} />
			<OlderNote review={review} worktreeId={worktreeId} tab={tab} />
			{tab.round === null && (connected ? <SyncBar review={review} worktreeId={worktreeId} tab={tab} /> : <OfflineNote />)}
			{record.warnings.length > 0 && (
				<ul className="report-warnings" aria-label="Timber's notes">
					{record.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
				</ul>
			)}
		</header>
	);
}

/** An older round not read yet shows nothing of another round: its picker and why it is not there. */
function RoundNotRead({ round }: { round: NonNullable<ReviewTab["round"]> }) {
	if (round.state === "reading") return <p className="pull-said" role="status">{readingRoundText(round.round)}</p>;
	return round.state === "failed" ? <p className="report-problem" role="alert">{round.message}</p> : null;
}

/** No report yet, or none to show, in the desktop's words. */
function NoReport({ tab, connected }: { tab: ReviewTab | undefined; connected: boolean }) {
	if (tab === undefined || (tab.record === null && tab.problem === null)) return <p className="empty" role="status">{connected ? "Reading the review" : "Not connected to Timber."}</p>;
	const none = noReviewText(tab);
	return <div className="pull-block"><h2 className="pull-title">{none.title}</h2><p className="pull-line-text">{none.text}</p></div>;
}

function Report({ review, worktree, tab, login, connected, onPress, onOpenLine, send }: {
	review: PhoneReview;
	worktree: Worktree;
	tab: ReviewTab;
	login: string | null;
	connected: boolean;
	onPress: (heading: HTMLElement) => void;
	onOpenLine: ReviewPanelProps["onOpenLine"];
	send: ReviewPanelProps["send"];
}) {
	const state = review.snapshot();
	const shots: Shots = useState<Readonly<Record<string, Shot>>>({});
	const parts = reportShown(tab, login)!;
	const { record, review: shown, mine, others, readOnly } = parts;
	const worktreeId = worktree.id;
	if (tab.round !== null && tab.round.state !== "read") {
		return (
			<>
				<Lead review={review} worktreeId={worktreeId} tab={tab} shown={null} connected={connected} />
				<RoundNotRead round={tab.round} />
			</>
		);
	}
	const round = tab.round?.round ?? record.round ?? 1;
	const context: CardContext = {
		review, worktreeId, path: tab.path, document: shown, mine, others, pending: tab.pending, readOnly, connected,
		place: { repository: tab.repository, worktree: tab.path, branch: tab.branch },
	};
	const open = openFolds(state, worktreeId);
	const section = ({ fold, heading, body }: Section) => (
		<FoldSection key={`${round} ${fold}`} id={`review-${fold}`} section={fold} heading={heading} open={open.includes(fold)} onPress={element => {
			onPress(element);
			review.toggle(worktreeId, fold);
		}}>
			{body}
		</FoldSection>
	);
	const link = shown.target.pullRequest === null ? null : webLink(shown.target.pullRequest.url);
	const number = shown.target.pullRequest?.number;
	return (
		<>
			<Lead review={review} worktreeId={worktreeId} tab={tab} shown={shown} connected={connected} />
			{section({
				fold: "details",
				heading: "Details",
				body: <ReviewTarget review={shown} refName={record.ref} pullRequest={link === null ? `#${number}` : <a className="report-link" href={link} target="_blank" rel="noopener noreferrer">#{number}</a>} />,
			})}
			{shown.score !== null && shown.score.deductions.length > 0 && section({ fold: "score", heading: REVIEW_HEADINGS.score, body: <Deductions shown={shown} /> })}
			<section aria-label={REVIEW_HEADINGS.findings}>
				<h3 className="group-name report-count">
					<span>{REVIEW_HEADINGS.findings} ({shown.findings.length})</span>
					{tab.round === null && <span className="row-detail">{decidedText(shown, mine, tab.pending)}</span>}
				</h3>
				{shown.findings.map(finding => <FindingCard key={`${round} ${finding.slug}`} context={context} finding={finding} onOpenLine={onOpenLine} />)}
			</section>
			{sectionsBelow(review, context, round, shots).map(section)}
			<SendReview {...send} repository={tab.repository} worktree={{ id: worktree.id, path: tab.path }} tab={tab} login={login} connected={connected} review={review} />
		</>
	);
}

export function ReviewPanel(props: ReviewPanelProps) {
	const { review, repository, worktree, status, onOpenLine, spot, send } = props;
	const tab = useReview(props);
	const scroller = useRef<HTMLDivElement>(null);
	const connected = status !== "not-connected";
	useSpot(scroller, spot, tab?.record != null);
	useKeepPlace(scroller);
	const pressed = useHeldHeading(scroller);
	const login = review.snapshot().logins[repository.path] ?? null;
	const content = tab && reportShown(tab, login) !== null
		? <Report review={review} worktree={worktree} tab={tab} login={login} connected={connected} onPress={pressed} onOpenLine={onOpenLine} send={send} />
		: <NoReport tab={tab} connected={connected} />;
	return (
		<div ref={scroller} className="scroller pull-screen review-screen" role="tabpanel" data-panel="review">
			{content}
		</div>
	);
}
