import nacl from "tweetnacl";
import type { IssueCreateRequest, IssueCreateResult } from "../shared/issue-create";
import { togglesOf } from "../shared/issue-lists";
import { messageOf } from "../shared/error-message";
import type { IssueTracker } from "../shared/model";
import { MAX_BODY_LENGTH, MAX_NAME_LENGTH } from "../shared/phone/action-params";
import type { PhoneEngine } from "../shared/phone/methods";
import { b64url } from "../shared/phone/secure-channel";
import type { IssueUpdateResult } from "../shared/bots";
import { describeCommentOutcome } from "../mainview/issue-details-format";
import { sprintNotSettable } from "../mainview/issue-fields-format";
import { describeNewIssue, describeNewIssueFailure, newIssueFields, newIssueRequest } from "../mainview/new-issue-format";
import type { BoardView } from "../mainview/store/issue-board";
import { type DetailsTarget, commentOutcome, showsListed } from "../mainview/store/issue-details";
import { fitsOneMessage } from "../shared/phone/protocol";
import type { PhoneIssueBoard } from "./issue-board";
import { ISSUES_TEXT, placeOnBoard } from "./issue-screen-format";
import { NOT_CONNECTED, NO_ANSWER_IN_TIME, isWriteUnknown } from "./socket-engine";

/**
 * Making an issue and commenting on one from the phone (issue 1166): what is
 * typed, whether it is being sent, and how it went. No React here. One for
 * each repository, kept as long as its board, so what was typed stays when a
 * sheet closes, a request fails, or the connection drops.
 *
 * Each press of a button is one attempt with an id of its own. When its
 * answer is lost, nothing is sent again: once there is a connection the
 * desktop is asked how that attempt went, and what is typed waits until then.
 */

/** Whether something typed is on its way: `waiting` is when its answer was lost, and the next connection says how it went. */
export type Sending = "no" | "sending" | "waiting";

export interface NewIssueDraft {
	title: string;
	body: string;
	sending: Sending;
	problem: string | null;
}

export interface CommentDraft {
	text: string;
	sending: Sending;
	/** How the last one went, until the text changes. */
	said: { text: string; failed: boolean } | null;
}

export interface IssueWritesState {
	issue: NewIssueDraft;
	/** The comments being written, by the issue's address. */
	comments: Readonly<Record<string, CommentDraft>>;
	/** The issue made last, for the line over the list, until the next one or an issue is opened. */
	made: { text: string; problem: boolean } | null;
}

export type WritesEngine = Pick<PhoneEngine, "createIssue" | "updateIssue" | "readIssueAttempt">;

export interface IssueWrites {
	getState: () => IssueWritesState;
	subscribe: (listener: () => void) => () => void;
	/** There is a connection: ask how what waits went. */
	resume: () => void;
	typeIssue: (change: Partial<Pick<NewIssueDraft, "title" | "body">>) => void;
	/** Make the issue typed. Answers whether it was made, also when that is known only after another connection. */
	create: (request: IssueCreateRequest & { tracker: IssueTracker }) => Promise<boolean>;
	forgetMade: () => void;
	typeComment: (url: string, text: string) => void;
	comment: (target: DetailsTarget) => Promise<void>;
}

export const WRITES_TEXT = {
	waiting: "The connection dropped before Timber answered. Once it is back, this says how it went. Nothing is sent twice.",
	lost: "Timber on the desktop has no record of it.",
	look: "Look in the tracker before trying again.",
	noTitle: "The issue needs a title.",
	tooLong: "This is too long to send from this device. Shorten it, or write it on the desktop.",
} as const;

const NOTHING_TYPED: NewIssueDraft = { title: "", body: "", sending: "no", problem: null };
export const NO_COMMENT: CommentDraft = { text: "", sending: "no", said: null };

/** Room in one message for what goes beside the text, such as the repository's path. */
const BESIDE = " ".repeat(2_000);
/** Whether the desktop takes a text this long, and it fits in one message, with its title when it has one. */
const fits = (text: string, title = "") => text.length <= MAX_BODY_LENGTH && title.length <= MAX_NAME_LENGTH && fitsOneMessage([text, title, BESIDE]);

/** The new issue as the toggles of the board make it: assigned to the person or in the sprint, so it shows on the board as it is, with a line for each. */
export function newIssueOf(view: BoardView, tracker: IssueTracker, { title, body }: Pick<NewIssueDraft, "title" | "body">): { request: IssueCreateRequest & { tracker: IssueTracker }; notes: string[] } {
	const toggles = view.list === null ? { sprint: false, assigned: false } : togglesOf(view.list);
	const sprint = view.good?.result.outcome === "found" ? view.good.result.sprint : null;
	const notSettable = toggles.sprint ? sprintNotSettable(sprint) : null;
	const inSprint = toggles.sprint && notSettable === null;
	const fields = { ...newIssueFields({ assignedToMe: toggles.assigned, inSprint }), title, body };
	const notes = [
		toggles.assigned ? "Assigned to you." : null,
		inSprint ? `Put in ${sprint?.name ?? "the current sprint"}.` : notSettable,
	].filter(note => note !== null);
	return { request: { ...newIssueRequest(tracker, fields), tracker }, notes };
}

/** Why Create issue is off, or null. */
export function newIssueBlocker(draft: NewIssueDraft, connected: boolean): string | null {
	if (draft.sending === "waiting") return WRITES_TEXT.waiting;
	if (!connected) return ISSUES_TEXT.notConnected;
	if (draft.title.trim() === "") return WRITES_TEXT.noTitle;
	return fits(draft.body, draft.title) ? null : WRITES_TEXT.tooLong;
}

