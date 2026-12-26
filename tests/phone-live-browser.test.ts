import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { type PhoneSwitch, createPhoneSwitch } from "../src/bun/phone-switch";
import type { PseudoTerminal, StartPseudoTerminal } from "../src/bun/pseudo-terminal";
import { type RecentListings, createRecentListings } from "../src/bun/recent-listings";
import { type RefreshPolicy, createRefreshPolicy } from "../src/bun/refresh-policy";
import { type RepositoryList, createRepositoryList } from "../src/bun/repository-list";
import { createRepositoryReader } from "../src/bun/repository-reader";
import { type RepositoryWatcher, createRepositoryWatcher } from "../src/bun/repository-watcher";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import type { Attention } from "../src/shared/attention";
import { createWatching } from "../src/bun/watching";
import { serializeSettings } from "../src/shared/settings";
import type { TerminalChange } from "../src/shared/terminal";
import { DEFAULT_TAGS, type SidebarTags } from "../src/shared/worktree-tags";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, git, isolatedEnvironment, makeRepository, realTimber } from "./support/timber";
import { quietSwitch, quietTable } from "./support/phone-page";

/*
 * Issue 452 end to end: the phone page as it ships, the real bridge on 127.0.0.1, and the main process's own chain
 * for changes, wired as src/bun/index.ts wires it: the repository watcher on a real temporary repository read by the
 * installed Timber, the refresh policy, attended through `watchedAttention` with the window hidden, and the terminal
 * sessions with a stand-in pseudo terminal whose output carries the programs' status reports (OSC 7501). Nothing on
 * the page is refreshed by hand: every change reaches it as the desktop's events.
 */

setDefaultTimeout(Math.max(REAL_TIMBER_TIMEOUT_MS, 90_000));

const projectRoot = resolve(import.meta.dirname, "..");
let root: string;
let pageFolder: string;
let primary: string;
let linked: string;
let detached: string;
let listings: RecentListings;
let repositories: RepositoryList;
let terminals: TerminalSessions;
let watcher: RepositoryWatcher | null = null;
let policy: RefreshPolicy | null = null;
/** The desktop's on and off switch, over the bridge of this test. */
let desktop: PhoneSwitch | null = null;
let phone: PhonePage | null = null;
/** What the fetcher was told of its visibility, in order. */
const fetcherVisible: boolean[] = [];
/** Where each session's program writes, by the order the sessions started. */
const outputs: ((text: string) => void)[] = [];
/** Where the sessions' changes go: the bridge, once it runs. */
let onTerminalChange: (change: TerminalChange) => void = () => {};

/** A pseudo terminal that runs nothing, ends when it is closed or killed, and lets the test write what its program prints. */
const standInTerminal: StartPseudoTerminal = options => {
	outputs.push(text => options.data(text));
	let ended: { exitCode: number | null; signal: string | null } | null = null;
	let end = () => {};
	const exited = new Promise<void>(done => {
		end = () => {
			ended ??= { exitCode: 0, signal: null };
			done();
		};
	});
	const terminal: PseudoTerminal = { pid: 0, ended: () => ended, exited, drained: exited, write: () => {}, resize: () => {}, close: () => end(), kill: () => end() };
	return terminal;
};

/** A status report as a program writes it. */
const report = (state: string) => `\x1b]7501;state=${state}\x1b\\`;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-live-")));
	pageFolder = join(root, "page");
	await build({ configFile: join(projectRoot, "vite.phone.config.ts"), logLevel: "silent", build: { outDir: pageFolder, emptyOutDir: true } });
	if (realTimber === null) return;

	// sample: main tracks origin/main; feat/x tracks origin/feat/x and is 1 ahead; and a detached worktree.
	const remote = join(root, "remote.git");
	git(root, "init", "-q", "--bare", "--initial-branch=main", remote);
	primary = makeRepository(root, "sample");
	git(primary, "remote", "add", "origin", remote);
	git(primary, "push", "-q", "-u", "origin", "main");
	linked = join(root, "sample-worktrees", "feat-x");
	detached = join(root, "sample-worktrees", "look");
	git(primary, "worktree", "add", "-q", "-b", "feat/x", linked);
	git(linked, "push", "-q", "-u", "origin", "feat/x");
	writeFileSync(join(linked, "one.txt"), "one\n");
	git(linked, "add", "one.txt");
	git(linked, "commit", "-q", "-m", "one");
	git(primary, "worktree", "add", "-q", "--detach", detached, "HEAD");

	const environment = isolatedEnvironment(root);
	const reader = createRepositoryReader(async () => ({ state: "ready", source: "path", path: realTimber!, version: "0.2.0" }), environment);
	mkdirSync(join(root, "config"));
	const settingsFile = join(root, "config", "settings.json");
	writeFileSync(settingsFile, serializeSettings({ repositories: [{ path: primary, commonDir: join(primary, ".git") }] }));
	listings = createRecentListings(reader);
	repositories = createRepositoryList({ settingsFile, pickFolder: async () => null, reader: listings, environment, warn: () => {} });
	terminals = createTerminalSessions({
		findRepository: path => repositories.find(path),
		findKnownRepository: path => repositories.findKnown(path),
		agents: async () => [{ name: "Prober", command: "bun" }],
		onOutput: () => {},
		onChange: change => onTerminalChange(change),
		environment: { ...process.env },
		startTerminal: standInTerminal,
		closeMilliseconds: 100,
	});
});

