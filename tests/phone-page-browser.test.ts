import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { otherReads } from "./support/phone";
import type { Repository } from "../src/shared/model";
import { REMOVED_REASON, STALE_REASON, USED_REASON } from "../src/phone/App";
import { NO_AGENT_FOUND } from "../src/phone/action-plan";
import { browserPath, openPhonePage } from "./support/browser";
import { fingerprint, git, realTimber } from "./support/timber";
import { EMPTY, confirmField, connectionShown, disconnectFromSettings, linked, onScreen, pairWith, phone, primary, reasonShown, repositories, root, savedDesktop, setUpPhonePage, shownRows, startBridge, terminals, usePhone } from "./support/phone-page";

/*
 * The Goal of issues 449 and 451, end to end: the phone page built as it ships, served by the real bridge on 127.0.0.1, over
 * the main process's own chain (the installed Timber reading a real temporary repository through the repository
 * list, and the terminal sessions with a stand-in pseudo terminal), opened in headless Chrome at a phone's size, with
 * touch, a phone's user agent, and no crypto.subtle or crypto.randomUUID. The page pairs from the offer link a real
 * pairing store makes, over the encrypted protocol. It never skips for want of Chrome: a
 * machine without one fails here. Only a machine without Timber skips it, as every test on a real repository does.
 *
 * This file pairs the phone. ./phone-connection-browser.test.ts keeps it connected,
 * ./phone-screens-browser.test.ts has Welcome's short code and look, the demo, the theme, and the agents' marks, and
 * ./phone-changes-browser.test.ts the Changes tab (split for CI time, issue 584).
 */

setUpPhonePage();

/*
 * Where the installed Timber is, as on the Linux runners, the Goal's test must run, not skip: Chrome must be found. The
 * Windows runner has neither, so there the tests that need a browser are skipped, as the other browser tests are.
 */
test.skipIf(realTimber === null)("runs in a browser where Timber is installed: Chrome is found", () => {
	expect(browserPath).not.toBeNull();
});

