import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { git, realTimber } from "./timber";
import { onScreen, pairWith, phone, primary, repositories, root, startBridge } from "./phone-page";

/*
 * What the browser tests of the phone's Files tab share (issues 822 and 915): real worktrees of the sample repository
 * holding the files a test names, and the phone opened on one worktree's Files tab.
 */

let made = 0;

/** A new worktree of `sample` holding committed files, with `extra` files left untracked. */
export async function makeWorktree(files: Record<string, string | Buffer>, extra: Record<string, string | Buffer> = {}): Promise<string> {
	made += 1;
	const path = join(root, "sample-worktrees", `files-${made}`);
	git(primary, "worktree", "add", "-q", "-b", `files/${made}`, path);
	const put = (all: Record<string, string | Buffer>) => {
		for (const [name, content] of Object.entries(all)) {
			mkdirSync(dirname(join(path, name)), { recursive: true });
			writeFileSync(join(path, name), content);
		}
	};
	put(files);
	git(path, "add", ".");
	git(path, "commit", "-q", "-m", "files");
	put(extra);
	await repositories.list();
	return path;
}

/** The branch of the worktree `makeWorktree` made last. */
export const lastBranch = () => `files/${made}`;

/** Opens the phone on the Workspace list, and goes into the worktree, on its Sessions tab. */
export async function openWorktree(worktree: string, options: Parameters<typeof startBridge>[0] = {}) {
	const started = startBridge(options);
	await pairWith(started.link());
	await onScreen("workspace");
	await enterWorktree(worktree);
	return started;
}

/** From the Workspace list, into the worktree. */
export async function enterWorktree(worktree: string): Promise<void> {
	const row = `document.querySelector(${JSON.stringify(`button[data-path=${JSON.stringify(worktree)}]`)})`;
	await phone!.until(`Boolean(${row})`, "the worktree showed");
	await phone!.tap(`button[data-path=${JSON.stringify(worktree)}]`);
	await onScreen("worktree");
}

/** Opens the phone on the worktree's Files tab. */
export async function openFiles(worktree: string, options: Parameters<typeof startBridge>[0] = {}) {
	const started = await openWorktree(worktree, options);
	await phone!.tap(".tabs .tab:nth-child(3)");
	await phone!.until(`document.querySelector("[data-panel=files] button[data-tree-path]")`, "the tree was read");
	return started;
}

export const treeRows = () => phone!.evaluate<{ path: string; kind: string; ignored: boolean; expanded: string | null; left: number; height: number }[]>(
	`[...document.querySelectorAll("[data-panel=files] button[data-tree-path]")].map(row => ({
		path: row.dataset.treePath, kind: row.dataset.kind, ignored: row.dataset.ignored === "true", expanded: row.getAttribute("aria-expanded"),
		left: parseFloat(getComputedStyle(row).paddingLeft), height: row.getBoundingClientRect().height,
	}))`,
);
export const treePaths = async () => (await treeRows()).map(row => row.path);
/** The page never scrolls: its document is the window's height, and the pane is what scrolls. */
export const pageHeights = () => phone!.evaluate<[number, number]>(`[document.scrollingElement.scrollHeight, window.innerHeight]`);

/** Saves `base` as the base of the worktree's branch, as `timber base --set` does, and lists the repository again. */
export async function saveBase(branch: string, base: string): Promise<void> {
	const home = join(root, "home");
	const run = Bun.spawnSync([realTimber!, "base", "--set", base, branch], {
		cwd: primary, stdout: "pipe", stderr: "pipe",
		env: { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config"), XDG_STATE_HOME: join(home, ".local", "state"), GIT_CONFIG_GLOBAL: "", GIT_CONFIG_NOSYSTEM: "1" },
	});
	if (run.exitCode !== 0) throw new Error(`timber base failed: ${run.stderr.toString()}`);
	await repositories.reload(primary);
}
