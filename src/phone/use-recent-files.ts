import { useCallback, useMemo, useRef, useState } from "react";
import type { PhonePlatform } from "./platform";
import { type RecentFiles, type RecentFilesView, readRecentFiles, serializeRecentFiles, withRecentFile } from "./recent-files";

/** The recent files a desktop's phone keeps, and the demo's own, which are never saved. */
interface Kept {
	saved: RecentFiles;
	demo: RecentFiles;
}

/**
 * The files opened lately, by worktree (issue 915): saved on this phone for a real desktop, in memory only in the
 * demo, nowhere else, and cleared when the desktop is forgotten (`forget`) or the demo is left (`leaveDemo`).
 */
export function useRecentFiles(platform: PhonePlatform, demoActive: boolean) {
	const [kept, setKept] = useState<Kept>(() => ({ saved: readRecentFiles(platform.recentFiles.get()), demo: new Map() }));
	const now = useRef(kept);
	const inDemo = useRef(demoActive);
	inDemo.current = demoActive;
	const keep = useCallback((change: Partial<Kept>) => {
		now.current = { ...now.current, ...change };
		setKept(now.current);
	}, []);
	const record = useCallback((worktree: string, path: string) => {
		if (inDemo.current) return keep({ demo: withRecentFile(now.current.demo, worktree, path) });
		const saved = withRecentFile(now.current.saved, worktree, path);
		keep({ saved });
		platform.recentFiles.set(serializeRecentFiles(saved));
	}, [keep, platform]);
	const view = useMemo<RecentFilesView>(() => ({ files: demoActive ? kept.demo : kept.saved, record }), [demoActive, kept, record]);
	const forget = useCallback(() => {
		platform.recentFiles.clear();
		keep({ saved: new Map() });
	}, [keep, platform]);
	const leaveDemo = useCallback(() => keep({ demo: new Map() }), [keep]);
	return { view, forget, leaveDemo };
}
