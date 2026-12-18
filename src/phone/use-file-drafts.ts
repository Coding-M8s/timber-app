import { useCallback, useState } from "react";
import { type FileDrafts, createFileDrafts, memoryDrafts } from "./file-drafts";
import type { PhonePlatform } from "./platform";

/** A desktop's drafts, kept on this phone, and the demo's own, which are never saved. */
interface Kept {
	saved: FileDrafts;
	demo: FileDrafts;
}

/**
 * The edits of files not saved yet (issue 823, see ./file-drafts.ts): kept on this phone for a real desktop, in memory
 * only in the demo, nowhere else, and cleared when the desktop is forgotten (`forget`) or the demo is left
 * (`leaveDemo`), as the recent files are (./use-recent-files.ts).
 */
export function useFileDrafts(platform: PhonePlatform, demoActive: boolean) {
	const [kept, setKept] = useState<Kept>(() => ({ saved: createFileDrafts(platform.drafts), demo: createFileDrafts(memoryDrafts()) }));
	const forget = useCallback(() => kept.saved.clear(), [kept]);
	const leaveDemo = useCallback(() => setKept(now => ({ ...now, demo: createFileDrafts(memoryDrafts()) })), []);
	return { view: demoActive ? kept.demo : kept.saved, forget, leaveDemo };
}
