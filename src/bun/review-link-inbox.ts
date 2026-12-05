import { parseReviewLink } from "../shared/review-link";

/**
 * The review link the operating system handed the app (issue 676), kept
 * until the window takes it. Electrobun reports a clicked `timber://` link
 * as an "open-url" event, on macOS only, and may do so before the window
 * has loaded, as when the click started the app. So the link waits here, a
 * nudge goes to the window when it can hear one, and the window takes the
 * link when it hears it and once after its first listing.
 *
 * Only a link `parseReviewLink` reads is kept, the newest one; anything
 * else, such as a file Finder opened with the app, is dropped. Nothing is
 * logged: a link names a repository and a branch.
 */
export interface ReviewLinkInbox {
	/** A URL from the operating system. Returns whether it was kept. */
	receive(url: string): boolean;
	/** The waiting link, once, or null. */
	take(): string | null;
	/** Where nudges go, once the window's bridge exists. */
	connect(nudge: () => void): void;
}

export function createReviewLinkInbox(): ReviewLinkInbox {
	let waiting: string | null = null;
	let nudge: (() => void) | null = null;
	return {
		receive(url) {
			if (typeof url !== "string" || !parseReviewLink(url).ok) return false;
			waiting = url.trim();
			nudge?.();
			return true;
		},
		take() {
			const link = waiting;
			waiting = null;
			return link;
		},
		connect(next) {
			nudge = next;
			if (waiting !== null) next();
		},
	};
}
