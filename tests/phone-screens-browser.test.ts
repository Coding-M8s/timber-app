import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { otherReads } from "./support/phone";
import type { Repository, Worktree } from "../src/shared/model";
import { AGENTS } from "../src/shared/agent-registry";
import type { TerminalSession } from "../src/shared/terminal";
import { NO_OFFER_REASON } from "../src/phone/app-parts";
import { USED_REASON } from "../src/phone/App";
import { BROWSER_EMPTY_NOTE } from "../src/phone/home-screen";
import { browserPath, openPhonePage } from "./support/browser";
import { EMPTY, confirmField, disconnectFromSettings, onScreen, openSettings, pairWith, phone, reasonShown, root, savedDesktop, setUpPhonePage, shownRows, startBridge, usePhone } from "./support/phone-page";

/*
 * The phone page as it ships, served by the real bridge and opened in headless Chrome at a phone's size: its
 * manifest and icons, Welcome's short code, https, Welcome's look and the demo, the theme, and the agents' marks.
 * Pairing and the connection are in ./phone-page-browser.test.ts, which also fails where Timber is installed and
 * Chrome is not (split from it for CI time, issue 584).
 */

setUpPhonePage();

/** A whole worktree: the rows are the desktop's, which read every field of it. */
const sampleWorktree: Worktree = {
	id: "w1", path: "/work/sample", canonicalPath: "/work/sample", branch: "main", head: "abc1234", primary: true, detached: false, locked: false, prunable: false, pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
};

