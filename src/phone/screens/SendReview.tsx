import { useCallback, useEffect, useRef, useState } from "react";
import { actSummary, buildDecisionsMessage, findingsToAct, reportShown } from "../../mainview/review-artifact-format";
import { REVIEW_NOT_COPIED } from "../../mainview/review-format";
import type { ReviewTab } from "../../mainview/store/state";
import { messageOf } from "../../shared/error-message";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { ReviewRequest } from "../../shared/review-artifact";
import type { ReviewSendOffer } from "../../shared/review-send";
import type { TerminalSession } from "../../shared/terminal";
import type { ActionOutcome } from "../action-plan";
import { firstPlace } from "../agent-places";
import type { BrowserClipboard } from "../clipboard";
import type { PhoneReview } from "../review-state";
import { endOfSend, reviewPlaces, reviewSteps, sendRequest } from "../review-send-view";
import { useBackCloses } from "../use-back-closes";
import { ActionSheet } from "./ActionSheet";
import { Places } from "./Places";

/**
 * Copy and "Send to agent…" at the end of the phone's Review tab (issue
 * 1521), as the desktop's footer has them. Copy builds the message here, from
 * what the tab shows, so it works with no connection. Send names the review,
 * and the desktop builds the message.
 */

export interface SendReviewProps {
	engine: PhoneEngine;
	repository: string;
	worktree: { id: string; path: string };
	sessions: readonly TerminalSession[];
	/** Absent, as where a page has no clipboard, the message is shown to copy by hand. */
	clipboard: BrowserClipboard | undefined;
	tab: ReviewTab;
	/** The login this repository's last decision named. */
	login: string | null;
	connected: boolean;
	/** Open the session the review went to. */
	onSent: (session: TerminalSession) => void;
	/** Reads the review again when the desktop's is another than the tab's. */
	review: Pick<PhoneReview, "tabs">;
}

/** What Copy gives and the footer counts, from the latest round whichever round shows, as the desktop's footer does. */
function decisionsOf(tab: ReviewTab, login: string | null) {
	const shown = reportShown(tab, login);
	if (shown === null) return null;
	const { record, latest, mine, others, loginKnown } = shown;
	return {
		message: buildDecisionsMessage({ record, review: latest, mine, others, pending: tab.pending }),
		summary: actSummary(findingsToAct(latest, mine, tab.pending).length, loginKnown || Object.keys(tab.pending).length > 0),
	};
}

/** Copy, and what came of it: where the phone would not copy, the text to copy by hand. */
function Copy({ message, clipboard }: { message: string | null; clipboard: BrowserClipboard | undefined }) {
	const [copied, setCopied] = useState<{ message: string; ok: boolean } | null>(null);
	// A message that changed since is not the one copied.
	const said = copied?.message === message ? copied : null;
	const copy = () => {
		if (message === null) return;
		if (clipboard === undefined) return setCopied({ message, ok: false });
		// Inside the tap, with nothing awaited before it (../clipboard.ts).
		void clipboard.copy(message).then(ok => setCopied({ message, ok }));
	};
	return (
		<>
			<button type="button" className="button-second" data-action="copy-decisions" disabled={message === null} onClick={copy}>Copy</button>
			{said?.ok === true && <p className="report-command" role="status">Copied.</p>}
			{said?.ok === false && (
				<>
					<p className="report-problem" role="alert">{REVIEW_NOT_COPIED} Select the text below and copy it.</p>
					<pre className="commands report-copy">{said.message}</pre>
				</>
			)}
		</>
	);
}

/** The message and the new agent as the desktop would send them now, read when the sheet opens and again after a change. */
function useOffer(engine: PhoneEngine, { repository, worktree }: ReviewRequest) {
	const [offer, setOffer] = useState<ReviewSendOffer | null>(null);
	const read = useCallback(() => {
		// The offer before is not to be sent again while this read runs.
		setOffer(null);
		engine.readReviewSend({ repository, worktree }).then(setOffer, error => setOffer({ ok: false, message: messageOf(error) }));
	}, [engine, repository, worktree]);
	useEffect(read, [read]);
	return { offer, read };
}

