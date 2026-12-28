import { describe, expect, test } from "bun:test";
import { browserPath, openPhonePage } from "./support/browser";
import { disconnectFromSettings, onScreen, phone, savedDesktop, startBridge, usePhone, setUpPhonePage } from "./support/phone-page";
import { KEY, desktop, row, tapTab, press, back, tabShown, header, openAt, scrollTo, isAt } from "./support/phone-places";

/*
 * Issue 911: the phone app opened again when the place is gone, when a link or a reconnect has its own say, and after
 * the desktop is left. What it runs on: ./support/phone-places.ts.
 */

setUpPhonePage();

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

/** Every alert and note the page ever draws from here on. */
const CATCH_NOTES = `window.notesSeen = []; new MutationObserver(() => { for (const each of document.querySelectorAll("[role=alert], [role=tabpanel] > .note[role=status], .diff-notice [role=status], [data-file=notice] [role]")) window.notesSeen.push(each.textContent); }).observe(document, { subtree: true, childList: true })`;

describe.skipIf(browserPath === null)("the phone app opened again", () => {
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
