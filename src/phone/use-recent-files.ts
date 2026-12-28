import { useCallback, useMemo, useRef, useState } from "react";
import type { CurrentDesktop } from "./current-desktop";
import type { PhonePlatform } from "./platform";
import { useKept } from "./use-kept";
import { type RecentFiles, readRecentFiles, serializeRecentFiles, withRecentFile } from "../shared/recent-files";

/** What the worktree screen is given: the files remembered and a way to remember another. */
export interface RecentFilesView {
	files: RecentFiles;
	record: (worktree: string, path: string) => void;
}

/** The recent files a desktop's phone keeps, and the demo's own, which are never saved. */
interface SavedAndDemo {
	saved: RecentFiles;
	demo: RecentFiles;
}

/**
 * The files opened lately, by worktree (issue 915): saved on this phone for a real desktop, in memory only in the
 * demo, nowhere else, and cleared when the desktop is forgotten or the demo is left, as the current desktop says.
 */
export function useRecentFiles(platform: PhonePlatform, desktop: CurrentDesktop, demoActive: boolean): RecentFilesView {
	const [kept, setKept] = useState<SavedAndDemo>(() => ({ saved: readRecentFiles(platform.recentFiles.get()), demo: new Map() }));
	const now = useRef(kept);
	const inDemo = useRef(demoActive);
	inDemo.current = demoActive;
	const keep = useCallback((change: Partial<SavedAndDemo>) => {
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
	useKept(desktop, {
		forget() {
			platform.recentFiles.clear();
			keep({ saved: new Map() });
		},
		leaveDemo: () => keep({ demo: new Map() }),
	});
	return view;
}