type SheetProps = Pick<SendReviewProps, "engine" | "repository" | "worktree" | "sessions" | "onSent" | "review"> & {
	onClose: () => void;
	/** Whether a send is under way, which the back gesture waits for. */
	onRunning: (running: boolean) => void;
};

/** One send of what the sheet shows, and how it ended. A message that changed meanwhile is read again and shown instead of sent. */
function useSend({ engine, repository, worktree, onSent, review, onRunning }: SheetProps, readAgain: () => void) {
	const [state, setState] = useState<{ outcome: ActionOutcome | null; running: boolean }>({ outcome: null, running: false });
	const busy = useRef(false);
	const changed = () => {
		readAgain();
		review.tabs.changed(repository, worktree.path);
	};
	const run = async (offer: Extract<ReviewSendOffer, { ok: true }>, chosen: string | null) => {
		if (busy.current || chosen === null) return;
		busy.current = true;
		onRunning(true);
		setState({ outcome: null, running: true });
		const ended = await endOfSend(engine, sendRequest({ repository, worktree: worktree.path }, offer, chosen), changed);
		busy.current = false;
		onRunning(false);
		if ("session" in ended) return onSent(ended.session);
		setState({ outcome: ended.outcome, running: false });
	};
	return { ...state, run };
}

/** Why there is no message to send, while it is read or when there is none. */
function noMessage(offer: ReviewSendOffer | null): string {
	if (offer === null) return "Reading the review.";
	return offer.ok ? actSummary(0, true) : offer.message;
}

/** The sheet: where the review goes, and what goes there, before it goes. */
function SendSheet(props: SheetProps) {
	const { engine, repository, worktree, sessions, onClose } = props;
	const { offer, read } = useOffer(engine, { repository, worktree: worktree.path });
	const { outcome, running, run } = useSend(props, read);
	const [first] = useState(() => firstPlace(sessions, worktree.id));
	const [tapped, setTapped] = useState<string | null>(null);
	const sheet = { name: "send-decisions", title: "Send decisions", outcome, running, runLabel: "Send", runningLabel: "Sending…", commandLabel: "What Send does", onCancel: onClose };
	if (!offer?.ok || offer.message === null) return <ActionSheet key="none" {...sheet} notes={[]} command={[]} blocker={noMessage(offer)} onRun={() => {}} />;
	const { places, notes } = reviewPlaces(offer, sessions, worktree.id, first, tapped);
	return (
		<ActionSheet
			// Keyed by what it sends, so Send waits again before it takes a press for a message or command not seen yet.
			key={`${offer.digest} ${offer.newAgent.name} ${offer.newAgent.command}`}
			{...sheet}
			notes={notes}
			fields={<Places id="send-decisions-places" places={places} disabled={running} onTap={setTapped} />}
			command={reviewSteps(offer.message, offer.newAgent, places.chosen)}
			blocker={places.blocker}
			onRun={() => void run(offer, places.chosen)}
		/>
	);
}

/** The sheet, which the back gesture closes unless a send is under way. */
function useSheet() {
	const [open, setOpen] = useState(false);
	const running = useRef(false);
	const close = () => setOpen(false);
	useBackCloses(open, () => {
		if (running.current) return false;
		close();
		return true;
	});
	const onRunning = (now: boolean) => {
		running.current = now;
	};
	return { open, show: () => setOpen(true), close, onRunning };
}

export function SendReview(props: SendReviewProps) {
	const { tab, login, connected, clipboard } = props;
	const sheet = useSheet();
	const decisions = decisionsOf(tab, login);
	if (decisions === null) return null;
	// The desktop reads what Timber has saved, so a decision still on its way would be left out.
	const saving = Object.values(tab.pending).some(pending => pending.state === "saving");
	return (
		<footer className="report-send">
			<p className="report-footer-text">{decisions.summary}</p>
			<Copy message={decisions.message} clipboard={clipboard} />
			<button type="button" className="button-main" data-action="send-decisions" disabled={decisions.message === null || saving || !connected} onClick={sheet.show}>Send to agent…</button>
			{saving && <p className="report-command" role="status">A decision is still saving.</p>}
			{sheet.open && <SendSheet {...props} onClose={sheet.close} onRunning={sheet.onRunning} />}
		</footer>
	);
}
