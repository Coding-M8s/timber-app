import { useEffect, useId, useRef, useState } from "react";
import { type ReviewDeleteChoice, reviewDeleteChoice, withReviewDeleteChoice } from "../../../shared/review-delete-setting";
import { type RemoteReview, type ReviewList, describeReviewDelete } from "../../../shared/timber-reviews";
import { useAppState, useStore } from "../../store/react";
import { SettingsCard, SettingsGroup, SettingsRows, type SectionSave, useSectionSave } from "./SettingsSection";
import {
	REVIEWS_TEXT, authoredReviews, describeDeleteOutcome, describeDeleteQuestion, describeNoAuthoredReviews, describeReviewLine,
} from "./reviews-group-parts";

/** Where the list stands: not asked for yet, being read, or read. */
export type ReviewsListState = { state: "idle" } | { state: "loading"; last: ReviewList | null } | { state: "read"; list: ReviewList };

/** One review's deletion: asked to confirm, running, or how it ended. */
export type ReviewDeletion =
	| { branch: string; state: "confirming" }
	| { branch: string; state: "running" }
	| { branch: string; state: "ended"; text: string; problem: boolean };

export interface ReviewsGroupViewProps {
	choice: ReviewDeleteChoice;
	save: SectionSave;
	list: ReviewsListState;
	deletion: ReviewDeletion | null;
	onChoice: (choice: ReviewDeleteChoice) => void;
	onList: () => void;
	onAsk: (review: RemoteReview) => void;
	onCancel: () => void;
	onDelete: (review: RemoteReview) => void;
}

function saveNote(save: SectionSave) {
	if (save.state === "saving") return <span className="field-hint" role="status">Saving</span>;
	if (save.state === "saved") return <span className="field-hint" role="status">Saved</span>;
	if (save.state === "failed") return <span className="field-hint error" role="alert">{save.message}</span>;
	return null;
}

function reviewCard(review: RemoteReview, remote: string, deletion: ReviewDeletion | null, props: ReviewsGroupViewProps) {
	const mine = deletion?.branch === review.name ? deletion : null;
	const busy = deletion?.state === "running";
	return (
		<SettingsCard
			key={review.name}
			className="review-card"
			fields={(
				<div className="review-card-text">
					<span className="review-card-branch">{review.branch}</span>
					<span className="check-hint">{describeReviewLine(review)}</span>
				</div>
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

function readList(list: Extract<ReviewList, { ok: true }>, props: ReviewsGroupViewProps) {
	const reviews = authoredReviews(list);
	const empty = describeNoAuthoredReviews(list);
	return (
		<>
			{empty !== null
				? <p className="dialog-note">{empty}</p>
				: <ul className="settings-cards review-cards" aria-label="Your reviews">{reviews.map(review => reviewCard(review, list.remote, props.deletion, props))}</ul>}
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

function listBody(props: ReviewsGroupViewProps) {
	const shown = shownList(props.list);
	return (
		<>
			{deletionNote(props.deletion)}
			{props.list.state === "loading" && <p className="field-hint" role="status">{REVIEWS_TEXT.listing}</p>}
			{shown?.ok === false && <p className="field-hint error" role="alert">{shown.message}</p>}
			{shown?.ok === true && readList(shown, props)}
		</>
	);
}

/** Settings, Repository, Reviews, as drawn from its data, so it can be tested without a window. */
export function ReviewsGroupView(props: ReviewsGroupViewProps) {
	const { choice, save, list, deletion, onChoice, onList } = props;
	const selectId = useId();
	const hintId = useId();
	const running = deletion?.state === "running";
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
 * again after it, whatever came of it.
 */
export function ReviewsGroup({ repository }: { repository: string }) {
	const store = useStore();
	const state = useAppState();
	const { save, run } = useSectionSave();
	const [list, setList] = useState<ReviewsListState>({ state: "idle" });
	const [deletion, setDeletion] = useState<ReviewDeletion | null>(null);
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
		if (alive.current) setList({ state: "read", list: answer });
	};
	const lastList = () => shownList(list);

	return (
		<ReviewsGroupView
			choice={reviewDeleteChoice(state.preferences.reviewDelete, repository)}
			save={save}
			list={list}
			deletion={deletion}
			onChoice={choice => void run({ reviewDelete: withReviewDeleteChoice(store.getState().preferences.reviewDelete, repository, choice) })}
			onList={() => {
				if (deletion?.state !== "running") setDeletion(null);
				void read(lastList());
			}}
			onAsk={review => setDeletion({ branch: review.name, state: "confirming" })}
			onCancel={() => setDeletion(null)}
			onDelete={review => {
				if (deletion?.state === "running") return;
				setDeletion({ branch: review.name, state: "running" });
				void store.deleteReview({ repository, branch: review.name }).then(async result => {
					if (!alive.current) return;
					setDeletion({ branch: review.name, state: "ended", ...describeDeleteOutcome(result) });
					await read(lastList());
				});
			}}
		/>
	);
}