afterAll(async () => {
	await phone?.close();
	desktop?.stop();
	policy?.stop();
	watcher?.stop();
	terminals?.killAll();
	rmSync(root, { recursive: true, force: true });
});

/** The window, hidden the whole time: only a paired phone makes the desktop pass changes on. */
const hiddenWindow: Attention = { visible: false, focused: false, selected: null, session: null };

/** The tags the stand-in settings hold: feat-x is a Review worktree. */
const sidebarTags = (): SidebarTags => ({ worktrees: { [primary]: { [linked]: "review" } }, repositories: {}, groups: {}, arenas: {} });

/** The desktop as src/bun/index.ts wires it for a phone, with the window hidden. Answers a pairing link, as Settings, Phone shows it. */
async function startDesktop(): Promise<string> {
	policy = createRefreshPolicy({ announce: path => desktop?.bridge()?.send("repositoryChanged", { path }), readStamp: async () => null });
	// As `heard` in src/bun/index.ts: listings read before a change are not reused.
	watcher = createRepositoryWatcher({ onChange: path => (listings.forget(path), policy!.changed(path)) });
	watcher.sync(await repositories.watchTargets());
	// As src/bun/index.ts: the window reports itself hidden, and on each change of the bridge, whether any phone is connected.
	const watching = createWatching({ attend: next => policy!.attend(next), setVisible: visible => fetcherVisible.push(visible) });
	watching.window(hiddenWindow);
	onTerminalChange = change => desktop?.bridge()?.send("terminalChanged", change);
	const handlers = quietTable({
		shown: { list: () => repositories.list(), reload: path => repositories.reload(path) },
		repositories: { includes: path => repositories.includes(path) },
		terminals: { list: () => terminals.list() },
		sidebarTags: { list: async () => sidebarTags() },
		reads: { listTags: async () => [...DEFAULT_TAGS] },
	});
	mkdirSync(join(root, "store"));
	const pairing = createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Test desktop" });
	const watchPhones = (): void => watching.phone((made.bridge()?.connectedIds().size ?? 0) > 0);
	const made: PhoneSwitch = createPhoneSwitch({
		pairing,
		host: () => ({ ok: true, host: "127.0.0.1" }),
		start: host => startPhoneBridge({
			host,
			port: 0,
			pageFolder,
			handlers,
			log: () => {},
			pairing,
			onChange: watchPhones,
		}),
		onStop: watchPhones,
		...quietSwitch,
	});
	desktop = made;
	made.set(true);
	return made.bridge()!.newOffer().link;
}

/** A phone that has the badge API: it keeps what the page asks of it, as "clear" or "set N", in window.__badge. */
const BADGE_STUB = `window.__badge = [];
navigator.setAppBadge = async count => void window.__badge.push("set " + count);
navigator.clearAppBadge = async () => void window.__badge.push("clear");`;

