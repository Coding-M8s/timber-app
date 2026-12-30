import { useEffect, useState } from "react";
import type { CurrentDesktop } from "./current-desktop";
import { type DraftStorage, memoryDrafts } from "./file-drafts";
import type { PhonePlatform } from "./platform";
import { type PhoneReview, createPhoneReview } from "./review-state";
import { useKept } from "./use-kept";

/**
 * The Review tab's state and drafts for the current desktop (issue 1520, see ./review-state.ts): a real desktop's drafts
 * are kept on this phone, the demo's in memory only, and both go when the desktop is forgotten or replaced, or the demo
 * is left, as the file drafts do (./use-file-drafts.ts). It hears the decisions and syncs made elsewhere.
 */
export function usePhoneReview(platform: PhonePlatform, desktop: CurrentDesktop, demoActive: boolean): PhoneReview {
	const make = (drafts: DraftStorage) => createPhoneReview({ engine: () => desktop.engine(), drafts });
	const [kept, setKept] = useState(() => ({ saved: make(platform.reviewDrafts), demo: make(memoryDrafts()) }));
	const dropSaved = () => {
		kept.saved.drafts.clear();
		setKept(now => ({ ...now, saved: make(platform.reviewDrafts) }));
	};
	useKept(desktop, {
		forget: dropSaved,
		replaced: dropSaved,
		leaveDemo: () => setKept(now => ({ ...now, demo: make(memoryDrafts()) })),
	});
	const review = demoActive ? kept.demo : kept.saved;
	const engine = desktop.engine();
	useEffect(() => engine?.onReviewChanged(change => review.heard(change)), [engine, review]);
	return review;
}