/** Why Comment is off, in words, or null. A box with nothing in it needs none. */
export const commentBlocker = (draft: CommentDraft): string | null =>
	draft.sending === "waiting" ? WRITES_TEXT.waiting : fits(draft.text) ? null : WRITES_TEXT.tooLong;

/** Whether an error is that there was no connection to ask, or no answer to it: the next connection is asked again. */
const isNoAnswer = (message: string) => message === NOT_CONNECTED || message === NO_ANSWER_IN_TIME;

type Delivered<Result> = { ok: true; result: Result } | { ok: false; message: string };

export function createIssueWrites(repository: string, board: Pick<PhoneIssueBoard, "getState" | "readAgain" | "openIssue" | "pickColumn">, engine: () => WritesEngine | null, newAttempt = () => b64url(nacl.randomBytes(16))): IssueWrites {
	let state: IssueWritesState = { issue: NOTHING_TYPED, comments: {}, made: null };
	const listeners = new Set<() => void>();
	const set = (change: Partial<IssueWritesState>) => {
		state = { ...state, ...change };
		for (const listener of listeners) listener();
	};
	const setIssue = (change: Partial<NewIssueDraft>) => set({ issue: { ...state.issue, ...change } });
	const commentOf = (url: string) => state.comments[url] ?? NO_COMMENT;
	const setComment = (url: string, change: Partial<CommentDraft>) => set({ comments: { ...state.comments, [url]: { ...commentOf(url), ...change } } });
	const waiting = new Set<() => void>();
	const nextConnection = () => new Promise<void>(resolve => waiting.add(resolve));

	/** How an attempt went whose answer was lost, asked at once and then on each connection until one says. */
	async function askHowItWent(attempt: string): Promise<Delivered<unknown>> {
		for (;;) {
			// Taken before the question, so a connection made while it is asked is not missed.
			const next = nextConnection();
			try {
				const went = await (engine()?.readIssueAttempt(attempt) ?? Promise.reject(new Error(NOT_CONNECTED)));
				if (went.state === "ended") return { ok: true, result: went.result };
				return { ok: false, message: `${went.state === "failed" ? went.message : WRITES_TEXT.lost} ${WRITES_TEXT.look}` };
			} catch (error) {
				const message = messageOf(error);
				if (!isNoAnswer(message)) return { ok: false, message: `${message} ${WRITES_TEXT.look}` };
			}
			await next;
		}
	}

	/** Sends one write once, and answers how it went, however many connections that takes. */
	async function deliver<Result>(send: (to: WritesEngine, attempt: string) => Promise<Result>, onLost: () => void): Promise<Delivered<Result>> {
		const to = engine();
		if (to === null) return { ok: false, message: NOT_CONNECTED };
		const attempt = newAttempt();
		try {
			return { ok: true, result: await send(to, attempt) };
		} catch (error) {
			const message = messageOf(error);
			if (!isWriteUnknown(message)) return { ok: false, message };
		}
		onLost();
		return await askHowItWent(attempt) as Delivered<Result>;
	}

	/** The issue is there: what was typed is over, the board is read again, and the column that holds it shows. */
	async function made(result: Extract<IssueCreateResult, { outcome: "created" }>, request: IssueCreateRequest & { tracker: IssueTracker }): Promise<void> {
		const said = describeNewIssue(result, request.tracker, request);
		set({ issue: NOTHING_TYPED, made: { text: said.text, problem: said.problem } });
		await board.readAgain();
		const place = placeOnBoard(board.getState(), result.url);
		if (place !== null) board.pickColumn(place);
		else if (state.made?.text === said.text) set({ made: { text: `${said.text} ${ISSUES_TEXT.gone}`, problem: said.problem } });
	}

	return {
		getState: () => state,
		subscribe: listener => {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		resume: () => {
			const asked = [...waiting];
			waiting.clear();
			for (const go of asked) go();
		},
		typeIssue: change => setIssue({ ...change, problem: null }),
		async create(request) {
			if (state.issue.sending !== "no") return false;
			setIssue({ sending: "sending", problem: null });
			const sent = await deliver((to, attempt) => to.createIssue(repository, request, attempt), () => setIssue({ sending: "waiting" }));
			if (sent.ok && sent.result.outcome === "created") {
				// Not waited for: the sheet closes now, not when the board was read.
				void made(sent.result, request);
				return true;
			}
			setIssue({ sending: "no", problem: sent.ok ? describeNewIssueFailure(sent.result as Exclude<IssueCreateResult, { outcome: "created" }>, null) : sent.message });
			return false;
		},
		forgetMade: () => {
			if (state.made !== null) set({ made: null });
		},
		typeComment: (url, text) => setComment(url, { text, said: null }),
		async comment(target) {
			const { tracker, key, url } = target;
			const { text, sending } = commentOf(url);
			if (sending !== "no" || text.trim() === "") return;
			setComment(url, { sending: "sending", said: null });
			const sent: Delivered<IssueUpdateResult> = await deliver((to, attempt) => to.updateIssue(repository, key, { tracker, comment: text }, attempt), () => setComment(url, { sending: "waiting" }));
			const outcome = sent.ok ? commentOutcome(sent.result) : { outcome: "failed" as const, message: sent.message, unknown: false };
			const posted = outcome.outcome === "posted";
			setComment(url, { sending: "no", said: { text: describeCommentOutcome(outcome), failed: !posted }, ...posted ? { text: "" } : {} });
			// Read again whatever happened: one that failed may still be there.
			const open = board.getState().board.details;
			if (showsListed(open, target)) await board.openIssue(open.target);
		},
	};
}
