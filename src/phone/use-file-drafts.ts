import { useState } from "react";
import type { CurrentDesktop } from "./current-desktop";
import { type FileDrafts, createFileDrafts, memoryDrafts } from "./file-drafts";
import type { PhonePlatform } from "./platform";
import { useKept } from "./use-kept";

/** A desktop's drafts, kept on this phone, and the demo's own, which are never saved. */
interface SavedAndDemo {
	saved: FileDrafts;
	demo: FileDrafts;
}

/**
 * The edits of files not saved yet (issue 823, see ./file-drafts.ts): kept on this phone for a real desktop, in memory
 * only in the demo, nowhere else, and cleared when the desktop is forgotten or the demo is left, as the recent files
 * are (./use-recent-files.ts).
 */
export function useFileDrafts(platform: PhonePlatform, desktop: CurrentDesktop, demoActive: boolean): FileDrafts {
	const [kept, setKept] = useState<SavedAndDemo>(() => ({ saved: createFileDrafts(platform.drafts), demo: createFileDrafts(memoryDrafts()) }));
	useKept(desktop, {
		forget: () => kept.saved.clear(),
		leaveDemo: () => setKept(now => ({ ...now, demo: createFileDrafts(memoryDrafts()) })),
	});
	return demoActive ? kept.demo : kept.saved;
}
