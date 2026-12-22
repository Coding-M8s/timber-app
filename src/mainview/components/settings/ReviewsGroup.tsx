import { useEffect, useId, useRef, useState } from "react";
import { type ReviewDeleteChoice, reviewDeleteChoice, withReviewDeleteChoice } from "../../../shared/review-delete-setting";
import { type RemoteReview, type ReviewList, describeReviewDelete } from "../../../shared/timber-reviews";
import { type ReviewRun, describeRunProgress, describeRunSummary, runProblems } from "../../review-run";
import { useAppState, useStore } from "../../store/react";
import { SettingsCard, SettingsGroup, SettingsRows, type SectionSave, saveNote, useSectionSave } from "./SettingsSection";
import {
	REVIEWS_TEXT, authoredReviews, describeDeleteOutcome, describeDeleteQuestion, describeDeleteTicked, describeNoAuthoredReviews, describeReviewLine,
	describeRunProblem, describeTickedQuestion, tickedReviews,
} from "./reviews-group-parts";

/** Where the list stands: not asked for yet, being read, or read. */
export type ReviewsListState = { state: "idle" } | { state: "loading"; last: ReviewList | null } | { state: "read"; list: ReviewList };

/** The deletion the group asks about, which for one review also runs here: asked to confirm, running, or how it ended. Every ticked review is one question. */
export type ReviewDeletion =
	| { state: "confirming-ticked" }
	| { branch: string; state: "confirming" }
	| { branch: string; state: "running" }
	| { branch: string; state: "ended"; text: string; problem: boolean };

export interface ReviewsGroupViewProps {
	choice: ReviewDeleteChoice;
	save: SectionSave;
	list: ReviewsListState;
	deletion: ReviewDeletion | null;
	/** The ticked reviews, by `RemoteReview.name`. */
	ticked: ReadonlySet<string>;
	/** The repository's run of several deletions, or how its last one ended. */
	run: ReviewRun | null;
	onChoice: (choice: ReviewDeleteChoice) => void;
	onList: () => void;
	onAsk: (review: RemoteReview) => void;
	onCancel: () => void;
	onDelete: (review: RemoteReview) => void;
	onTick: (name: string, ticked: boolean) => void;
	onTickAll: (ticked: boolean) => void;
	onAskTicked: () => void;
	onDeleteTicked: () => void;
}

/** Whether a deletion runs, of one review or of several. */
const deleting = ({ deletion, run }: Pick<ReviewsGroupViewProps, "deletion" | "run">): boolean => deletion?.state === "running" || run?.running === true;

/** Whether the ticks hold still: while a deletion runs, while the list is read, and while the ticked reviews are asked about. */
const ticksHeld = (props: ReviewsGroupViewProps): boolean => deleting(props) || props.list.state === "loading" || props.deletion?.state === "confirming-ticked";

function reviewCard(review: RemoteReview, remote: string, deletion: ReviewDeletion | null, props: ReviewsGroupViewProps) {
	const mine = deletion !== null && deletion.state !== "confirming-ticked" && deletion.branch === review.name ? deletion : null;
	const busy = deleting(props);
	return (
		<SettingsCard
			key={review.name}
			className="review-card"
			fields={(
				<label className="review-card-pick">
					<input type="checkbox" checked={props.ticked.has(review.name)} disabled={ticksHeld(props)} onChange={event => props.onTick(review.name, event.target.checked)} />
					<span className="review-card-text">
						<span className="review-card-branch">{review.branch}</span>
						<span className="check-hint">{describeReviewLine(review)}</span>
					</span>
				</label>
			)}
			status={(
				<>
					{mine?.state === "confirming" || mine?.state === "running"
						? (
							<div className="review-confirm" role="group" aria-label={`Delete the review of ${review.branch}`}>
								<p className="done-warning">{describeDeleteQuestion(review, remote)}</p>
								<p className="dialog-command-label" aria-hidden="true">Timber command</p>
								<pre className="dialog-command" aria-label="Command">{describeReviewDelete(review.name)}</pre>
								{mine.state === "running"
									? <p className="field-hint" role="status">{REVIEWS_TEXT.deleting}</p>
									: (
										<div className="review-confirm-actions">
											<button type="button" className="button quiet" onClick={props.onCancel}>{REVIEWS_TEXT.cancel}</button>
											<button type="button" className="button danger" onClick={() => props.onDelete(review)}>{REVIEWS_TEXT.confirm}</button>
										</div>
									)}
							</div>
						)
						: <button type="button" className="button quiet" disabled={busy} onClick={() => props.onAsk(review)}>{REVIEWS_TEXT.open}</button>}
				</>
			)}
		/>
	);
}

