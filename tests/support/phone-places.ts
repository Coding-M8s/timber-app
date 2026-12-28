import { type PhoneHandlers } from "../../src/bun/phone-bridge";
import { type DiffLine, type FileChange } from "../../src/shared/file-changes";
import { type Repository } from "../../src/shared/model";
import { type TerminalSession } from "../../src/shared/terminal";
import { openPhonePage } from "./browser";
import { otherReads } from "./phone";
import { onScreen, phone, startBridge, usePhone } from "./phone-page";

/*
 * What the tests of the phone app's kept place share (issue 911): the page as it ships over the real bridge. The
 * desktop's answers are made here, so a test can take a file or a session away. The tests are two files
 * (phone-places and phone-places-return), so a change can run one part of them (issue 1507).
 */

export const KEY = "timber-phone-places";

/** A desktop with two worktrees, whose files, changes, and sessions a test may change. */
export function desktop() {
	const worktree = (name: string, primary: boolean) => ({
		id: name, path: `/work/${name}`, canonicalPath: `/work/${name}`, branch: name, head: "abc", primary, detached: false, locked: false, prunable: false, pathExists: true,
		changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	}) as Repository["worktrees"][number];
	const change = (path: string): FileChange => ({ area: "unstaged", kind: "modified", path, previousPath: null, added: 1, removed: 0, version: "1" });
	const state = {
		worktrees: [worktree("one", true), worktree("two", false)],
		sessions: [] as TerminalSession[],
		files: Array.from({ length: 60 }, (_, index) => `file-${String(index).padStart(2, "0")}.txt`),
		folder: true,
		fileReads: 0,
		/** Each read of a file after the first waits for this, when it is set. */
		laterReads: null as Promise<void> | null,
		changed: Array.from({ length: 60 }, (_, index) => change(`changed-${String(index).padStart(2, "0")}.txt`)),
		addSession(id: string, at: string) {
			state.sessions = [...state.sessions, { id, kind: "terminal", name: `zsh ${id}`, repository: "/work/one", worktree: at, path: `/work/${at}`, command: "", shell: "/usr/bin/zsh", state: { kind: "running" }, status: null, children: [] } as unknown as TerminalSession];
		},
	};
	const diffLines = Array.from({ length: 300 }, (_, index) => ({ kind: "context", text: `line ${index + 1}`, oldLine: index + 1, newLine: index + 1 }) as unknown as DiffLine);
	const handlers: PhoneHandlers = {
		...otherReads,
		listRepositories: async () => [{ path: "/work/one", name: "one", available: true, failure: null, setup: "unknown", fallbackBase: null, worktrees: state.worktrees }],
		listTerminals: async () => state.sessions,
		listWorktreeFolder: async ({ folder }) => folder === ""
			? { outcome: "listed", folder, more: 0, entries: [...(state.folder ? [{ name: "src", path: "src", kind: "folder", ignored: false } as const] : []), ...state.files.map(path => ({ name: path, path, kind: "file", ignored: false }) as const)] }
			: state.folder
				? { outcome: "listed", folder, more: 0, entries: [{ name: "inner.txt", path: "src/inner.txt", kind: "file", ignored: false }] }
				: { outcome: "missing", folder, message: "Nothing is at src." },
		readWorktreeFile: async ({ path }) => {
			state.fileReads += 1;
			if (state.fileReads > 1) await state.laterReads;
			return state.files.includes(path)
				? { outcome: "read", path, content: { kind: "text", text: Array.from({ length: 400 }, (_, line) => `${path} ${line + 1}`).join("\n") } as never }
				: { outcome: "missing", path, message: `${path} is gone.` };
		},
		readFileChanges: async () => ({ outcome: "read", files: state.changed, more: false, compared: "uncommitted", base: null as never, hasCommit: true, operation: null, detached: false }),
		readFileDiff: async ({ file }) => {
			const found = state.changed.find(each => each.path === file.path) ?? null;
			return { outcome: "read", file: found, diff: found === null ? { kind: "unchanged" } : { kind: "text", sections: [{ header: [], hunks: [{ header: "@@ -1,300 +1,300 @@", lines: diffLines }] }] } };
		},
	};
	return { state, handlers };
}

export const row = (worktree: string) => `button[data-path="/work/${worktree}"]`;
const TABS = { sessions: 1, changes: 2, files: 3 } as const;
export const tapTab = (tab: keyof typeof TABS) => phone!.tap(`.tabs .tab:nth-child(${TABS[tab]})`);

/** Taps a row once it is there. */
export async function press(selector: string) {
	await phone!.until(`document.querySelector(${JSON.stringify(selector)})`, `${selector} showed`);
	await phone!.tap(selector);
}

export const back = () => phone!.tap(".header .back");
export const tabShown = () => phone!.evaluate<string>(`document.querySelector(".tab[aria-selected=true]").textContent`);
export const header = () => phone!.evaluate<string>(`document.querySelector("[data-screen] h1").textContent`);

/** Pairs, waits for the list, and goes into a worktree. */
export async function openAt(worktree: string, before?: string) {
	const made = desktop();
	for (const [id, at] of [["a", "one"], ["b", "one"], ["c", "two"]] as const) made.state.addSession(id, at);
	const started = startBridge({ handlers: made.handlers });
	usePhone(await openPhonePage(started.link(), before === undefined ? {} : { before }));
	await onScreen("confirm");
	await phone!.tap(".button-main");
	await onScreen("workspace");
	await phone!.until(`document.querySelector('${row(worktree)}')`, "the worktrees showed");
	await phone!.tap(row(worktree));
	await onScreen("worktree");
	return { ...made, ...started };
}

/** Scroll by hand, as a finger would leave it, once no read's strip is above what scrolls (it moves the place when it goes), and wait until the place is written. */
export async function scrollTo(selector: string, top: number) {
	await phone!.until(`document.querySelector("${selector}")?.scrollHeight > ${top} + document.querySelector("${selector}")?.clientHeight && [...document.querySelectorAll(".pull")].every(strip => strip.offsetHeight === 0)`, "there was enough to scroll, and nothing was being read");
	await phone!.evaluate(`void (document.querySelector("${selector}").scrollTop = ${top})`);
	await phone!.until(`localStorage.getItem("${KEY}")?.includes('"top":${top}')`, "the place was written");
}

export const isAt = (selector: string, top: number) => phone!.until(`Math.abs((document.querySelector("${selector}")?.scrollTop ?? -999) - ${top}) < 2`, `it was scrolled to ${top}`);