describe.skipIf(browserPath === null)("the phone page", () => {
	test.skipIf(realTimber === null)("pairs from the offer link at phone size, shows the workspace and a worktree's sessions as the desktop lists them, sends nothing in clear, and reads nothing it changes", async () => {
		const before = fingerprint(primary);
		const { bridge, pairing, origin, link } = startBridge();
		const offer = link();
		expect(offer.startsWith("http://127.0.0.1:")).toBe(true);
		usePhone(await openPhonePage(offer));

		// A phone, on a plain http page with no crypto.subtle and no crypto.randomUUID.
		expect(await phone!.evaluate(`[innerWidth, innerHeight, navigator.maxTouchPoints > 0, navigator.userAgent.includes("iPhone"), location.protocol]`))
			.toEqual([390, 844, true, true, "http:"]);
		expect(await phone!.evaluate(`[typeof crypto.subtle, typeof crypto.randomUUID, typeof crypto.getRandomValues]`)).toEqual(["undefined", "undefined", "function"]);

		// The link opens Confirm with no network and leaves the address bar clean: the desktop's name, address, and key.
		await onScreen("confirm");
		expect(await phone!.evaluate(`location.href`)).toBe(`${origin}/`);
		expect(await confirmField("desktop")).toBe("Test desktop");
		expect(await confirmField("address")).toBe(`127.0.0.1:${bridge.port}`);
		expect(await confirmField("key")).toBe(pairing.fingerprint());
		expect(await confirmField("key")).toMatch(/^[0-9A-HJKMNP-TV-Z]{4} · [0-9A-HJKMNP-TV-Z]{4} · [0-9A-HJKMNP-TV-Z]{4}$/);
		expect(await phone!.evaluate(`window.sentFrames.length`)).toBe(0);
		expect(bridge.connectedIds().size).toBe(0);
		expect(pairing.list()).toEqual([]);
		expect(await savedDesktop()).toBeNull();

		// Cancel goes back to Welcome, saves nothing, and the offer is still good.
		await phone!.tap(".button-second");
		await onScreen("welcome");
		expect(await savedDesktop()).toBeNull();
		expect(pairing.list()).toEqual([]);
		await phone!.open(offer);
		await onScreen("confirm");

		// Pair goes to Workspace, saved, with the badge Live.
		await phone!.tap(".button-main");
		await onScreen("workspace");
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the worktrees showed");
		expect(await connectionShown()).toBe("Live");
		const record = JSON.parse((await savedDesktop())!) as { origin: string; deviceToken: string; desktopName: string };
		expect(record).toMatchObject({ origin, desktopName: "Test desktop" });
		expect(pairing.list()).toHaveLength(1);
		expect(pairing.list()[0]!.name).toBe("iPhone");
		expect(bridge.connectedIds().size).toBe(1);

		// Nothing the page sent after the first frame is plain JSON with a method, and the hello holds no token in clear.
		const frames = await phone!.evaluate<string[]>(`window.sentFrames`);
		expect(frames.length).toBeGreaterThan(2);
		expect(frames[0]).not.toContain(record.deviceToken);
		expect(Object.keys(JSON.parse(frames[0]!)).sort()).toEqual(["box", "deviceId", "nonce", "phoneKey", "v"]);
		for (const frame of frames.slice(1)) {
			const value = JSON.parse(frame) as Record<string, unknown>;
			expect(Object.keys(value).sort()).toEqual(["b", "n"]);
			expect(frame).not.toContain("method");
			expect(frame).not.toContain("listRepositories");
		}

		// The same repositories and worktrees, in the same order, as listRepositories answers.
		const listed = await repositories.list();
		expect(listed.map(repository => repository.name)).toEqual(["sample"]);
		expect(await phone!.evaluate(`[...document.querySelectorAll(".repository-name")].map(label => label.textContent)`)).toEqual(["sample"]);
		const rows = await shownRows();
		expect(rows.map(row => row.id)).toEqual(listed[0]!.worktrees.map(worktree => worktree.id));
		const byName = Object.fromEntries(rows.map(row => [row.name, row]));
		expect(Object.keys(byName).sort()).toEqual(["detached at eda18d9".replace(/eda18d9/, listed[0]!.worktrees[2]!.head!.slice(0, 7)), "feat/x", "main"].sort());
		expect(byName.main).toMatchObject({ tag: "work", lead: "Primary checkout", ahead: "", behind: "" });
		// Ahead and behind at once: Git cannot push it, so the count stays a marker and no Push box shows.
		expect(byName["feat/x"]).toMatchObject({ lead: "Worktree", ahead: "2", behind: "1" });
		expect(await phone!.evaluate(`document.querySelectorAll(".row-sync-button").length`)).toBe(0);

		// A worktree's sessions are the ones listTerminals answers for it.
		const sessions = terminals.list();
		const featX = listed[0]!.worktrees.find(worktree => worktree.path === linked)!;
		await phone!.tap(`button[data-path="${featX.path}"]`);
		await onScreen("worktree");
		expect(await phone!.evaluate(`[document.querySelector("h1").textContent, document.querySelector(".worktree-title .row-detail").textContent]`)).toEqual(["feat-x", "sample · ↑2 ↓1"]);
		const shownSessions = await phone!.evaluate<{ id: string; name: string; kind: string }[]>(`[...document.querySelectorAll("[data-session]")].map(row => ({
			id: row.dataset.session, name: row.querySelector(".row-name").textContent, kind: row.querySelector(".row-detail").textContent,
		}))`);
		expect(shownSessions).toEqual(sessions.filter(session => session.worktree === featX.id).map(session => ({
			// An agent that reported nothing is Running, as on the desktop; a plain shell has no status and says Shell.
			id: session.id, name: session.name, kind: session.kind === "agent" ? "Running" : "Shell",
		})));
		expect(shownSessions.map(session => session.kind).sort()).toEqual(["Running", "Shell"]);
		expect(await phone!.evaluate(`[...document.querySelectorAll("[role=tab]")].map(tab => [tab.textContent, tab.disabled])`)).toEqual([["Sessions", false], ["Changes", false], ["Files", false], ["Pull request", false]]);
		// Each session row can be tapped and has a chevron (issue 450); the note that it could not is gone.
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-session]")].every(row => row.tagName === "BUTTON" && row.querySelector(".chevron"))`)).toBe(true);
		// The desktop here has no saved agent, so the start sheet's only note is the one that says none can start (issues 813, 950).
		expect(await phone!.evaluate(`document.querySelector(".note")`)).toBeNull();
		await phone!.tap("[data-start-session]");
		await phone!.until(`document.querySelector("[data-sheet=start] .note") !== null`, "the desktop answered which agents can start");
		expect(await phone!.evaluate(`[...document.querySelectorAll(".note")].map(note => [note.dataset.note, note.textContent])`)).toEqual([["no-agent", NO_AGENT_FOUND]]);
		await phone!.tap("[data-sheet=start] [data-action=cancel]");
		await phone!.until(`!document.querySelector("[data-sheet]")`, "the start sheet closed");

		await phone!.tap(`button[aria-label="Back to Workspace"]`);
		await onScreen("workspace");
		const main = listed[0]!.worktrees.find(worktree => worktree.primary)!;
		await phone!.tap(`button[data-path="${main.path}"]`);
		await onScreen("worktree");
		expect(await phone!.evaluate(`document.querySelectorAll("[data-session]").length`)).toBe(1);
		await phone!.tap(`button[aria-label="Back to Workspace"]`);
		await onScreen("workspace");

		// Reading leaves the repository's files and refs as they were.
		expect(fingerprint(primary)).toEqual(before);

		// Pull down to read the list again: a worktree made since shows.
		git(primary, "worktree", "add", "-q", "-b", "feat/y", join(root, "sample-worktrees", "feat-y"));
		await phone!.pullDown(".scroller", 300);
		await phone!.until(`[...document.querySelectorAll(".row-name")].some(name => name.textContent === "feat/y")`, "the new worktree showed after a pull");

		// Reloading the page connects again from the saved desktop, with no link.
		await phone!.open(`${origin}/`);
		await phone!.until(`document.querySelector("[data-screen=workspace] button[data-worktree]")`, "the worktrees showed after a reload");
		expect(await connectionShown()).toBe("Live");
		expect(pairing.list()).toHaveLength(1);

		// Disconnect forgets the desktop and goes back to Welcome, which shows no connection.
		await disconnectFromSettings();
		await onScreen("welcome");
		expect(await savedDesktop()).toBeNull();
		expect(await phone!.evaluate(`document.querySelector("[data-connection]")`)).toBeNull();
	});

	test("a phone removed on the desktop is told at once and forgets the desktop", async () => {
		const { bridge, pairing, link } = startBridge({ handlers: EMPTY });
		await pairWith(link());
		await onScreen("workspace");
		await phone!.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the workspace showed");
		const [id] = [...bridge.connectedIds()];
		expect(id).toBeDefined();
		expect(bridge.revoke(id!)).toBe(true);
		await onScreen("welcome");
		expect(await reasonShown()).toBe(REMOVED_REASON);
		expect(REMOVED_REASON).toBe("This phone was removed on the desktop.");
		expect(await savedDesktop()).toBeNull();
		expect(pairing.list()).toEqual([]);
	});

	test("a link that was used already says so in a fresh browser, and leaves the first phone paired", async () => {
		const { bridge, link } = startBridge({ handlers: EMPTY });
		const used = link();
		await pairWith(used);
		await onScreen("workspace");
		await phone!.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the workspace showed");
		const first = phone!;

		// A second phone, with no storage of the first one's, opens the same link.
		const second = await openPhonePage(used);
		try {
			usePhone(second);
			await onScreen("confirm");
			await second.tap(".button-main");
			await second.until(`document.querySelector("[data-screen=welcome]")`, "the Welcome screen showed");
			expect(await reasonShown()).toBe(USED_REASON);
			expect(await second.evaluate(`localStorage.getItem("timber-phone-desktop")`)).toBeNull();
			expect(bridge.connectedIds().size).toBe(1);
		} finally {
			usePhone(first);
			await second.close();
		}
	});

	test("with no saved desktop it shows Welcome, and a bad link, an unreachable desktop, and a refusal each say why", async () => {
		const { origin, link } = startBridge({ handlers: EMPTY });
		usePhone(await openPhonePage(`${origin}/`));
		await onScreen("welcome");
		expect(await phone!.evaluate(`[document.querySelector("h1").textContent, document.querySelector("input").placeholder]`))
			.toEqual(["Your worktrees and agents, on your phone", "XXXX-XXXX or https://…"]);
		expect(await phone!.evaluate(`document.querySelector("[data-connection]")`)).toBeNull();

		// A link cut short.
		await phone!.open(`${origin}/#short`);
		await onScreen("welcome");
		await phone!.until(`document.querySelector("#pairing-reason")`, "the reason showed");
		expect(await reasonShown()).not.toBeNull();
		expect(await phone!.evaluate(`location.hash`)).toBe("");

		// Pasted: something that is not a link.
		await phone!.tap("input");
		await phone!.type("pair me");
		await phone!.tap("button[type=submit]");
		await phone!.until(`document.querySelector("#pairing-reason")?.textContent.length > 0`, "the bad paste was refused");
		expect(await savedDesktop()).toBeNull();

		// A desktop that is not there: Confirm, then Pair says it cannot reach it, and nothing is forgotten.
		const gone = startBridge({ handlers: EMPTY });
		await phone!.open(gone.link());
		await onScreen("confirm");
		gone.bridge.stop();
		await phone!.tap(".button-main");
		await phone!.until(`document.querySelector(".field-error")?.textContent.startsWith("Could not reach Timber at 127.0.0.1:${gone.port}")`, "the unreachable desktop was named");

		// A pasted good link goes to Confirm, and pairs.
		await phone!.tap(".button-second");
		await onScreen("welcome");
		expect(await savedDesktop()).toBeNull();
		await phone!.tap("input");
		await phone!.type(link());
		await phone!.tap("button[type=submit]");
		await onScreen("confirm");
		await phone!.tap(".button-main");
		await onScreen("workspace");
		await phone!.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the empty workspace showed");
	});

	test("a repository that failed to list shows its reason in its place", async () => {
		const failed: Repository = { path: "/work/broken", name: "broken", available: true, failure: "timber ls failed: not a Timber repository", setup: "unknown", fallbackBase: null, worktrees: [] };
		const missing: Repository = { ...failed, path: "/work/missing", name: "missing", available: false, failure: null };
		const { link } = startBridge({ handlers: { listRepositories: async () => [failed, missing], listTerminals: async () => [], ...otherReads } });
		await pairWith(link());
		await phone!.until(`document.querySelectorAll("section[data-repository] .repository-problem").length === 2`, "both problems showed");
		expect(await phone!.evaluate(`[...document.querySelectorAll("section[data-repository] .repository-problem")].map(problem => problem.textContent)`))
			.toEqual(["timber ls failed: not a Timber repository", "The folder is missing, or Git no longer reads it as a repository."]);
	});

	test("a page of another build reloads itself once, and says so if it is still old", async () => {
		const { link, pairing } = startBridge({ build: "a-newer-desktop", handlers: EMPTY });
		await pairWith(link());
		await phone!.until(`document.querySelector("#pairing-reason")?.textContent === ${JSON.stringify(STALE_REASON)}`, "the page said it is old");
		expect(await phone!.evaluate(`performance.getEntriesByType("navigation")[0].type`)).toBe("reload");
		expect(await phone!.evaluate(`sessionStorage.getItem("timber-phone-reloaded-for")`)).toBe("a-newer-desktop");
		// The offer was not spent, and the saved desktop stays, as a stale page is not a refusal.
		expect(pairing.list()).toEqual([]);
		expect(await phone!.evaluate(`localStorage.getItem("timber-phone-pairing")`)).not.toBeNull();
	});

	test("a paired phone that opens another link and cancels goes back to its desktop, and a reload connects to it", async () => {
		const { bridge, link, origin } = startBridge({ handlers: EMPTY });
		await pairWith(link());
		await onScreen("workspace");
		await phone!.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the workspace showed");
		const saved = await savedDesktop();
		expect(saved).not.toBeNull();

		await phone!.open(link());
		await onScreen("confirm");
		await phone!.tap(".button-second");
		await onScreen("workspace");
		await phone!.until(`document.querySelector("[data-connection]").textContent === "Live"`, "Cancel connected the first desktop again");
		expect(await savedDesktop()).toBe(saved);

		await phone!.open(`${origin}/`);
		await onScreen("workspace");
		await phone!.until(`document.querySelector("[data-connection]").textContent === "Live"`, "the first desktop connected again");
		expect(bridge.connectedIds().size).toBe(1);
	});
});