describe.skipIf(browserPath === null)("the phone page's screens", () => {
	test("the built page links its manifest and icons, which are served with the right types and parse", async () => {
		const { origin } = startBridge({ handlers: EMPTY });
		const html = await (await fetch(`${origin}/`)).text();
		// The page links its manifest itself, since Safari reads it once and a paired iPhone's has the app's code in it (issue 860).
		expect(html).not.toContain('rel="manifest"');
		expect(html).toContain('<link rel="apple-touch-icon" href="./apple-touch-icon.png">');
		expect(html).toContain('<meta name="apple-mobile-web-app-capable" content="yes">');
		const manifestAnswer = await fetch(`${origin}/manifest.webmanifest`);
		expect(manifestAnswer.headers.get("content-type")).toStartWith("application/manifest+json");
		const manifest = await manifestAnswer.json() as { name: string; start_url: string; scope: string; display: string; icons: { src: string; sizes: string; type: string; purpose: string }[] };
		expect(manifest).toMatchObject({ name: "Timber", start_url: "./", scope: "./", display: "standalone" });
		expect(manifest.icons.map(icon => icon.purpose)).toEqual(["any", "any", "maskable"]);
		for (const icon of [...manifest.icons, { src: "apple-touch-icon.png", sizes: "180x180" }]) {
			const answer = await fetch(`${origin}/${icon.src}`);
			expect(answer.headers.get("content-type")).toBe("image/png");
			const bytes = new Uint8Array(await answer.arrayBuffer());
			expect([...bytes.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
			// The PNG's width and height sit in its first chunk, big-endian.
			const view = new DataView(bytes.buffer);
			expect(`${view.getUint32(16)}x${view.getUint32(20)}`).toBe(icon.sizes);
		}
	});

	test("Welcome takes the short code under the QR code: Confirm shows the desktop's fingerprint, Pair then pairs, and a wrong code is refused by the desktop", async () => {
		const { bridge, pairing, origin } = startBridge({ handlers: EMPTY });
		const { code } = bridge.newOffer();
		usePhone(await openPhonePage(`${origin}/`));
		await onScreen("welcome");
		expect(await phone!.evaluate(`document.querySelector("#pairing-link").placeholder`)).toBe("XXXX-XXXX or https://…");
		await phone!.tap("#pairing-link");
		await phone!.type(`${code.slice(0, 4).toLowerCase()} - ${code.slice(4)}`);
		await phone!.tap(".button-main");
		await onScreen("confirm");
		expect(await confirmField("key")).toBe(pairing.fingerprint());
		expect(await confirmField("address")).toBe(`127.0.0.1:${bridge.port}`);
		// Confirm first: nothing is paired or saved, and nothing was sent.
		expect(pairing.list()).toEqual([]);
		expect(await savedDesktop()).toBeNull();
		expect(await phone!.evaluate(`window.sentFrames.length`)).toBe(0);
		await phone!.tap(".button-main");
		await onScreen("workspace");
		expect(pairing.list()).toHaveLength(1);
		// A tab on an iPhone loads once more after pairing, so it connects twice (issue 860).
		await phone!.until(`document.querySelector("[data-connection]")?.textContent === "Live"`, "the page connected");
		await phone!.evaluate(`localStorage.clear()`);

		// A wrong code reaches Confirm too, and only the desktop's refusal after Pair says it was wrong. The first offer was used, so this is a new one.
		const fresh = bridge.newOffer().code;
		const wrong = fresh.startsWith("0") ? "1234-5678" : "0000-0000";
		await phone!.open(`${origin}/`);
		await onScreen("welcome");
		await phone!.tap("#pairing-link");
		await phone!.type(wrong);
		await phone!.tap(".button-main");
		await onScreen("confirm");
		await phone!.tap(".button-main");
		await phone!.until(`document.querySelector("#pairing-reason")`, "the refusal was named");
		expect(await reasonShown()).toBe(USED_REASON);
	});

	test("typing a code with no code on offer says so", async () => {
		const { origin } = startBridge({ handlers: EMPTY });
		usePhone(await openPhonePage(`${origin}/`));
		await onScreen("welcome");
		await phone!.tap("#pairing-link");
		await phone!.type("ABCD-EFGH");
		await phone!.tap(".button-main");
		await phone!.until(`document.querySelector("#pairing-reason")`, "the reason showed");
		expect(await reasonShown()).toBe(NO_OFFER_REASON);
	});

	test.skipIf(Bun.which("openssl") === null)("over https the page is a secure context and pairs from the https link, and plain http to the same name is not one", async () => {
		const certs = mkdtempSync(join(root, "tls-"));
		const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2", "-subj", "/CN=timber.test", "-addext", "subjectAltName=DNS:timber.test", "-keyout", join(certs, "key.pem"), "-out", join(certs, "cert.pem")]);
		expect(made.status).toBe(0);
		const { bridge, pairing, port } = startBridge({ handlers: EMPTY });
		const secured = bridge.secure({ host: "127.0.0.1", name: "timber.test", port: 0, cert: readFileSync(join(certs, "cert.pem"), "utf8"), key: readFileSync(join(certs, "key.pem"), "utf8") });
		expect(secured).toEqual({ ok: true });
		const secureAddress = bridge.secureAddress!;
		expect(secureAddress).toStartWith("timber.test:");
		const offer = bridge.newOffer();
		expect(offer.link).toStartWith(`https://${secureAddress}/#`);
		const flags = ["--ignore-certificate-errors", "--host-resolver-rules=MAP timber.test 127.0.0.1"];
		usePhone(await openPhonePage(offer.link, { flags }));
		await onScreen("confirm");
		expect(await phone!.evaluate(`[isSecureContext, location.protocol]`)).toEqual([true, "https:"]);
		expect(await confirmField("key")).toBe(pairing.fingerprint());
		await phone!.tap(".button-main");
		await onScreen("workspace");
		// A tab on an iPhone loads once more after pairing, so it connects twice (issue 860).
		await phone!.until(`document.querySelector("[data-connection]")?.textContent === "Live"`, "the page connected");
		expect(pairing.list()).toHaveLength(1);
		expect(JSON.parse((await savedDesktop())!).origin).toBe(`https://${secureAddress}`);

		// The same name over plain http is not a secure context: it is the https that makes it one.
		await phone!.open(`http://timber.test:${port}/`);
		expect(await phone!.evaluate(`[isSecureContext, location.protocol]`)).toEqual([false, "http:"]);
	});

	test("Welcome looks as the mock does, and the demo shows every screen on sample data without opening a socket or saving a desktop", async () => {
		const { origin, link } = startBridge({ handlers: EMPTY });
		const watchSockets = `window.__sockets = [];
			window.WebSocket = new Proxy(window.WebSocket, { construct(target, args) { window.__sockets.push(String(args[0])); return Reflect.construct(target, args); } });`;
		usePhone(await openPhonePage(`${origin}/`, { before: watchSockets }));
		await onScreen("welcome");

		// The texts, in order, and the sizes the issue gives.
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-screen=welcome] h1, [data-screen=welcome] p, [data-screen=welcome] label, [data-screen=welcome] button")].map(element => element.textContent)`)).toEqual([
			"Your worktrees and agents, on your phone",
			"Pair with Timber on your desktop to watch sessions, answer agents, and ship from anywhere.",
			BROWSER_EMPTY_NOTE,
			"To pair, open Settings, Phone on the desktop and scan its code with your phone's camera, or type the short code under it.",
			"Or type the code, or paste the link",
			"Connect",
			"Try the demo",
			"The demo runs on sample repositories. Nothing leaves the phone.",
		]);
		expect(await phone!.evaluate(`document.querySelector("[data-connection]")`)).toBeNull();
		const style = (selector: string) => phone!.evaluate<Record<string, string>>(`(() => {
			const computed = getComputedStyle(document.querySelector(${JSON.stringify(selector)}));
			return { width: computed.width, height: computed.height, radius: computed.borderTopLeftRadius, size: computed.fontSize, weight: computed.fontWeight, line: computed.lineHeight, color: computed.color, align: computed.textAlign };
		})()`);
		expect(await style(".welcome-logo")).toMatchObject({ width: "64px", height: "64px", radius: "16px" });
		expect(await style(".welcome-title")).toMatchObject({ size: "26px", weight: "600", line: "31.2px" });
		expect(await style(".welcome-lead")).toMatchObject({ size: "15px" });
		expect(await style(".welcome-note")).toMatchObject({ size: "12px", align: "center" });
		const colors = await phone!.evaluate<string[]>(`(() => {
			const probe = document.createElement("span");
			document.body.append(probe);
			const read = name => { probe.style.color = "var(" + name + ")"; return getComputedStyle(probe).color; };
			const answer = [read("--text-2"), read("--text-3")];
			probe.remove();
			return answer;
		})()`);
		expect((await style(".welcome-lead")).color).toBe(colors[0]!);
		expect((await style(".welcome-note")).color).toBe(colors[1]!);

		// Try the demo: Workspace on the sample repositories, an amber Demo badge, and no footer.
		const { browserSampleTags, sampleRepositories } = await import("../src/mainview/engine/mock");
		// The demo has the browser build's sample groups (issue 912): a repository in a group comes first, as in the sidebar.
		const grouped = (repository: { path: string }) => Object.hasOwn(browserSampleTags.membership, repository.path);
		const shownOrder = [...sampleRepositories.filter(grouped), ...sampleRepositories.filter(repository => !grouped(repository))];
		await phone!.tap(".button-second");
		await onScreen("workspace");
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
		expect(await phone!.evaluate(`[...document.querySelectorAll(".repository-name")].map(label => label.textContent)`)).toEqual(shownOrder.map(repository => repository.name));
		// The demo's sample arena (issue 920) adds three attempts, which the list draws under its header.
		const shown = (await shownRows()).map(row => row.id);
		expect(shown.filter(id => !id.includes("arena-retry-backoff"))).toEqual(shownOrder.flatMap(repository => repository.worktrees.map(worktree => worktree.id)));
		expect(shown.filter(id => id.includes("arena-retry-backoff"))).toHaveLength(3);
		const rows = Object.fromEntries((await shownRows()).map(row => [row.name, row]));
		expect(rows["feat/github-issue-lookup"]).toMatchObject({ ahead: "2", behind: "" });
		expect(rows["fix/macos-portability"]).toMatchObject({ ahead: "3", behind: "3" });
		expect(await phone!.evaluate(`[document.querySelector("[data-connection]").dataset.connection, document.querySelector("[data-connection]").textContent]`)).toEqual(["demo", "Demo"]);
		const behind = await phone!.evaluate<string>(`(() => {
			const probe = document.createElement("span");
			document.body.append(probe);
			probe.style.color = "var(--behind)";
			return getComputedStyle(probe).color;
		})()`);
		expect(await phone!.evaluate(`getComputedStyle(document.querySelector("[data-connection] .dot")).backgroundColor`)).toBe(behind);

		// A worktree with sessions, with the same badge, and back.
		const timber = sampleRepositories[0]!;
		const linkedWorktree = timber.worktrees.find(worktree => !worktree.primary)!;
		await phone!.tap(`button[data-path="${linkedWorktree.path}"]`);
		await onScreen("worktree");
		expect(await phone!.evaluate(`document.querySelector("[data-connection]").textContent`)).toBe("Demo");
		// The agent's row shows its status (issue 452) where a session with none shows its kind, as the shell does.
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-session] .row-name")].map(name => name.textContent)`)).toEqual(["Claude Code", "zsh"]);
		expect(await phone!.evaluate(`document.querySelectorAll("[data-session]")[1].querySelector(".row-detail").textContent`)).toBe("Shell");
		await phone!.tap(`button[aria-label="Back to Workspace"]`);
		await onScreen("workspace");

		// Pull to refresh reads the sample list again.
		await phone!.pullDown(".scroller", 300);
		await phone!.until(`document.querySelectorAll("button[data-worktree]").length === ${sampleRepositories.reduce((sum, repository) => sum + repository.worktrees.length, 0) + 3} && !document.querySelector(".pull").textContent`, "the list was read again");

		// Disconnect leaves the demo for Welcome, with nothing saved and no socket.
		await disconnectFromSettings();
		await onScreen("welcome");
		expect(await savedDesktop()).toBeNull();
		expect(await phone!.evaluate(`document.querySelector("#pairing-reason")`)).toBeNull();
		expect(await phone!.evaluate(`window.__sockets.length`)).toBe(0);

		// Positive control: the same page, given a real link and Pair on Confirm, does open one socket, and then it is not the demo.
		await phone!.tap("input");
		await phone!.type(link());
		await phone!.tap("button[type=submit]");
		await onScreen("confirm");
		expect(await phone!.evaluate(`window.__sockets.length`)).toBe(0);
		await phone!.tap(".button-main");
		await onScreen("workspace");
		await phone!.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the paired workspace showed");
		expect(await phone!.evaluate(`window.__sockets.length`)).toBe(1);
		expect(await phone!.evaluate(`document.querySelector("[data-connection]").textContent`)).toBe("Live");
	});

	/** The demo's Workspace, with its sample agents shown. */
	async function openDemo() {
		const { origin } = startBridge({ handlers: EMPTY });
		usePhone(await openPhonePage(`${origin}/`));
		await onScreen("welcome");
		await phone!.tap(".button-second");
		await onScreen("workspace");
		await phone!.until(`document.querySelector("[data-agents-summary]")`, "the summary showed");
	}
	const countsShown = () => phone!.evaluate<string>(`document.querySelector("[data-agents-summary] .agents-counts").textContent`);

	test("the demo shows the summary of its agents, a tap opens the session that needs you, and the page stays the window's height (issue 815)", async () => {
		await openDemo();
		expect(await countsShown()).toBe("1 needs you, 2 working, 2 done");
		// Each count is in its state's color, from the desktop's classes.
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-agents-summary] .agents-count")].map(count => [count.dataset.count, count.className])`)).toEqual([
			["needs-you", "agents-count status-needs-you"], ["working", "agents-count status-working"], ["done", "agents-count status-done"],
		]);
		// It is first in the list, above the banner, and the counts are a 44px button that says what a tap does.
		expect(await phone!.evaluate(`(() => {
			const children = [...document.querySelector(".workspace-list").children];
			const summary = children.findIndex(child => child.dataset.agentsSummary);
			const banner = children.findIndex(child => child.classList.contains("needs-you"));
			return summary > -1 && banner > summary && children.slice(0, summary).every(child => child.classList.contains("pull"));
		})()`)).toBe(true);
		const button = await phone!.evaluate<{ height: number; label: string; waiting: string }>(`(() => {
			const counts = document.querySelector("button.agents-counts");
			return { height: counts.getBoundingClientRect().height, label: counts.getAttribute("aria-label"), waiting: counts.dataset.openWaiting };
		})()`);
		expect(button.height).toBeGreaterThanOrEqual(44);
		expect(button.label).toContain("1 needs you, 2 working, 2 done");
		expect(button.label).toContain("which needs you");
		expect(await phone!.evaluate(`document.querySelector("button.needs-you").dataset.session`)).toBe(button.waiting);
		// The page does not scroll, and the list reaches the bottom of the screen.
		expect(await phone!.evaluate(`document.documentElement.scrollHeight === window.innerHeight`)).toBe(true);
		expect(await phone!.evaluate(`document.querySelector(".scroller").getBoundingClientRect().bottom === window.innerHeight`)).toBe(true);
		// At the narrowest phone width the line still fits the width.
		await phone!.resize(320);
		expect(await phone!.evaluate(`document.querySelector("[data-agents-summary]").scrollWidth <= document.querySelector("[data-agents-summary]").clientWidth + 1`)).toBe(true);
		await phone!.resize(390);
		await phone!.tap("button.agents-counts");
		await onScreen("terminal");
		expect(await phone!.evaluate(`document.querySelector("[data-screen=terminal]").dataset.session`)).toBe(button.waiting);
		expect(await phone!.evaluate(`document.documentElement.scrollHeight === window.innerHeight`)).toBe(true);
	});

	test("Mark all read in the demo reads every finished agent, and the done count goes (issue 815)", async () => {
		await openDemo();
		expect(await phone!.evaluate(`document.querySelector("[data-mark-all-read]").getBoundingClientRect().height`)).toBeGreaterThanOrEqual(44);
		await phone!.tap("[data-mark-all-read]");
		await phone!.until(`document.querySelector("[data-agents-summary] .agents-counts").textContent === "1 needs you, 2 working"`, "the done count went");
		// Nothing is left unread: the button goes with it, and the summary stays for the agents that run.
		expect(await phone!.evaluate(`document.querySelector("[data-mark-all-read]")`)).toBeNull();
		expect(await phone!.evaluate(`document.documentElement.scrollHeight === window.innerHeight`)).toBe(true);
	});

	test("Mark read on the Sessions tab reads that session, which then says Done, seen in the quiet color (issue 815)", async () => {
		await openDemo();
		const { sampleRepositories } = await import("../src/mainview/engine/mock");
		const api = sampleRepositories.find(repository => repository.name === "api-server")!;
		await phone!.tap(`button[data-path="${api.worktrees[0]!.path}"]`);
		await onScreen("worktree");
		await phone!.until(`document.querySelector("[data-mark-read]")`, "Mark read showed");
		// Beside the row's button, not inside it, and a 44px target.
		expect(await phone!.evaluate(`(() => {
			const mark = document.querySelector("[data-mark-read]");
			const row = document.querySelector("button[data-session]");
			return [row.contains(mark), mark.parentElement === row.parentElement, mark.getBoundingClientRect().height >= 44];
		})()`)).toEqual([false, true, true]);
		expect(await phone!.evaluate(`document.querySelector("button[data-session] .row-detail").textContent`)).toBe("Done");
		await phone!.tap("[data-mark-read]");
		await phone!.until(`!document.querySelector("[data-mark-read]") && document.querySelector("button[data-session] .row-detail").textContent === "Done, seen"`, "the row said it was read");
		expect(await phone!.evaluate(`document.querySelector("button[data-session] .row-detail").className`)).toContain("seen-status");
		expect(await phone!.evaluate(`document.documentElement.scrollHeight === window.innerHeight`)).toBe(true);
		await phone!.tap(`button[aria-label="Back to Workspace"]`);
		await onScreen("workspace");
		await phone!.until(`document.querySelector("[data-agents-summary] .agents-counts").textContent === "1 needs you, 2 working, 1 done"`, "the done count went down");
	});

	test("a link that arrives during the demo leaves it: Confirm, then no sample rows remain, and the desktop's list shows", async () => {
		const { link } = startBridge({ handlers: EMPTY });
		const offer = link();
		usePhone(await openPhonePage(`${new URL(offer).origin}/`));
		await onScreen("welcome");
		await phone!.tap(".button-second");
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
		await phone!.evaluate(`location.hash = ${JSON.stringify(new URL(offer).hash)}`);
		await onScreen("confirm");
		await phone!.tap(".button-main");
		await phone!.until(`document.querySelector("[data-connection]")?.textContent === "Live" && document.querySelector(".empty")?.textContent === "No repositories"`, "the link left the demo");
		expect(await phone!.evaluate(`document.querySelectorAll("button[data-worktree]").length`)).toBe(0);
		expect(await savedDesktop()).not.toBeNull();
	});

	test("a bad link that arrives while the demo loads does not end in the demo", async () => {
		const { origin } = startBridge({ handlers: EMPTY });
		usePhone(await openPhonePage(`${origin}/`));
		await onScreen("welcome");
		// The tap and the link in one task: the demo's chunk is still loading when the link arrives.
		await phone!.evaluate(`(() => { document.querySelector(".button-second").click(); location.hash = "#short"; })()`);
		await phone!.until(`document.querySelector("#pairing-reason")`, "the reason showed");
		const reason = await reasonShown();
		// Give a late demo start time to open over it; it must not.
		await new Promise(done => setTimeout(done, 800));
		expect(await reasonShown()).toBe(reason);
		expect(await phone!.evaluate(`document.querySelector("[data-screen=workspace]")`)).toBeNull();
		expect(await phone!.evaluate(`document.querySelector("[data-connection]")`)).toBeNull();
		expect(await savedDesktop()).toBeNull();
	});

	test("Disconnect in the demo keeps a saved desktop", async () => {
		const { origin } = startBridge({ handlers: EMPTY });
		usePhone(await openPhonePage(`${origin}/`));
		await onScreen("welcome");
		await phone!.tap(".button-second");
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
		await phone!.evaluate(`localStorage.setItem("timber-phone-desktop", "saved-desktop-for-the-test")`);
		await disconnectFromSettings();
		await onScreen("welcome");
		expect(await savedDesktop()).toBe("saved-desktop-for-the-test");
	});

	test("Timber Light: System follows the phone as it changes, the sun button steps through System, Light, and Dark, and the choice is remembered", async () => {
		const worktree = { ...sampleWorktree, sync: { kind: "tracking", upstream: "origin/main", remote: "origin", upstreamRef: "refs/remotes/origin/main", ahead: 1, behind: 2 } } as Worktree;
		const sample: Repository = { path: "/work/sample", name: "sample", available: true, failure: null, setup: "unknown", fallbackBase: null, worktrees: [worktree] };
		const { link, origin } = startBridge({ handlers: { listRepositories: async () => [sample], listTerminals: async () => [], ...otherReads } });
		await pairWith(link());
		await phone!.colorScheme("light");
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the worktree showed");
		const looks = () => phone!.evaluate<{ app: string; header: string; row: string; meta: string; label: string; scheme: string }>(`(() => {
			const header = document.querySelector(".header");
			return {
				app: getComputedStyle(document.body).backgroundColor,
				header: getComputedStyle(header).backgroundColor,
				row: getComputedStyle(document.querySelector(".row")).backgroundColor,
				meta: document.querySelector("meta[name=theme-color]").content,
				label: document.querySelector("button.appearance").getAttribute("aria-label"),
				scheme: getComputedStyle(document.documentElement).colorScheme,
			};
		})()`);
		const light = { app: "rgb(244, 244, 245)", header: "rgb(255, 255, 255)", row: "rgb(255, 255, 255)", meta: "#ffffff", scheme: "light" };
		const dark = { app: "rgb(14, 14, 16)", header: "rgb(14, 14, 16)", row: "rgb(14, 14, 16)", meta: "#0e0e10", scheme: "dark" };

		// System, the first time: the phone's setting, followed the moment it changes, with no reload.
		await phone!.evaluate(`window.notReloaded = true`);
		await phone!.until(`document.querySelector("meta[name=theme-color]").content === "#ffffff"`, "the page went light");
		expect(await looks()).toEqual({ ...light, label: "Theme: System" });
		await phone!.colorScheme("dark");
		await phone!.until(`document.querySelector("meta[name=theme-color]").content === "#0e0e10"`, "the page followed the phone to dark");
		expect(await looks()).toEqual({ ...dark, label: "Theme: System" });
		expect(await phone!.evaluate(`window.notReloaded`)).toBe(true);

		// The sun button: an 18px sun in a 44px button, in the header beside the gear and the connection, which keeps the header's height.
		expect(await phone!.evaluate(`(() => {
			const button = document.querySelector(".header button.appearance").getBoundingClientRect();
			const sun = document.querySelector("button.appearance svg").getBoundingClientRect();
			return [button.width, button.height, sun.width, sun.height, document.querySelector("button.appearance").nextElementSibling.dataset.open];
		})()`)).toEqual([44, 44, 18, 18, "settings"]);
		const headerHeight = await phone!.evaluate<number>(`document.querySelector(".header").getBoundingClientRect().height`);
		expect(await phone!.evaluate<number>(`(() => {
			const button = document.querySelector("button.appearance");
			button.style.display = "none";
			const height = document.querySelector(".header").getBoundingClientRect().height;
			button.style.display = "";
			return height;
		})()`)).toBe(headerHeight);

		// Light, under a dark phone, and remembered across a reload.
		await phone!.tap("button.appearance");
		await phone!.until(`document.querySelector("button.appearance").getAttribute("aria-label") === "Theme: Light"`, "Light was chosen");
		expect(await looks()).toEqual({ ...light, label: "Theme: Light" });
		expect(await phone!.evaluate(`localStorage.getItem("timber-phone-appearance")`)).toBe("light");
		await phone!.open(`${origin}/`);
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the workspace showed again");
		expect(await looks()).toEqual({ ...light, label: "Theme: Light" });

		// Dark, under a light phone.
		await phone!.colorScheme("light");
		await phone!.tap("button.appearance");
		await phone!.until(`document.querySelector("button.appearance").getAttribute("aria-label") === "Theme: Dark"`, "Dark was chosen");
		expect(await looks()).toEqual({ ...dark, label: "Theme: Dark" });
		await phone!.open(`${origin}/`);
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the workspace showed again");
		expect(await looks()).toEqual({ ...dark, label: "Theme: Dark" });

		// And back to System, which is the phone's light again.
		await phone!.tap("button.appearance");
		await phone!.until(`document.querySelector("button.appearance").getAttribute("aria-label") === "Theme: System"`, "System was chosen");
		expect(await looks()).toEqual({ ...light, label: "Theme: System" });
		expect(await phone!.evaluate(`localStorage.getItem("timber-phone-appearance")`)).toBe("system");

		// The other screens are in the same theme: the Worktree header and tabs on the surface too, and Welcome on bgApp.
		await phone!.tap("button[data-worktree]");
		await onScreen("worktree");
		expect(await phone!.evaluate(`[".header", ".tabs"].map(part => getComputedStyle(document.querySelector(part)).backgroundColor)`)).toEqual([light.header, light.header]);
		await phone!.tap(`button[aria-label="Back to Workspace"]`);
		await onScreen("workspace");
		await disconnectFromSettings();
		await onScreen("welcome");
		expect(await phone!.evaluate(`[getComputedStyle(document.querySelector(".welcome")).backgroundColor, getComputedStyle(document.querySelector("input")).backgroundColor, getComputedStyle(document.querySelector(".button-main")).color]`))
			.toEqual([light.app, "rgb(255, 255, 255)", "rgb(255, 255, 255)"]);
		// Welcome has no header, so the status bar takes its bgApp.
		await phone!.until(`document.querySelector("meta[name=theme-color]").content === "#f4f4f5"`, "the status bar took Welcome's color");
		// Confirm, with no header either: the card white over bgApp, and the status bar on bgApp.
		await phone!.open(link());
		await onScreen("confirm");
		expect(await phone!.evaluate(`[".confirm", ".confirm-card"].map(part => getComputedStyle(document.querySelector(part)).backgroundColor)`)).toEqual([light.app, "rgb(255, 255, 255)"]);
		expect(await phone!.evaluate(`document.querySelector("meta[name=theme-color]").content`)).toBe("#f4f4f5");
	});

	test("Notify this phone with the desktop's switch off: Workspace has no notification row and no footer, and Settings has the row with the reason and no switch", async () => {
		const { link } = startBridge({ handlers: { listRepositories: async () => [], listTerminals: async () => [], ...otherReads } });
		await pairWith(link());
		await onScreen("workspace");
		await phone!.until(`document.querySelector("[data-connection]").textContent === "Live"`, "the phone connected");
		// Give the desktop time to answer: no row ever shows on Workspace.
		await new Promise(resolve => setTimeout(resolve, 300));
		expect(await phone!.evaluate(`document.querySelector("[data-push]")`)).toBeNull();
		expect(await phone!.evaluate(`document.querySelector(".footer")`)).toBeNull();
		// The page does not scroll, and the scroller reaches the bottom of the screen.
		expect(await phone!.evaluate(`document.documentElement.scrollHeight === window.innerHeight`)).toBe(true);
		expect(await phone!.evaluate(`document.querySelector(".scroller").getBoundingClientRect().bottom === window.innerHeight`)).toBe(true);

		// On a 375px phone that is not connected, the widest the header gets, "Workspace" is still whole beside the sun and the gear.
		expect(await phone!.evaluate(`(() => {
			const screen = document.querySelector("[data-screen=workspace]");
			const status = document.querySelector(".header .status");
			const words = status.lastChild.textContent;
			screen.style.width = "375px";
			status.lastChild.textContent = "Not connected";
			const title = document.querySelector(".header h1");
			const whole = title.scrollWidth <= title.clientWidth;
			status.lastChild.textContent = words;
			screen.style.width = "";
			return whole;
		})()`)).toBe(true);
		// With no footer under it, the list ends clear of the home indicator: its padding grows by the phone's bottom safe area.
		expect(await phone!.evaluate(`(() => {
			document.documentElement.style.setProperty("--safe-bottom", "34px");
			const padding = getComputedStyle(document.querySelector(".scroller.workspace-list")).paddingBottom;
			document.documentElement.style.removeProperty("--safe-bottom");
			return padding;
		})()`)).toBe("42px");

		await openSettings();
		await phone!.until(`document.querySelector("[data-push=desktop-off]")`, "the row showed in Settings");
		expect(await phone!.evaluate(`(() => {
			const row = document.querySelector("[data-screen=settings] [data-push]");
			return [row.querySelector(".push-title").textContent, row.querySelector(".push-note").textContent, row.querySelector(".switch"), row.querySelectorAll("button").length];
		})()`)).toEqual(["Notify this phone", "Turn on a Notify phones setting in Settings, Phone on the desktop.", null, 0]);
		// Settings scrolls inside itself: the page stays the window's height, and its rows reach the bottom of the screen.
		expect(await phone!.evaluate(`document.documentElement.scrollHeight === window.innerHeight`)).toBe(true);
		expect(await phone!.evaluate(`document.querySelector("[data-screen=settings] .scroller").getBoundingClientRect().bottom === window.innerHeight`)).toBe(true);
		expect(await phone!.evaluate(`getComputedStyle(document.querySelector("[data-screen=settings] .scroller")).position`)).toBe("relative");
		expect(await phone!.evaluate(`document.querySelector("[data-action=disconnect]").closest(".push-row").querySelector(".push-title").textContent`)).toBe("Disconnect this phone from the desktop");
		await phone!.tap("button.back");
		await onScreen("workspace");
		expect(await phone!.evaluate(`document.querySelector("[data-push]")`)).toBeNull();
	});

	test("the Settings button is a 44px gear beside the sun that keeps the header's height, and Settings holds Disconnect with a Back to Workspace", async () => {
		const { link } = startBridge({ handlers: EMPTY });
		await pairWith(link());
		await onScreen("workspace");
		// A tab on an iPhone loads once more after pairing, so it connects twice (issue 860).
		await phone!.until(`document.querySelector("[data-connection]")?.textContent === "Live"`, "the page connected");
		expect(await phone!.evaluate(`(() => {
			const button = document.querySelector(".header button.settings-open");
			const box = button.getBoundingClientRect();
			const gear = button.querySelector("svg").getBoundingClientRect();
			return [box.width, box.height, gear.width, gear.height, button.getAttribute("aria-label"), button.previousElementSibling.classList.contains("appearance"), button.nextElementSibling.dataset.connection];
		})()`)).toEqual([44, 44, 18, 18, "Settings", true, "connected"]);
		const headerHeight = await phone!.evaluate<number>(`document.querySelector(".header").getBoundingClientRect().height`);
		expect(await phone!.evaluate<number>(`(() => {
			const button = document.querySelector("button.settings-open");
			button.style.display = "none";
			const height = document.querySelector(".header").getBoundingClientRect().height;
			button.style.display = "";
			return height;
		})()`)).toBe(headerHeight);
		await openSettings();
		expect(await phone!.evaluate(`[document.querySelector("h1").textContent, document.querySelector("[data-action=disconnect]").textContent, document.querySelector("[data-action=disconnect]").getBoundingClientRect().height]`)).toEqual(["Settings", "Disconnect", 36]);
		await phone!.tap("button.back");
		await onScreen("workspace");
	});

	test("a repository folds by its name or its arrow, stays folded across a reload and a reconnect, and Disconnect forgets it while the theme stays", async () => {
		const repositoryNamed = (name: string): Repository => ({ path: `/work/${name}`, name, available: true, failure: null, setup: "unknown", fallbackBase: null, worktrees: [{ ...sampleWorktree, id: name, path: `/work/${name}`, canonicalPath: `/work/${name}` }] });
		const repositories = [repositoryNamed("api-server"), repositoryNamed("timber")];
		const waiting = { id: "s1", kind: "agent", name: "Claude Code", repository: "/work/api-server", worktree: "api-server", path: "/work/api-server", command: "", shell: "/usr/bin/claude", state: { kind: "running" }, status: { state: "needs-you", kind: null, progress: null, app: null, title: null, message: null }, children: [] } as unknown as TerminalSession;
		const handlers = { listRepositories: async () => repositories, listTerminals: async () => [waiting], ...otherReads, fetchStatuses: async () => [{ repository: "/work/api-server", fetching: false, lastFetched: null, failure: { kind: "offline" as const, message: "no network", at: Date.now() } }] };
		const first = startBridge({ handlers });
		await pairWith(first.link());
		await onScreen("workspace");
		const section = (name: string) => `section[data-repository='/work/${name}']`;
		const rows = (name: string) => phone!.evaluate<number>(`document.querySelectorAll(${JSON.stringify(`${section(name)} [data-worktree-path]`)}).length`);
		const expanded = (name: string) => phone!.evaluate<string | null>(`document.querySelector(${JSON.stringify(`${section(name)} .repository-fold`)}).getAttribute("aria-expanded")`);
		const saved = () => phone!.evaluate<string | null>(`localStorage.getItem("timber-phone-folded")`);
		await phone!.until(`document.querySelector("${section("timber")} [data-worktree-path]")`, "both repositories listed");
		// A repository new to the phone starts open, and nothing is saved.
		expect([await rows("api-server"), await rows("timber"), await expanded("api-server")]).toEqual([1, 1, "true"]);
		expect(await saved()).toBeNull();

		// The header is 44px tall, open or folded, and the fold button 44px.
		const heights = () => phone!.evaluate<number[]>(`[...document.querySelectorAll(".repository-head")].map(head => head.getBoundingClientRect().height)`);
		expect(await heights()).toEqual([44, 44]);

		// A tap on the name folds it; the other repository stays open; what is saved is that path alone.
		await phone!.tap(`${section("api-server")} .repository-name`);
		await phone!.until(`document.querySelector("${section("api-server")} .repository-fold").getAttribute("aria-expanded") === "false"`, "the repository folded");
		expect([await rows("api-server"), await rows("timber")]).toEqual([0, 1]);
		expect(await saved()).toBe(JSON.stringify(["/work/api-server"]));
		expect(await heights()).toEqual([44, 44]);
		// An agent that needs you is still said by the folded header, in the status color.
		expect(await phone!.evaluate(`document.querySelector("${section("api-server")} .group-status").textContent`)).toBe("1 needs you");
		// (Straight after the tap the finger may still count as down, which draws it in the text color.)
		await phone!.until(`getComputedStyle(document.querySelector("${section("api-server")} .group-status")).color === getComputedStyle(document.querySelector(".needs-you-dot")).backgroundColor`, "the summary took the needs-you color");
		// Fold and + are separate buttons: the + still opens New worktree, and Back returns with the fold kept.
		await phone!.tap(`[data-new-worktree='/work/api-server']`);
		await onScreen("new-worktree");
		await phone!.tap("button[aria-label=Back]");
		await onScreen("workspace");
		expect(await expanded("api-server")).toBe("false");

		// Folded stays folded after a reload, and after a reconnect.
		await phone!.open(`${first.origin}/`);
		await phone!.until(`document.querySelector("${section("timber")} [data-worktree-path]")`, "the workspace showed again");
		expect([await expanded("api-server"), await rows("api-server"), await rows("timber")]).toEqual(["false", 0, 1]);
		first.bridge.stop();
		await phone!.until(`document.querySelector("[data-connection]").textContent !== "Live"`, "the page lost the desktop");
		startBridge({ handlers, port: first.port, pairing: first.pairing });
		await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		await phone!.until(`document.querySelector("[data-connection]").textContent === "Live"`, "the page reconnected");
		expect([await expanded("api-server"), await rows("api-server"), await rows("timber")]).toEqual(["false", 0, 1]);

		// The arrow opens it again, and the saved value follows.
		await phone!.tap(`${section("api-server")} .repository-fold .chevron`);
		await phone!.until(`document.querySelector("${section("api-server")} .repository-fold").getAttribute("aria-expanded") === "true"`, "the repository opened");
		expect(await rows("api-server")).toBe(1);
		expect(await saved()).toBe("[]");
		expect(await phone!.evaluate(`document.querySelector("${section("api-server")} .group-status")`)).toBeNull();

		// A narrow phone: a folded header with a summary drops "fetch failed" and the pull request words so a short name stays whole.
		await phone!.tap(`${section("api-server")} .repository-fold`);
		await phone!.until(`document.querySelector("${section("api-server")} .group-status")`, "folded again");
		const name = () => phone!.evaluate<{ shown: number; whole: boolean }>(`(() => { const name = document.querySelector("${section("api-server")} .repository-name"); return { shown: name.clientWidth, whole: name.scrollWidth <= name.clientWidth }; })()`);
		const failedWord = () => phone!.evaluate<string>(`getComputedStyle(document.querySelector("${section("api-server")} .fetch-failed")).display`);
		for (const width of [320, 360]) {
			await phone!.resize(width);
			await phone!.until(`window.innerWidth === ${width}`, `the page was ${width}px wide`);
			expect(await name()).toMatchObject({ whole: true });
			expect(await failedWord()).toBe("none");
			expect(await heights()).toEqual([44, 44]);
		}
		// The word stays on a roomy phone, where the name still fits whole beside it, and in an open header, which has no summary.
		await phone!.resize(480);
		await phone!.until(`window.innerWidth === 480`, "the page was 480px wide");
		expect(await failedWord()).toBe("block");
		expect(await name()).toMatchObject({ whole: true });
		await phone!.resize(390);
		await phone!.until(`window.innerWidth === 390`, "the page was 390px wide");
		await phone!.tap(`${section("api-server")} .repository-fold`);
		await phone!.until(`!document.querySelector("${section("api-server")} .group-status")`, "opened");
		expect(await failedWord()).toBe("block");
		expect(await phone!.evaluate(`getComputedStyle(document.querySelector("${section("api-server")} .pulls-failed")).display`)).toBe("block");
		expect(await name()).toMatchObject({ whole: true });
		// Narrower than 390px an open header hides them too, so the name stays whole.
		await phone!.resize(320);
		await phone!.until(`window.innerWidth === 320`, "the page was 320px wide");
		expect(await failedWord()).toBe("none");
		expect(await name()).toMatchObject({ whole: true });
		await phone!.tap(`${section("api-server")} .repository-fold`);
		await phone!.until(`document.querySelector("${section("api-server")} .group-status")`, "folded again");
		await phone!.resize(390);

		// Disconnect forgets the folds with the desktop; the theme stays.
		await phone!.tap("button.appearance");
		await phone!.until(`localStorage.getItem("timber-phone-appearance") === "light"`, "Light was chosen");
		expect(await saved()).toBe(JSON.stringify(["/work/api-server"]));
		await disconnectFromSettings();
		await onScreen("welcome");
		expect(await saved()).toBeNull();
		expect(await savedDesktop()).toBeNull();
		expect(await phone!.evaluate(`localStorage.getItem("timber-phone-appearance")`)).toBe("light");
	});

	test("a phone removed while Create worktree still runs keeps no folds: what ends after it does not save them again", async () => {
		const repositories = ["api-server", "timber"].map((name): Repository => ({ path: `/work/${name}`, name, available: true, failure: null, setup: "unknown", fallbackBase: null, worktrees: [{ ...sampleWorktree, id: name, path: `/work/${name}`, canonicalPath: `/work/${name}` }] }));
		const tagging = Promise.withResolvers<void>();
		const desktop = startBridge({
			handlers: {
				...EMPTY,
				listRepositories: async () => repositories,
				newWorktree: async () => ({ outcome: "succeeded", created: true, setupSkipped: false, worktree: { id: "new", path: "/work/new", branch: "new" } }) as never,
				// The tag is never answered: the phone is removed while it waits.
				setWorktreeTag: () => {
					tagging.resolve();
					return new Promise<never>(() => undefined);
				},
			},
		});
		await pairWith(desktop.link());
		await onScreen("workspace");
		const saved = () => phone!.evaluate<string | null>(`localStorage.getItem("timber-phone-folded")`);
		for (const name of ["api-server", "timber"]) {
			await phone!.until(`document.querySelector("section[data-repository='/work/${name}'] .repository-fold")`, "the repository listed");
			await phone!.tap(`section[data-repository='/work/${name}'] .repository-fold`);
		}
		await phone!.until(`localStorage.getItem("timber-phone-folded") === ${JSON.stringify(JSON.stringify(["/work/api-server", "/work/timber"]))}`, "both folds were saved");
		await phone!.tap(`[data-new-worktree='/work/api-server']`);
		await onScreen("new-worktree");
		await phone!.tap("[data-field=name] input");
		await phone!.type("new");
		await phone!.tap("[data-field=tag] [data-tag=review]");
		await phone!.tap("[data-start=none]");
		await phone!.tap("[data-action=create]");
		await tagging.promise;
		expect(desktop.bridge.revoke(desktop.pairing.list()[0]!.id)).toBe(true);
		await phone!.until(`localStorage.getItem("timber-phone-desktop") === null`, "the phone forgot the desktop");
		// The run ends once its call fails with the socket; give it that moment.
		await Bun.sleep(500);
		expect(await saved()).toBeNull();
	});

	test("each agent session shows its agent's mark as the desktop draws it, and shells and unknown agents keep their icons", async () => {
		const worktree = sampleWorktree;
		const sample: Repository = { path: "/work/sample", name: "sample", available: true, failure: null, setup: "unknown", fallbackBase: null, worktrees: [worktree] };
		const base = { repository: "/work/sample", worktree: "w1", path: "/work/sample", command: "", state: { kind: "running" }, status: null, children: [] };
		const sessions = [
			...AGENTS.map(agent => ({ ...base, id: agent.id, kind: "agent", name: agent.name, shell: `/usr/local/bin/${agent.executables[0]}` })),
			{ ...base, id: "prober", kind: "agent", name: "Prober", shell: "/usr/bin/bun" },
			{ ...base, id: "zsh", kind: "terminal", name: "zsh", shell: "/usr/bin/zsh" },
		] as TerminalSession[];
		const { link } = startBridge({ handlers: { listRepositories: async () => [sample], listTerminals: async () => sessions, ...otherReads } });
		await pairWith(link());
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the worktree showed");
		await phone!.tap("button[data-worktree]");
		await onScreen("worktree");
		const icons = await phone!.evaluate<Record<string, { className: string; viewBox: string; paths: string[]; size: number[]; color: string }>>(`Object.fromEntries([...document.querySelectorAll("[data-session]")].map(row => {
			const svg = row.querySelector("svg");
			return [row.dataset.session, {
				className: svg.getAttribute("class"),
				viewBox: svg.getAttribute("viewBox") ?? "",
				paths: [...svg.querySelectorAll("path")].map(path => path.getAttribute("d")),
				size: [svg.getBoundingClientRect().width, svg.getBoundingClientRect().height],
				color: getComputedStyle(svg).color,
			}];
		}))`);
		const text = await phone!.evaluate<string>(`getComputedStyle(document.querySelector(".row-name")).color`);
		for (const agent of AGENTS) {
			expect(icons[agent.id]).toEqual({
				className: `agent-icon agent-icon-${agent.id}`, viewBox: agent.mark.viewBox, paths: agent.mark.paths.map(path => path.d), size: [20, 20], color: text,
			});
		}
		expect(icons.prober!.className).toBe("unbranded-agent-icon");
		expect(icons.zsh!.className).toBe("shell-icon");
	});
});