/** Every ticked review with its command, asked about once. */
function tickedConfirm(reviews: readonly RemoteReview[], remote: string, props: ReviewsGroupViewProps) {
	return (
		<div className="review-confirm" role="group" aria-label="Delete the ticked reviews">
			<p className="done-warning">{describeTickedQuestion(reviews.length, remote)}</p>
			<p className="dialog-command-label" aria-hidden="true">Timber commands, one after another</p>
			<ul className="review-confirm-list" aria-label="Reviews to delete">
				{reviews.map(review => (
					<li key={review.name}>
						<span className="review-card-branch">{review.branch}</span>
						<pre className="dialog-command" aria-label="Command">{describeReviewDelete(review.name)}</pre>
					</li>
				))}
			</ul>
			<div className="review-confirm-actions">
				<button type="button" className="button quiet" onClick={props.onCancel}>{REVIEWS_TEXT.cancel}</button>
				<button type="button" className="button danger" onClick={props.onDeleteTicked}>{REVIEWS_TEXT.confirmTicked}</button>
			</div>
		</div>
	);
}

/** Above the cards: Select all and Select none, and the button for every ticked review, or its question. */
function tickBar(list: Extract<ReviewList, { ok: true }>, props: ReviewsGroupViewProps) {
	const reviews = tickedReviews(list, props.ticked);
	const held = ticksHeld(props);
	return (
		<>
			<div className="review-tick-bar">
				<div className="review-tick-all" role="group" aria-label={REVIEWS_TEXT.selectLabel}>
					<button type="button" className="text-button" disabled={held} onClick={() => props.onTickAll(true)}>{REVIEWS_TEXT.selectAll}</button>
					<button type="button" className="text-button" disabled={held} onClick={() => props.onTickAll(false)}>{REVIEWS_TEXT.selectNone}</button>
				</div>
				<button type="button" className="button quiet" disabled={held || reviews.length === 0} onClick={props.onAskTicked}>{describeDeleteTicked(reviews.length)}</button>
			</div>
			{props.deletion?.state === "confirming-ticked" && tickedConfirm(reviews, list.remote, props)}
		</>
	);
}

function readList(list: Extract<ReviewList, { ok: true }>, props: ReviewsGroupViewProps) {
	const reviews = authoredReviews(list);
	const empty = describeNoAuthoredReviews(list);
	return (
		<>
			{empty !== null
				? <p className="dialog-note">{empty}</p>
				: (
					<>
						{tickBar(list, props)}
						<ul className="settings-cards review-cards" aria-label="Your reviews">{reviews.map(review => reviewCard(review, list.remote, props.deletion, props))}</ul>
					</>
				)}
		</>
	);
}

/** The list on screen: the one read, or while reading again the one before. */
export const shownList = (list: ReviewsListState): ReviewList | null => list.state === "read" ? list.list : list.state === "loading" ? list.last : null;

/** How a deletion ended, which stays on screen even once its review left the list. */
function deletionNote(deletion: ReviewDeletion | null) {
	if (deletion?.state !== "ended") return null;
	return deletion.problem ? <p className="field-hint error" role="alert">{deletion.text}</p> : <p className="field-hint" role="status">{deletion.text}</p>;
}

/** Where a run of several deletions is, or how it ended with a line for each problem. It shows whatever became of the list. */
function runNote(run: ReviewRun | null) {
	if (run === null) return null;
	if (run.running) return <p className="field-hint" role="status">{describeRunProgress(run)}</p>;
	const problems = runProblems(run.ended);
	if (problems.length === 0) return <p className="field-hint" role="status">{describeRunSummary(run)}</p>;
	return (
		<div className="field-hint error review-run-problems" role="alert">
			<p>{describeRunSummary(run)}</p>
			<ul>{problems.map(end => <li key={end.branch}>{describeRunProblem(end)}</li>)}</ul>
		</div>
	);
}

function listBody(props: ReviewsGroupViewProps) {
	const shown = shownList(props.list);
	return (
		<>
			{deletionNote(props.deletion)}
			{runNote(props.run)}
			{props.list.state === "loading" && <p className="field-hint" role="status">{REVIEWS_TEXT.listing}</p>}
			{shown?.ok === false && <p className="field-hint error" role="alert">{shown.message}</p>}
			{shown?.ok === true && readList(shown, props)}
		</>
	);
}

