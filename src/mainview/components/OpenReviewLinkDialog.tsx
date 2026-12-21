import { useEffect, useId, useRef, useState } from "react";
import { describeReviewCommand } from "../../shared/review-artifact";
import { OPEN_REVIEW_LINK_TITLE, type ReviewLinkPlace, type ReviewLinkResolution, noRepositoryText, noWorktreeText, openBlockedReason, placeText } from "../review-link-format";
import { useAppState, useStore } from "../store/react";
import { type DialogRequest, timberReady } from "../store/state";
import { useDialogDismiss, useShownModal } from "./dialog-dismiss";

/** What the field leads to: nothing typed, being worked out, or the answer for the text it was worked out for. */
type Lead = { state: "empty" } | { state: "reading" } | { state: "read"; text: string; resolution: ReviewLinkResolution };

export interface OpenReviewLinkViewProps {
	text: string;
	lead: Lead;
	/** Why a found place cannot be opened now, or null. */
	blocked: string | null;
	onText: (text: string) => void;
	onOpen: (place: ReviewLinkPlace) => void;
	onNewWorktree: (repository: string, branch: string) => void;
	onClose: () => void;
}

/** Where the link leads, said before anything runs, with the one step each answer offers. */
function LeadText({ lead, blocked, onOpen, onNewWorktree }: Pick<OpenReviewLinkViewProps, "lead" | "blocked" | "onOpen" | "onNewWorktree">) {
	if (lead.state === "empty") return <p className="dialog-note">Paste a link that starts with timber://review, as Copy link on a Review tab gives.</p>;
	if (lead.state === "reading") return <p className="dialog-note" role="status">Looking for the repository</p>;
	const { resolution } = lead;
	switch (resolution.kind) {
		case "bad":
			return <p className="dialog-note review-link-problem" role="alert">{resolution.message}</p>;
		case "no-repository":
			return <p className="dialog-note review-link-problem" role="alert">{noRepositoryText(resolution.link)}</p>;
		case "no-worktree":
			return (
				<ul className="review-link-places" aria-label="Repositories with this remote">
					{resolution.repositories.map(repository => (
						<li key={repository.path} className="review-link-place">
							<p className="dialog-note" role="status">{noWorktreeText(resolution.link, repository.name)}</p>
							<button type="button" className="button quiet" onClick={() => onNewWorktree(repository.path, resolution.link.branch)}>New worktree…</button>
						</li>
					))}
				</ul>
			);
		case "found":
			return (
				<ul className="review-link-places" aria-label="Where the link leads">
					{resolution.places.map(place => (
						<li key={place.worktree} className="review-link-place">
							<p className="dialog-note">{placeText(resolution.link, place)}</p>
							<p className="dialog-note review-link-command">Runs <code>{describeReviewCommand("sync", place.path)}</code></p>
							<button type="button" className="button primary" disabled={blocked !== null} title={blocked ?? `Runs ${describeReviewCommand("sync", place.path)}`} onClick={() => onOpen(place)}>
								{resolution.places.length > 1 ? `Open in ${place.repositoryName}` : "Open"}
							</button>
						</li>
					))}
					{blocked !== null && <li className="dialog-note review-link-problem" role="alert">{blocked}</li>}
				</ul>
			);
	}
}

/** What the dialog shows for a given state. It holds no state of its own (see `OpenReviewLinkDialog` below). */
export function OpenReviewLinkView(props: OpenReviewLinkViewProps) {
	const { text, onText, onClose } = props;
	const dialog = useRef<HTMLDialogElement>(null);
	const titleId = useId();
	useShownModal(dialog);
	const dismiss = useDialogDismiss(onClose, { kind: "open-review-link", dialog });
	return (
		<dialog ref={dialog} className="dialog review-link-dialog" aria-labelledby={titleId} {...dismiss}>
			<form className="dialog-form" onSubmit={event => event.preventDefault()}>
				<header className="dialog-head">
					<h2 id={titleId} className="dialog-title">{OPEN_REVIEW_LINK_TITLE}</h2>
				</header>
				<label className="field">
					<span className="field-label">Review link</span>
					<input className="field-input" type="text" value={text} placeholder="timber://review?remote=…&branch=…&round=…" spellCheck={false} autoFocus onChange={event => onText(event.target.value)} />
				</label>
				<div aria-live="polite">
					<LeadText {...props} />
				</div>
				<footer className="dialog-foot">
					<div className="dialog-buttons">
						<button type="button" className="button quiet" onClick={onClose}>Cancel</button>
					</div>
				</footer>
			</form>
		</dialog>
	);
}

/**
 * "Open review link…" (issue 676), from the palette or a `timber://` link
 * clicked on macOS. The field starts with the link handed over, or one that
 * arrived while another dialog showed (the store fills it in). Where it leads is worked out as it is
 * typed, reading only the listed repositories' remotes; nothing else runs
 * until Open, or New worktree…, which opens that dialog with its command.
 */
export function OpenReviewLinkDialog({ request }: { request: Extract<DialogRequest, { kind: "open-review-link" }> }) {
	const store = useStore();
	const state = useAppState();
	const [text, setText] = useState(request.link ?? "");
	const [lead, setLead] = useState<Lead>({ state: "empty" });
	const latest = useRef(0);
	const repositories = state.repositories;
	useEffect(() => {
		const ticket = ++latest.current;
		if (text.trim() === "") {
			setLead({ state: "empty" });
			return;
		}
		// The answer for the same text stays while it is worked out again, as when the list was read again.
		setLead(shown => (shown.state === "read" && shown.text === text ? shown : { state: "reading" }));
		void store.resolveReviewLink(text).then(resolution => {
			// Only the answer for what the field holds now shows.
			if (ticket === latest.current) setLead({ state: "read", text, resolution });
		});
	}, [text, repositories, store]);
	return (
		<OpenReviewLinkView
			text={text}
			lead={lead}
			blocked={openBlockedReason({ reviewUnsupported: state.reviewUnsupported, timberReady: timberReady(state) })}
			onText={setText}
			onOpen={place => {
				store.closeDialog();
				void store.openReviewLink(place, text);
			}}
			onNewWorktree={(repository, branch) => store.openDialog({ kind: "new-worktree", repository, mode: "existing", selector: branch })}
			onClose={() => store.closeDialog()}
		/>
	);
}
