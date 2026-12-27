import { describe, expect, test } from "bun:test";
import type { PhoneHandlers } from "../src/bun/phone-bridge";
import type { DiffLine, FileChange } from "../src/shared/file-changes";
import type { Repository } from "../src/shared/model";
import type { TerminalSession } from "../src/shared/terminal";
import { browserPath, openPhonePage } from "./support/browser";
import { otherReads } from "./support/phone";
import { disconnectFromSettings, onScreen, phone, savedDesktop, setUpPhonePage, startBridge, usePhone } from "./support/phone-page";

setUpPhonePage();

/*
 * The Goal of issue 911, on the page as it ships over the real bridge: closing the phone app, or the phone putting it
 * away, loses nothing of the place. The desktop's answers are made here, so a test can take a file or a session away.
 */

const KEY = "timber-phone-places";

/** A desktop with two worktrees, whose files, changes, and sessions a test may change. */
function desktop() {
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

/** Writes what still waits to be written, as the page does when the phone puts it away. */
const writeNow = () => phone!.evaluate(`void window.dispatchEvent(new Event("pagehide"))`);
/** Holds the page's look for a tapped notification until `window.letLook()`, and notes every screen that is ever drawn. */
const HOLD_LOOK = `(() => {
	const open = CacheStorage.prototype.open;
	const held = new Promise(done => { window.letLook = done; });
	CacheStorage.prototype.open = async function (...args) { await held; return open.apply(this, args); };
	window.screensSeen = [];
	new MutationObserver(() => { const name = document.querySelector("[data-screen]")?.dataset.screen; if (name && window.screensSeen.at(-1) !== name) window.screensSeen.push(name); }).observe(document, { subtree: true, childList: true });
})()`;
const saved = () => phone!.evaluate<string | null>(`localStorage.getItem("${KEY}")`);
const row = (worktree: string) => `button[data-path="/work/${worktree}"]`;
const TABS = { sessions: 1, changes: 2, files: 3 } as const;
const tapTab = (tab: keyof typeof TABS) => phone!.tap(`.tabs .tab:nth-child(${TABS[tab]})`);
/** Taps a row once it is there. */
async function press(selector: string) {
	await phone!.until(`document.querySelector(${JSON.stringify(selector)})`, `${selector} showed`);
	await phone!.tap(selector);
}
const back = () => phone!.tap(".header .back");
const tabShown = () => phone!.evaluate<string>(`document.querySelector(".tab[aria-selected=true]").textContent`);
const header = () => phone!.evaluate<string>(`document.querySelector("[data-screen] h1").textContent`);

/** Pairs, waits for the list, and goes into a worktree. */
async function openAt(worktree: string, before?: string) {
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
async function scrollTo(selector: string, top: number) {
	await phone!.until(`document.querySelector("${selector}")?.scrollHeight > ${top} + document.querySelector("${selector}")?.clientHeight && [...document.querySelectorAll(".pull")].every(strip => strip.offsetHeight === 0)`, "there was enough to scroll, and nothing was being read");
	await phone!.evaluate(`void (document.querySelector("${selector}").scrollTop = ${top})`);
	await phone!.until(`localStorage.getItem("${KEY}")?.includes('"top":${top}')`, "the place was written");
}
const isAt = (selector: string, top: number) => phone!.until(`Math.abs((document.querySelector("${selector}")?.scrollTop ?? -999) - ${top}) < 2`, `it was scrolled to ${top}`);
/** Every alert and note the page ever draws from here on. */
const CATCH_NOTES = `window.notesSeen = []; new MutationObserver(() => { for (const each of document.querySelectorAll("[role=alert], [role=tabpanel] > .note[role=status], .diff-notice [role=status], [data-file=notice] [role]")) window.notesSeen.push(each.textContent); }).observe(document, { subtree: true, childList: true })`;

describe.skipIf(browserPath === null)("the phone app opened again", () => {
	test("is on the file it was on, scrolled where it was, and Back goes to the list where that was", async () => {
		const { origin } = await openAt("two");
		await tapTab("files");
		await phone!.until(`document.querySelector("[data-tree-path=src]")`, "the tree was read");
		await press("[data-tree-path=src]");
		await phone!.until(`document.querySelector("[data-tree-path='src/inner.txt']")`, "the folder opened");
		await scrollTo("[data-panel=files] .scroller", 900);
		await press("[data-tree-path='file-25.txt']");
		await onScreen("file");
		await scrollTo("[data-file=text]", 3000);

		await phone!.open(`${origin}/`);
		await onScreen("file");
		expect(await header()).toBe("file-25.txt");
		await isAt("[data-file=text]", 3000);
		await back();
		await onScreen("worktree");
		expect(await tabShown()).toBe("Files");
		await phone!.until(`document.querySelector("[data-tree-path='src/inner.txt']")`, "the folder is still open");
		await isAt("[data-panel=files] .scroller", 900);
	});

	test("is on the file where it was, also when the file is read once more under the strip that says so", async () => {
		const { origin, state } = await openAt("two");
		await tapTab("files");
		await press("[data-tree-path='file-05.txt']");
		await onScreen("file");
		await scrollTo("[data-file=text]", 3000);

		// The file shows from the first read; the workspace's answer asks for a second, which ends only when told to.
		const second = Promise.withResolvers<void>();
		state.fileReads = 0;
		state.laterReads = second.promise;
		await phone!.open(`${origin}/`);
		await onScreen("file");
		await phone!.until(`document.querySelector("[data-file=text] .pull")?.offsetHeight > 0`, "the file showed, being read again");
		second.resolve();
		await phone!.until(`document.querySelector("[data-file=text] .pull")?.offsetHeight === 0`, "the second read ended");
		await isAt("[data-file=text]", 3000);
	});

	test("is on the Files list it was on, read again from nothing, with its folder open and where it was scrolled", async () => {
		const { origin } = await openAt("two");
		await tapTab("files");
		await press("[data-tree-path=src]");
		await phone!.until(`document.querySelector("[data-tree-path='src/inner.txt']")`, "the folder opened");
		await scrollTo("[data-panel=files] .scroller", 900);

		await phone!.open(`${origin}/`);
		await onScreen("worktree");
		expect(await tabShown()).toBe("Files");
		await phone!.until(`document.querySelector("[data-tree-path='src/inner.txt']")`, "the folder is still open");
		await isAt("[data-panel=files] .scroller", 900);
	});

	test("is on the diff it was on, at the same line, and on the Changes list at the same row though files came above it", async () => {
		const { origin, state } = await openAt("two");
		await tapTab("changes");
		// Far enough that the row tapped is all in view: a tap scrolls a row into view first, which would move the place.
		await scrollTo("[data-panel=changes]", 1250);
		await press("[data-file-path='changed-30.txt']");
		await onScreen("diff");
		await scrollTo(".diff-pane", 2000);

		await phone!.open(`${origin}/`);
		await onScreen("diff");
		expect(await header()).toBe("changed-30.txt");
		await isAt(".diff-pane", 2000);

		// Back to the list, then the app again: on the list now. Two files changed above the place meanwhile.
		await back();
		await isAt("[data-panel=changes]", 1250);
		const topOf = () => phone!.evaluate<number>(`Math.round(document.querySelector("[data-file-path='changed-30.txt']").getBoundingClientRect().top)`);
		const before = await topOf();
		await phone!.until(`JSON.parse(localStorage.getItem("${KEY}")).worktrees.at(-1)[1].showing === null`, "the place was written");
		state.changed = [{ ...state.changed[0]!, path: "added-1.txt" }, { ...state.changed[0]!, path: "added-2.txt" }, ...state.changed];
		await phone!.open(`${origin}/`);
		await phone!.until(`document.querySelector("[data-panel=changes]")?.scrollTop > 1250`, "the list moved down by the new rows");
		expect(Math.abs((await topOf()) - before)).toBeLessThan(2);
		expect(await tabShown()).toBe("Changes");
	});

	test("is on the session it was on; each worktree brings back its own last tab, session, and file", async () => {
		const { origin } = await openAt("one");
		await press("[data-session=b]");
		await onScreen("terminal");
		await phone!.until(`localStorage.getItem("${KEY}")?.includes('"showing":"session"')`, "the place was written");
		await phone!.open(`${origin}/`);
		await phone!.until(`document.querySelector("[data-screen=terminal][data-session=b]")`, "the session showed again");

		await back();
		await onScreen("worktree");
		await back();
		await onScreen("workspace");
		await phone!.tap(row("two"));
		await onScreen("worktree");
		expect(await tabShown()).toBe("Sessions");
		await tapTab("files");
		await press("[data-tree-path='file-03.txt']");
		await onScreen("file");
		await back();
		await onScreen("worktree");
		await back();
		await onScreen("workspace");

		await phone!.tap(row("one"));
		await phone!.until(`document.querySelector("[data-screen=terminal][data-session=b]")`, "the first worktree's session");
		await back();
		await onScreen("worktree");
		// What Back left is what the app opens on: the tabs, not the session under them.
		await phone!.until(`JSON.parse(localStorage.getItem("${KEY}")).worktrees.at(-1)[1].showing === null`, "the place was written");
		await phone!.open(`${origin}/`);
		await onScreen("worktree");
		expect(await tabShown()).toBe("Sessions");
		await back();
		await onScreen("workspace");
		await phone!.tap(row("two"));
		await onScreen("file");
		expect(await header()).toBe("file-03.txt");
	});

	test("falls back one step, saying nothing, when the file, the diff, the session, or the worktree is gone", async () => {
		const { origin, state } = await openAt("two");
		const again = async (written: string) => {
			await phone!.until(`localStorage.getItem("${KEY}")?.includes('"showing":"${written}"')`, "the place was written");
		};
		/** Opens the app again and catches every alert or note it shows. */
		const reopen = async () => {
			await phone!.open(`${origin}/`);
			await phone!.evaluate(CATCH_NOTES);
		};
		const said = () => phone!.evaluate<string[]>(`window.notesSeen`);

		await tapTab("files");
		await press("[data-tree-path=src]");
		await press("[data-tree-path='file-02.txt']");
		await onScreen("file");
		await again("file");
		state.files = state.files.filter(path => path !== "file-02.txt");
		state.folder = false;
		await reopen();
		await phone!.until(`document.querySelector("[data-tree-path='file-01.txt']")`, "the Files list");
		expect(await tabShown()).toBe("Files");
		expect(await said()).toEqual([]);

		await tapTab("changes");
		await press("[data-file-path='changed-02.txt']");
		await onScreen("diff");
		await again("diff");
		state.changed = state.changed.filter(each => each.path !== "changed-02.txt");
		await reopen();
		await phone!.until(`document.querySelector("[data-file-path='changed-01.txt']")`, "the Changes list");
		expect(await said()).toEqual([]);

		await tapTab("sessions");
		await press("[data-session=c]");
		await onScreen("terminal");
		await again("session");
		state.sessions = state.sessions.filter(session => session.id !== "c");
		await reopen();
		await onScreen("worktree");
		expect(await tabShown()).toBe("Sessions");
		expect(await said()).toEqual([]);

		state.worktrees = state.worktrees.slice(0, 1);
		await reopen();
		await phone!.until(`document.querySelector("[data-screen=workspace] ${row("one").replaceAll('"', "'")}")`, "Workspace showed");
		expect(await said()).toEqual([]);
		await phone!.until(`JSON.parse(localStorage.getItem("${KEY}")).open === null`, "Workspace is the place now");
	});

	test("a file this phone keeps an unsaved edit of opens to read with the edit offered, also once the file is gone, and the edit is untouched", async () => {
		const { origin, state } = await openAt("two");
		await tapTab("files");
		await press("[data-tree-path='file-03.txt']");
		await onScreen("file");
		await phone!.until(`localStorage.getItem("${KEY}")?.includes('"showing":"file"')`, "the place was written");
		// As the editor keeps it while the person types (issue 823).
		const draftKey = `timber-phone-draft:${JSON.stringify(["/work/one", "/work/two", "file-03.txt"])}`;
		const draft = JSON.stringify({ text: "kept", base: "not the file", crlf: false, at: Date.now() });
		await phone!.evaluate(`void localStorage.setItem(${JSON.stringify(draftKey)}, ${JSON.stringify(draft)})`);
		const offered = async () => {
			await phone!.open(`${origin}/`);
			await onScreen("file");
			await phone!.until(`document.querySelector("[data-label=draft]")`, "the edit was offered");
			expect(await header()).toBe("file-03.txt");
			expect(await phone!.evaluate(`document.querySelector(".cm-content") === null`)).toBe(true);
			expect(await phone!.evaluate(`localStorage.getItem(${JSON.stringify(draftKey)})`)).toBe(draft);
		};
		await offered();
		// Gone from the desktop: the screen stays, so the edit is not dropped unsaid.
		state.files = state.files.filter(path => path !== "file-03.txt");
		await offered();
		await onScreen("file");
	});

	test("a tapped notification and a pairing link win, and a cancelled pairing leaves the place", async () => {
		const { origin, link } = await openAt("two", HOLD_LOOK);
		await tapTab("files");
		await press("[data-tree-path='file-03.txt']");
		await onScreen("file");
		await phone!.until(`localStorage.getItem("${KEY}")?.includes('"showing":"file"')`, "the place was written");

		// As the service worker leaves a tapped notification's session for the page.
		await phone!.evaluate(`window.letLook(), caches.open("timber-push").then(cache => cache.put(new URL("./open-session", document.baseURI).href, new Response("a"))).then(() => true)`);
		await phone!.open(`${origin}/`);
		// The list is read before the page has looked for the tap: the file it was on still does not show, so it is never taken for seen.
		await phone!.until(`document.querySelector("[data-screen=workspace] button[data-worktree]")`, "the list was read");
		await phone!.evaluate(`void window.letLook()`);
		await phone!.until(`document.querySelector("[data-screen=terminal][data-session=a]")`, "the tapped session showed");
		expect(await phone!.evaluate<string[]>(`window.screensSeen`)).not.toContain("file");

		await phone!.open(link());
		await onScreen("confirm");
		await phone!.tap(".button-second");
		// A paired phone that cancels a link goes back to its desktop (issue 860): to the place it was on before the link.
		await phone!.until(`document.querySelector("[data-screen=terminal][data-session=a]")`, "back at the place before the link");
		await phone!.open(`${origin}/`);
		await phone!.evaluate(`void window.letLook()`);
		await phone!.until(`document.querySelector("[data-screen=terminal][data-session=a]")`, "the place before the link");
	});

	test("after a reconnect the screen stays at its place", async () => {
		const { bridge, port, pairing, handlers, state } = await openAt("two");
		await tapTab("files");
		await press("[data-tree-path='file-03.txt']");
		await onScreen("file");
		await scrollTo("[data-file=text]", 2500);
		const reads = state.fileReads;
		bridge.stop();
		await phone!.until(`document.querySelector("[data-connection]").textContent === "Not connected"`, "the page lost the desktop");
		startBridge({ handlers, port, pairing });
		await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		await phone!.until(`document.querySelector("[data-connection]").textContent === "Live"`, "the page connected again");
		// The file is read again after the reconnect, and stays where it was.
		for (let round = 0; round < 1000 && state.fileReads === reads; round += 1) await Bun.sleep(10);
		expect(state.fileReads).toBeGreaterThan(reads);
		expect(await header()).toBe("file-03.txt");
		await isAt("[data-file=text]", 2500);
	});

	test("the count of a worktree's sessions opens its Sessions over the remembered file, and the Workspace list is where it was scrolled", async () => {
		const made = desktop();
		made.state.addSession("c", "two");
		const [one, two] = made.state.worktrees;
		made.state.worktrees = [one!, ...Array.from({ length: 30 }, (_, index) => ({ ...one!, id: `more-${index}`, path: `/work/more-${index}`, canonicalPath: `/work/more-${index}`, branch: `more-${index}`, primary: false })), two!];
		const { link, origin } = startBridge({ handlers: made.handlers });
		usePhone(await openPhonePage(link()));
		await onScreen("confirm");
		await phone!.tap(".button-main");
		await press(row("two"));
		await onScreen("worktree");
		await tapTab("files");
		await press("[data-tree-path='file-03.txt']");
		await onScreen("file");
		await back();
		await onScreen("worktree");
		await back();
		await onScreen("workspace");
		await press("[data-sessions-of=two]");
		await onScreen("worktree");
		expect(await tabShown()).toBe("Sessions");
		await back();
		await onScreen("workspace");

		await scrollTo("[data-screen=workspace] .scroller", 400);
		await phone!.open(`${origin}/`);
		await isAt("[data-screen=workspace] .scroller", 400);
	});

	test("pairing with another desktop at the same address forgets the first one's places", async () => {
		const first = await openAt("two");
		await tapTab("files");
		await phone!.until(`localStorage.getItem("${KEY}")?.includes('"tab":"files"')`, "the place was written");
		first.bridge.stop();
		const other = startBridge({ handlers: first.handlers, port: first.port });
		await phone!.open(other.link());
		await onScreen("confirm");
		await phone!.tap(".button-main");
		await onScreen("workspace");
		await press(row("two"));
		await onScreen("worktree");
		expect(await tabShown()).toBe("Sessions");
	});

	test("the demo opens every worktree on Sessions as before, and saves nothing", async () => {
		const { origin } = startBridge({ handlers: desktop().handlers });
		usePhone(await openPhonePage(`${origin}/`));
		await onScreen("welcome");
		await phone!.tap(".button-second");
		await onScreen("workspace");
		for (const _visit of [1, 2]) {
			await press("button[data-worktree]");
			await onScreen("worktree");
			expect(await tabShown()).toBe("Sessions");
			await tapTab("files");
			await back();
			await onScreen("workspace");
		}
		await writeNow();
		expect(await saved()).toBeNull();
	});

	test("Disconnect forgets it, and so does Revoke while a screen is open", async () => {
		await openAt("two");
		await tapTab("files");
		await phone!.until(`localStorage.getItem("${KEY}")?.includes('"tab":"files"')`, "the place was written");
		await back();
		await disconnectFromSettings();
		await onScreen("welcome");
		await writeNow();
		expect([await saved(), await savedDesktop()]).toEqual([null, null]);
		await phone!.close();

		const second = await openAt("two");
		await tapTab("files");
		await press("[data-tree-path='file-03.txt']");
		await onScreen("file");
		await scrollTo("[data-file=text]", 2500);
		expect(second.bridge.revoke(second.pairing.list()[0]!.id)).toBe(true);
		await onScreen("welcome");
		await writeNow();
		expect(await saved()).toBeNull();
	});
});
