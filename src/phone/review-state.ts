/**
 * The phone's Review tab (issue 1520): the desktop's review state machine
 * (src/mainview/store/review-tabs.ts) with what a phone keeps beside it. One
 * lives for each desktop, above the screens, so a decision still being saved,
 * the round shown, and the sections opened are there after leaving the
 * worktree and coming back.
 *
 * Text typed and not saved is kept as a draft under its repository, worktree,
 * branch, and slug, so a lost connection or a reload keeps it. A round is not
 * part of the name: the same finding in the next round has the same draft.
 */
import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";
import { fitsOneMessage } from "../shared/phone/protocol";
import type { ReportDecision } from "../shared/review-artifact";
import { type ReviewTabs, type ReviewTabsState, createReviewTabs } from "../mainview/store/review-tabs";
import { DRAFT_KEEP_MS, type DraftStorage } from "./file-drafts";
import { NOT_CONNECTED, isWriteUnknown } from "./socket-engine";

/** The parts of the report that fold. */
export type ReviewFold = "details" | "score" | "questions" | "requirements" | "verification" | "evidence" | "followUps" | "dismissed";

/** Open until the person folds it: the questions wait for an answer. Every other part starts folded. */
const OPEN_AT_FIRST: readonly ReviewFold[] = ["questions"];

/** Why a note or an answer that does not fit one message is not sent. */
export const TEXT_TOO_LARGE = "This is too long for the phone to send whole, so nothing was saved. Shorten it, or write it on the desktop.";

export interface ReviewPhoneState extends ReviewTabsState {
	/** The login each repository's last decision named. */
	logins: Readonly<Record<string, string>>;
	/** The parts of a worktree's report that are open. */
	open: Readonly<Record<string, readonly ReviewFold[]>>;
}

export interface DraftPlace {
	repository: string;
	worktree: string;
	branch: string;
	slug: string;
}

export interface ReviewDrafts {
	read(place: DraftPlace): string | null;
	/** Keeps the text in place of the one before, or drops it when empty. False when the phone would not keep it. */
	keep(place: DraftPlace, text: string): boolean;
	clear(): void;
}

export interface PhoneReview {
	tabs: ReviewTabs;
	drafts: ReviewDrafts;
	subscribe(listener: () => void): () => void;
	snapshot(): ReviewPhoneState;
	/** Record a decision, unless it cannot be sent whole. Answers why not. */
	decide(worktreeId: string, decision: ReportDecision): string | null;
	toggle(worktreeId: string, fold: ReviewFold): void;
	/** A decision or a sync ran on the desktop or another phone. */
	heard(change: { repository: string; worktree: string; login: string | null }): void;
}

export const openFolds = (state: ReviewPhoneState, worktreeId: string): readonly ReviewFold[] => state.open[worktreeId] ?? OPEN_AT_FIRST;

const nameOf = ({ repository, worktree, branch, slug }: DraftPlace): string => JSON.stringify([repository, worktree, branch, slug]);

interface KeptText {
	text: string;
	at: number;
}

function parseKept(value: string | null): KeptText | null {
	try {
		const { text, at } = JSON.parse(value ?? "null") as Partial<Record<keyof KeptText, unknown>>;
		return typeof text === "string" && typeof at === "number" ? { text, at } : null;
	} catch {
		return null;
	}
}

/** The drafts over the phone's storage. What the storage refuses is held while the page is open. */
function reviewDrafts(storage: DraftStorage, now: () => number): ReviewDrafts {
	const refused = new Map<string, string>();
	for (const name of storage.names()) {
		const kept = parseKept(storage.get(name));
		if (kept === null || now() - kept.at > DRAFT_KEEP_MS) storage.remove(name);
	}
	return {
		read(place) {
			const name = nameOf(place);
			return refused.get(name) ?? parseKept(storage.get(name))?.text ?? null;
		},
		keep(place, text) {
			const name = nameOf(place);
			refused.delete(name);
			if (text === "") {
				storage.remove(name);
				return true;
			}
			if (storage.set(name, JSON.stringify({ text, at: now() } satisfies KeptText))) return true;
			storage.remove(name);
			refused.set(name, text);
			return false;
		},
		clear() {
			refused.clear();
			for (const name of storage.names()) storage.remove(name);
		},
	};
}

export interface PhoneReviewDeps {
	/** The engine the page holds now, or null while it holds none. */
	engine: () => PhoneEngine | null;
	drafts: DraftStorage;
	now?: () => number;
}

export function createPhoneReview({ engine, drafts, now = Date.now }: PhoneReviewDeps): PhoneReview {
	let state: ReviewPhoneState = { reviewTabs: {}, reviewUnsupported: false, reviewTextHeld: 0, selection: null, logins: {}, open: {} };
	const listeners = new Set<() => void>();
	const update = (patch: Partial<ReviewPhoneState>) => {
		state = { ...state, ...patch };
		for (const listener of listeners) listener();
	};
	const held = (): PhoneEngine => {
		const current = engine();
		if (current === null) throw new Error(NOT_CONNECTED);
		return current;
	};
	const rememberLogin = (repository: string, login: string) => {
		if (state.logins[repository] !== login) update({ logins: { ...state.logins, [repository]: login } });
	};
	const tabs = createReviewTabs({
		engine: {
			readReview: async request => held().readReview(request),
			decideReview: async request => held().decideReview(request),
			syncReview: async request => held().syncReview(request),
			readReviewRound: async request => held().readReviewRound(request),
			readReviewShot: async request => held().readReviewShot(request),
		},
		state: () => state,
		update,
		rememberLogin,
		// The phone has no toasts: the card and the sync bar say what failed, where it happened.
		showToast: () => {},
		isLost: error => isWriteUnknown(messageOf(error)),
		now,
	});
	return {
		tabs,
		drafts: reviewDrafts(drafts, now),
		subscribe(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		snapshot: () => state,
		decide(worktreeId, decision) {
			const tab = state.reviewTabs[worktreeId];
			if (tab && !fitsOneMessage({ repository: tab.repository, worktree: tab.path, decision })) return TEXT_TOO_LARGE;
			return tabs.decide(worktreeId, decision);
		},
		toggle(worktreeId, fold) {
			const before = openFolds(state, worktreeId);
			update({ open: { ...state.open, [worktreeId]: before.includes(fold) ? before.filter(each => each !== fold) : [...before, fold] } });
		},
		heard({ repository, worktree, login }) {
			if (login !== null) rememberLogin(repository, login);
			tabs.changed(repository, worktree);
		},
	};
}