const row = (path: string) => `button[data-path="${path}"]`;
/** A worktree's whole item: its row's button, the second line with the session marks, and the Push box beside them (issue 464). */
const item = (path: string) => `[data-worktree-path="${path}"]`;
const rowText = (path: string, part: string) => phone!.evaluate<string | null>(`document.querySelector(${JSON.stringify(`${item(path)} ${part}`)})?.textContent ?? null`);
/** The session marks of a worktree's item: each one's words and the state class of its outline. */
const marksOf = (path: string) => phone!.evaluate<{ words: string; status: string }[]>(`[...document.querySelectorAll(${JSON.stringify(`${item(path)} .row-agent-button`)})].map(button => ({ words: button.getAttribute("aria-label"), status: [...button.querySelector(".row-agent").classList].find(name => name.startsWith("status-")) }))`);
const markStatuses = async (path: string) => (await marksOf(path)).map(mark => mark.status);
const bannerText = () => phone!.evaluate<string | null>(`document.querySelector(".needs-you .needs-you-text")?.textContent ?? null`);
/** The computed color of an element, and of a theme variable, to compare. */
const colorOf = (selector: string) => phone!.evaluate<string>(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).color`);
const variableColor = (variable: string) => phone!.evaluate<string>(`(() => {
	const probe = document.createElement("span");
	probe.style.color = "var(${variable})";
	document.body.append(probe);
	const color = getComputedStyle(probe).color;
	probe.remove();
	return color;
})()`);

test.skipIf(realTimber === null)("runs in a browser where Timber is installed: Chrome is found", () => {
	expect(browserPath).not.toBeNull();
});

describe.skipIf(browserPath === null || realTimber === null)("the live phone workspace", () => {
	test("with the window hidden and a phone paired, statuses, a commit, and worktrees made and removed reach the phone without a refresh", async () => {
		const before = fingerprint(primary);
		const link = await startDesktop();
		// The icon's badge (issue 828) is a stub that records what the page asks of it.
		phone = await openPhonePage(link, { before: BADGE_STUB });
		// Confirm, then Pair, as a person does after scanning the code.
		await phone.until(`document.querySelector("[data-screen=confirm]")`, "the Confirm screen showed");
		await phone.tap(".button-main");
		await phone.until(`document.querySelector(${JSON.stringify(row(linked))})`, "the worktrees showed");
		// This phone's notifications are off, so once the sessions were read the page takes the badge off, and it never shows a number (issue 828).
		await phone.until(`window.__badge.length > 0`, "the page wrote the icon's badge");
		expect(await phone.evaluate<string[]>(`[...new Set(window.__badge)]`)).toEqual(["clear"]);
		// Hidden, the fetcher waited; the phone pairing lets it fetch in the background again.
		// A tab on an iPhone loads once more after pairing (issue 860), so it goes and comes back once.
		expect(fetcherVisible).toEqual([false, true, false, true]);

		// The Live badge and the tags: feat-x on Review in its color, the others on Work.
		expect(await phone.evaluate(`document.querySelector("[data-connection]").textContent`)).toBe("Live");
		expect(await phone.evaluate(`document.querySelector(${JSON.stringify(row(linked))}).dataset.tag`)).toBe("review");
		expect(await rowText(linked, ".row-name")).toBe("feat/x");
		expect(await phone.evaluate(`document.querySelector(${JSON.stringify(row(primary))}).dataset.tag`)).toBe("work");
		expect(await phone.evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(`${row(linked)} .stripe`)})).backgroundColor`)).toBe(await variableColor("--tag-2"));
		expect(await phone.evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(`${row(primary)} .stripe`)})).width`)).toBe("3px");
		// The push box shows the commit ahead, where the sidebar's does.
		expect(await rowText(linked, ".row-sync-button")).toBe("1");
		// No sessions, no marks, and nothing needs you.
		expect(await marksOf(linked)).toEqual([]);
		expect(await bannerText()).toBeNull();

		// Two agents start on the desktop: their rows say Running in the working color, at once.
		const open = async (worktree: string) => {
			const opened = await terminals.open({ repository: primary, worktree, cols: 80, rows: 24, agent: "Prober" });
			if (opened.outcome !== "opened") throw new Error(`not opened: ${opened.outcome}`);
			return { id: opened.session.id, name: opened.session.name, write: outputs.at(-1)! };
		};
		const first = await open(detached);
		const second = await open(primary);
		await phone.until(`document.querySelector(${JSON.stringify(`${item(primary)} .row-sessions`)}) && document.querySelector(${JSON.stringify(`${item(detached)} .row-sessions`)})`, "the new sessions showed");
		expect(await marksOf(primary)).toEqual([{ words: "Prober: Running", status: "status-unknown" }]);
		expect(await colorOf(`${item(detached)} .row-agent`)).toBe(await variableColor("--ahead"));

		// The second needs you, then the first, which started earlier: the banner names the second, which waited longest, and counts the first.
		second.write(report("blocked"));
		await phone.until(`document.querySelector(".needs-you")`, "the banner showed");
		expect(await bannerText()).toBe(`${second.name} in sample needs you`);
		first.write(report("blocked"));
		await phone.until(`document.querySelector(".needs-you-more")?.textContent === " +1 more"`, "the first was counted");
		expect(await bannerText()).toBe(`${second.name} in sample needs you +1 more`);
		expect(await phone.evaluate(`document.querySelector(".needs-you-open").textContent`)).toBe("Open");
		expect(await markStatuses(detached)).toEqual(["status-needs-you"]);
		expect(await colorOf(`${item(detached)} .row-agent`)).toBe(await variableColor("--behind"));
		expect(await colorOf(".needs-you-open")).toBe(await variableColor("--behind"));

		// The second goes back to work: the first is the only one; it goes back to work too, and then the second is done, and the banner goes.
		// Every change of the sessions writes the badge again, even to the same number.
		const writes = await phone.evaluate<number>(`window.__badge.length`);
		second.write(report("working"));
		await phone.until(`document.querySelector(".needs-you") && !document.querySelector(".needs-you-more")`, "only the first waited");
		await phone.until(`window.__badge.length > ${writes}`, "the badge was written again");
		expect(await phone.evaluate<string[]>(`[...new Set(window.__badge)]`)).toEqual(["clear"]);
		expect(await bannerText()).toBe(`${first.name} in look needs you`);
		first.write(report("working"));
		await phone.until(`!document.querySelector(".needs-you")`, "nothing waited");
		expect(await markStatuses(detached)).toEqual(["status-working"]);
		second.write(report("done"));
		expect(await bannerText()).toBeNull();
		await phone.until(`document.querySelector(${JSON.stringify(`${item(primary)} .row-agent.status-done`)})`, "done showed");
		expect(await colorOf(`${item(primary)} .row-agent`)).toBe(await variableColor("--untracked"));
		first.write(report("error"));
		await phone.until(`document.querySelector(${JSON.stringify(`${item(detached)} .row-agent.status-error`)})`, "the error showed");
		expect(await colorOf(`${item(detached)} .row-agent`)).toBe(await variableColor("--error"));
		second.write(report("idle"));
		await phone.until(`document.querySelector(${JSON.stringify(`${item(primary)} .row-agent.status-idle`)})`, "idle showed");
		expect(await colorOf(`${item(primary)} .row-agent`)).toBe(await variableColor("--text-3"));

		// A session's mark on its row opens that session's Terminal screen, and Back returns to its worktree.
		await phone.tap(`${item(primary)} .row-agent-button`);
		await phone.until(`document.querySelector("[data-screen=terminal]")`, "the mark opened the Terminal screen");
		expect(await phone.evaluate(`document.querySelector("[data-screen=terminal]").dataset.session`)).toBe(second.id);
		await phone.tap(`button[aria-label="Back to sample"]`);
		await phone.until(`document.querySelector("[data-screen=worktree]")`, "back on the worktree");
		await phone.tap(`button[aria-label="Back to Workspace"]`);
		await phone.until(`document.querySelector("[data-screen=workspace]")`, "back on Workspace after the Terminal");

		// Tapping the banner opens the worktree of the session that waited longest, whose line says its status.
		second.write(report("blocked"));
		await phone.until(`document.querySelector(".needs-you")`, "the banner came back");
		await phone.tap(".needs-you");
		await phone.until(`document.querySelector("[data-screen=worktree]")`, "the worktree opened");
		const main = (await repositories.list())[0]!.worktrees.find(each => each.primary)!;
		expect(await phone.evaluate(`document.querySelector("[data-screen=worktree]").dataset.worktree`)).toBe(main.id);
		expect(await phone.evaluate(`document.querySelector("h1").textContent`)).toBe("sample");
		expect(await phone.evaluate(`document.querySelector(${JSON.stringify(`[data-session="${second.id}"] .row-detail`)}).textContent`)).toBe("Needs you");
		expect(await colorOf(`[data-session="${second.id}"] .row-detail`)).toBe(await variableColor("--behind"));
		await phone.tap(`button[aria-label="Back to Workspace"]`);
		await phone.until(`document.querySelector("[data-screen=workspace]")`, "back on Workspace");

		// A commit in feat-x, with the window still hidden: the new count reaches the phone.
		writeFileSync(join(linked, "two.txt"), "two\n");
		git(linked, "add", "two.txt");
		git(linked, "commit", "-q", "-m", "two");
		await phone.until(`document.querySelector(${JSON.stringify(`${item(linked)} .row-sync-button`)})?.textContent === "2"`, "the commit reached the phone");

		// A worktree made on the desktop shows, and goes when it is removed.
		const made = join(root, "sample-worktrees", "feat-z");
		git(primary, "worktree", "add", "-q", "-b", "feat/z", made);
		await phone.until(`document.querySelector(${JSON.stringify(row(made))})`, "the new worktree reached the phone");
		git(primary, "worktree", "remove", made);
		await phone.until(`!document.querySelector(${JSON.stringify(row(made))})`, "the removed worktree left the phone");

		await terminals.close(first.id);
		await terminals.close(second.id);
		await phone.until(`!document.querySelector(".row-agent-button")`, "the closed sessions left");

		// The phone only reads: reading everything again, as after the phone was locked, changes no file or ref.
		const settled = fingerprint(primary);
		expect(settled).not.toEqual(before);
		await phone.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		await phone.until(`document.querySelector("[data-connection]").textContent === "Live"`, "still live");
		await Bun.sleep(1000);
		expect(fingerprint(primary)).toEqual(settled);

		// The phone goes: with the window still hidden, the fetcher waits again.
		await phone.close();
		phone = null;
		for (let round = 0; round < 100 && fetcherVisible.at(-1) !== false; round += 1) await Bun.sleep(20);
		expect(fetcherVisible.at(-1)).toBe(false);
	});
});