/** Settings, Repository, Reviews, as drawn from its data, so it can be tested without a window. */
export function ReviewsGroupView(props: ReviewsGroupViewProps) {
	const { choice, save, list, onChoice, onList } = props;
	const selectId = useId();
	const hintId = useId();
	const running = deleting(props);
	return (
		<SettingsGroup title={REVIEWS_TEXT.title} description={REVIEWS_TEXT.description}>
			<SettingsRows>
				<div className="field">
					<label className="field-label" htmlFor={selectId}>{REVIEWS_TEXT.settingLabel}</label>
					<select id={selectId} className="field-input" value={choice} aria-describedby={hintId} disabled={save.state === "saving"} onChange={event => onChoice(event.target.value as ReviewDeleteChoice)}>
						<option value="merged">{REVIEWS_TEXT.merged}</option>
						<option value="always">{REVIEWS_TEXT.always}</option>
					</select>
					<span id={hintId} className="field-hint">{REVIEWS_TEXT.settingHint}</span>
					{saveNote(save)}
				</div>
			</SettingsRows>
			{listBody(props)}
			<p className="dialog-note">{REVIEWS_TEXT.onlyAuthor}</p>
			<div className="review-list-foot">
				<button type="button" className="button quiet" disabled={list.state === "loading" || running} onClick={onList}>
					{list.state === "idle" ? REVIEWS_TEXT.list : REVIEWS_TEXT.readAgain}
				</button>
				<span className="field-hint">{REVIEWS_TEXT.listHint}</span>
			</div>
		</SettingsGroup>
	);
}

/**
 * Settings, Repository, Reviews (issue 688): "Delete my review on Done" for
 * this repository, and the reviews on its review remote whose pull request
 * the signed-in login opened, each with "Delete for everyone...". The list is
 * read only when asked for: Timber fetches every review to count its rounds.
 * A deletion asks first, shows its command, runs once, and the list is read
 * again after it, whatever came of it. Several ticked reviews are asked about
 * once and deleted by the store, one after another (issue 1184), so closing
 * Settings does not stop them; the list is read again once, when they ended.
 */
export function ReviewsGroup({ repository }: { repository: string }) {
	const store = useStore();
	const state = useAppState();
	const { save, run } = useSectionSave();
	const [list, setList] = useState<ReviewsListState>({ state: "idle" });
	const [deletion, setDeletion] = useState<ReviewDeletion | null>(null);
	const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
	const reviewRun = state.reviewRuns[repository] ?? null;
	const alive = useRef(true);
	// Set again on every mount: StrictMode mounts, cleans up, and mounts again.
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);

	const read = async (last: ReviewList | null) => {
		setList({ state: "loading", last });
		const answer = await store.listReviews(repository);
		if (!alive.current) return;
		setList({ state: "read", list: answer });
		// A review that left the list is not ticked if it ever comes back.
		setTicked(before => new Set(tickedReviews(answer, before).map(review => review.name)));
	};
	const lastList = () => shownList(list);

	// Read again once when a run seen running here ends. A list nobody asked for yet stays unread.
	const running = reviewRun?.running === true;
	const wasRunning = useRef(false);
	useEffect(() => {
		const ended = wasRunning.current && !running;
		wasRunning.current = running;
		if (!ended) return;
		setTicked(new Set());
		if (list.state !== "idle") void read(shownList(list));
	}, [running]);

	return (
		<ReviewsGroupView
			choice={reviewDeleteChoice(state.preferences.reviewDelete, repository)}
			save={save}
			list={list}
			deletion={deletion}
			ticked={ticked}
			run={reviewRun}
			onChoice={choice => void run({ reviewDelete: withReviewDeleteChoice(store.getState().preferences.reviewDelete, repository, choice) })}
			onList={() => {
				if (deletion?.state !== "running") setDeletion(null);
				store.dismissReviewRun(repository);
				void read(lastList());
			}}
			onAsk={review => setDeletion({ branch: review.name, state: "confirming" })}
			onCancel={() => setDeletion(null)}
			onDelete={review => {
				if (deletion?.state === "running" || running) return;
				store.dismissReviewRun(repository);
				setDeletion({ branch: review.name, state: "running" });
				void store.deleteReview({ repository, branch: review.name }).then(async result => {
					if (!alive.current) return;
					setDeletion({ branch: review.name, state: "ended", ...describeDeleteOutcome(result) });
					await read(lastList());
				});
			}}
			onTick={(name, on) => setTicked(before => {
				const next = new Set(before);
				if (on) next.add(name);
				else next.delete(name);
				return next;
			})}
			onTickAll={on => {
				const shown = lastList();
				setTicked(new Set(on && shown?.ok ? authoredReviews(shown).map(review => review.name) : []));
			}}
			onAskTicked={() => setDeletion({ state: "confirming-ticked" })}
			onDeleteTicked={() => {
				const branches = tickedReviews(lastList(), ticked).map(review => review.name);
				setDeletion(null);
				void store.deleteReviews({ repository, branches });
			}}
		/>
	);
}
