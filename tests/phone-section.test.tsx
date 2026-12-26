import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PhoneSectionView, shownLink, type PhoneSectionViewProps } from "../src/mainview/components/settings/PhoneSection";
import { SETTINGS_NAV_GROUPS, SETTINGS_SECTION_LABELS } from "../src/mainview/shell";
import { SETTINGS_SECTIONS } from "../src/mainview/store/state";

const NOW = Date.UTC(2026, 5, 15, 12, 0, 0);
const OFF = { enabled: false, running: false, address: null, problem: null, fingerprint: null, secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false, permissions: { conflicts: false, edit: false, repositories: false, issues: false, wake: false, removal: false } };
const ON = { enabled: true, running: true, address: "192.168.1.24:7420", problem: null, fingerprint: "7K3Q · M9XD · 2RT8", secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false, permissions: { conflicts: false, edit: false, repositories: false, issues: false, wake: false, removal: false } };
const OFFER = { link: "http://192.168.1.24:7420/#offer", wifiLink: "http://192.168.1.24:7420/#offer", code: "7K3Q-M9XD", expiresAt: NOW + 600_000 };
const SECURE = { ...ON, secureAddress: "desk.tail1234.ts.net:7420" };
const SECURE_OFFER = { ...OFFER, link: "https://desk.tail1234.ts.net:7420/#offer" };

const noop = () => {};
const props = (more: Partial<PhoneSectionViewProps> = {}): PhoneSectionViewProps => ({
	status: OFF, offer: null, phones: [], reports: [], onCopyPath: noop, now: NOW, problem: null, onToggle: noop, onCopyLink: noop, onNewCode: noop, onRevoke: noop, onNotify: noop, onPermission: noop, onTest: noop, ...more,
});
const view = (more: Partial<PhoneSectionViewProps> = {}) => renderToStaticMarkup(<PhoneSectionView {...props(more)} />);

describe("Settings, Phone", () => {
	test("is listed under Workflow after Shortcuts", () => {
		expect(SETTINGS_SECTIONS).toContain("phone");
		expect(SETTINGS_SECTION_LABELS.phone).toBe("Phone");
		expect(SETTINGS_NAV_GROUPS.find(group => group.label === "Workflow")?.sections.slice(-3)).toEqual(["shortcuts", "phone", "speech"]);
	});

	test("shows the title, the intro, and an unchecked box by default, with no pairing parts", () => {
		const markup = view();
		expect(markup).toContain(">Phone</h3>");
		expect(markup).toContain("Watch and control worktrees, sessions, and agents from your phone on the same Wi-Fi, or anywhere through Tailscale.");
		expect(markup).toContain("Let phones connect");
		expect(markup).not.toContain("checked");
		expect(markup).not.toContain("<svg");
		expect(markup).not.toContain("Copy link");
		expect(markup).not.toContain("New code");
		expect(markup).toContain("No phones paired yet.");
	});

	const titles = (markup: string) => [...markup.matchAll(/class="settings-group-title">([^<]*)</g)].map(match => match[1]!);
	/** The markup of one group, from its heading to the next one's. */
	const groupOf = (markup: string, title: string) => markup.split('<div role="group"').find(part => part.includes(`settings-group-title">${title}<`))!;

	test("opens with the shared header and no Save, and shows its groups in order, Pair a phone while the bridge runs (issue 597)", () => {
		expect(view()).toContain('<header class="settings-section-head"><h3');
		expect(view()).not.toContain("<form");
		expect(view()).not.toContain(">Save<");
		expect(titles(view())).toEqual(["Connection", "Paired phones", "Problem reports", "Phone notifications", "What phones may do"]);
		expect(titles(view({ status: ON, offer: OFFER }))).toEqual(["Connection", "Pair a phone", "Paired phones", "Problem reports", "Phone notifications", "What phones may do"]);
	});

	test("every setting is the shared switch, and the addresses sit outside the switch's label (issue 597)", () => {
		const markup = view({ status: SECURE, offer: SECURE_OFFER });
		const inputs = markup.match(/<input[^>]*>/g)!;
		expect(inputs).toHaveLength(10);
		expect(inputs.every(input => input.includes('role="switch"'))).toBe(true);
		expect(/<label class="check">(?:(?!<\/label>).)*Let phones connect.*?<\/label>/.exec(markup)![0]).not.toContain("7420");
		expect(groupOf(markup, "Connection")).toContain("https://desk.tail1234.ts.net:7420");
	});

	test("a switch is described by the addresses, the bridge's problem, or its hint (issue 597)", () => {
		/** The text of what describes the switch with this label. */
		const description = (markup: string, label: string) => {
			const id = new RegExp(`<input[^>]*aria-describedby="([^"]*)"[^>]*>(?=<span class="check-text">${label}</span>)`).exec(markup)?.[1];
			return id === undefined ? null : new RegExp(`<(\\w+) id="${id}"[^>]*>(.*?)</\\1>`).exec(markup)![2]!.replace(/<[^>]*>/g, "");
		};
		expect(description(view(), "Let phones connect")).toBeNull();
		expect(description(view({ status: ON }), "Let phones connect")).toBe("192.168.1.24:7420");
		expect(description(view({ status: { ...OFF, enabled: true, problem: "Port 7420 is in use by another program." } }), "Let phones connect")).toBe("Port 7420 is in use by another program.");
		expect(description(view(), "Let phones resolve merge conflicts")).toStartWith("A paired phone can keep one side of a conflicted file");
	});

	test("each paired phone is a card, and the buttons use the shared styles (issue 597)", () => {
		const markup = view({ status: ON, offer: OFFER, phones: [{ id: "a", name: "iPhone", connected: true, lastSeen: NOW, push: true }] });
		expect(markup).toContain('<ul class="settings-cards" aria-label="Paired phones"><li class="settings-card">');
		expect(markup).toContain('class="button danger" aria-label="Revoke iPhone"');
		expect(markup).toContain('class="button quiet" aria-label="Send test to iPhone"');
		expect(markup.match(/<button[^>]*>/g)!.every(button => /class="button (quiet|danger)"/.test(button))).toBe(true);
	});

	test("while running shows the address, the QR code, the key, and the buttons", () => {
		const markup = view({ status: ON, offer: OFFER });
		expect(markup).toContain("checked");
		expect(markup).toContain("192.168.1.24:7420");
		expect(markup).toContain('aria-label="QR code to pair a phone"');
		expect(markup).toContain("<path");
		expect(markup).toContain("Pair a phone");
		expect(markup).toContain("Open Timber on the phone and scan this code. A new code is made for each phone.");
		expect(markup).toContain("This desktop&#x27;s key");
		expect(markup).toContain("The code holds this key, so the phone only talks to this desktop.");
		expect(markup).toContain("7K3Q · M9XD · 2RT8");
		expect(markup).toContain("Copy link");
		expect(markup).toContain("New code");
		expect(markup).not.toContain("#offer");
	});

	test("shows the short code under the QR code, in mono", () => {
		const markup = view({ status: ON, offer: OFFER });
		expect(markup).toContain("Or type this code in the Timber app:");
		expect(markup).toContain('<span class="mono phone-code">7K3Q-M9XD</span>');
		expect(view({ status: ON, offer: null })).not.toContain("Or type this code");
	});

	test("with an https address, it is shown beside the Wi-Fi one, and the switch is offered", () => {
		const markup = view({ status: SECURE, offer: SECURE_OFFER });
		expect(markup).toContain("https://desk.tail1234.ts.net:7420");
		expect(markup).toContain("192.168.1.24:7420");
		expect(view({ status: SECURE, offer: SECURE_OFFER, onSwitchLink: noop })).toContain(">Use Wi-Fi address</button>");
		expect(view({ status: SECURE, offer: SECURE_OFFER, useWifi: true, onSwitchLink: noop })).toContain(">Use HTTPS address</button>");
		expect(view({ status: ON, offer: OFFER, onSwitchLink: noop })).not.toContain("Use Wi-Fi address");
	});

	test("the QR code and Copy link use the https link, or the Wi-Fi one when asked", () => {
		expect(shownLink(SECURE_OFFER, false)).toBe("https://desk.tail1234.ts.net:7420/#offer");
		expect(shownLink(SECURE_OFFER, true)).toBe("http://192.168.1.24:7420/#offer");
		expect(shownLink({ ...SECURE_OFFER, wifiLink: null }, true)).toBe("https://desk.tail1234.ts.net:7420/#offer");
	});

	test("a Tailscale problem is a plain note, not an alert, and the Wi-Fi pairing stays", () => {
		const note = "Tailscale is on, but HTTPS certificates are off for this tailnet.";
		const markup = view({ status: { ...ON, secureProblem: note }, offer: OFFER });
		expect(markup).toContain(`<span class="field-hint">${note}</span>`);
		expect(markup).not.toContain('role="alert"');
		expect(markup).toContain("Copy link");
	});

	test("a home-screen app's row says which phone added it, and a phone paired by the code says nothing of it (issue 860)", () => {
		const markup = view({ status: ON, phones: [
			{ id: "a", name: "iPhone", connected: true, lastSeen: NOW, push: false, addedFrom: null },
			{ id: "b", name: "iPhone app", connected: false, lastSeen: null, push: false, addedFrom: "iPhone" },
		] });
		expect(markup).toContain('<p class="field-hint">Connected now</p>');
		expect(markup).toContain('<p class="field-hint">Added from iPhone · Last seen never</p>');
	});

	test("lists phones as connected now or last seen, with Revoke", () => {
		const markup = view({ phones: [
			{ id: "a", name: "iPhone", connected: true, lastSeen: NOW, push: false },
			{ id: "b", name: "Pixel", connected: false, lastSeen: NOW - 3 * 3_600_000, push: true },
		] });
		expect(markup).toContain("iPhone");
		expect(markup).toContain("Connected now");
		expect(markup).toContain("Pixel");
		expect(markup).toContain("Last seen 3 hours ago");
		expect(markup).toContain('aria-label="Revoke iPhone"');
		expect(markup).not.toContain("No phones paired yet.");
	});

	test("shows the bridge's problem and an action's error as an alert", () => {
		const markup = view({ status: { ...OFF, enabled: true, problem: "Port 7420 is in use by another program." }, problem: "Could not revoke the phone: gone" });
		expect(markup).toContain("Port 7420 is in use by another program.");
		expect(markup).toContain('role="alert">Could not revoke the phone: gone');
		expect(groupOf(markup, "Connection").match(/field-error/g)).toHaveLength(2);
		expect(markup.match(/field-error/g)).toHaveLength(2);
		expect(markup).not.toContain("Copy link");
	});

	test("the same problem is shown once", () => {
		const text = "Port 7420 is in use by another program.";
		const markup = view({ status: { ...OFF, enabled: true, problem: text }, problem: text });
		expect(markup.split(text)).toHaveLength(2);
	});

	test("Notify phones is a check under Let phones connect, off by default, disabled while phones may not connect, with its line", () => {
		const off = view();
		expect(off).toContain("Notify phones when an agent needs you");
		expect(off).toContain("A phone turns notifications on in its own Timber page, opened from the HTTPS address and added to the home screen.");
		expect(off.indexOf("Let phones connect")).toBeLessThan(off.indexOf("Notify phones when an agent needs you"));
		expect(off).toMatch(/<input[^>]*disabled=""[^>]*>[^]*Notify phones/);
		const on = view({ status: { ...ON, notify: true } });
		expect(on.match(/<input[^>]*>/g)!.filter(input => input.includes("checked") && input.includes("disabled"))).toEqual([]);
		expect(on.match(/<input[^>]*>/g)!.filter(input => input.includes("checked")).length).toBe(2);
		const enabledOnly = view({ status: ON });
		expect(enabledOnly.match(/<input[^>]*>/g)!.filter(input => input.includes("disabled"))).toEqual([]);
	});

	test("two more Notify phones checks sit under the first, off by default, disabled while phones may not connect, with the line once, above all three (issue 825)", () => {
		const labels = ["Notify phones when an agent needs you", "Notify phones when an agent finishes", "Notify phones when a terminal rings its bell"];
		const off = view();
		const line = "A phone turns notifications on in its own Timber page";
		for (const [index, label] of labels.entries()) {
			expect(off).toContain(label);
			if (index > 0) expect(off.indexOf(label)).toBeGreaterThan(off.indexOf(labels[index - 1]!));
		}
		expect(off.indexOf(line)).toBeLessThan(off.indexOf(labels[0]!));
		expect(off.split(line)).toHaveLength(2);
		expect(off.match(/<input[^>]*>/g)!.filter(input => input.includes("disabled"))).toHaveLength(9);
		const checked = (markup: string) => labels.filter(label => markup.includes(`checked=""/><span class="check-text">${label}</span>`));
		expect(checked(view({ status: { ...ON, notifyDone: true } }))).toEqual([labels[1]!]);
		expect(checked(view({ status: { ...ON, notifyBell: true } }))).toEqual([labels[2]!]);
		expect(checked(view({ status: { ...ON, notify: true } }))).toEqual([labels[0]!]);
		expect(checked(view({ status: ON }))).toEqual([]);
		expect(view({ status: ON }).match(/<input[^>]*>/g)!.filter(input => input.includes("disabled"))).toEqual([]);
	});

	test("Let phones resolve merge conflicts is off by default, disabled while phones may not connect, and checked once allowed (issue 817)", () => {
		const box = (markup: string) => /<input[^>]*>(?=<span class="check-text">Let phones resolve merge conflicts<\/span>)/.exec(markup)![0];
		expect(box(view())).toContain("disabled");
		expect(box(view({ status: ON }))).not.toMatch(/disabled|checked/);
		expect(box(view({ status: { ...ON, permissions: { conflicts: true, edit: false, repositories: false, issues: false, wake: false, removal: false } } }))).toContain("checked");
	});

	test("Let phones edit files is off by default, sits under merge conflicts, needs Let phones connect, and is checked once allowed (issue 823)", () => {
		const box = (markup: string) => /<input[^>]*>(?=<span class="check-text">Let phones edit files<\/span>)/.exec(markup)![0];
		expect(view().indexOf("Let phones edit files")).toBeGreaterThan(view().indexOf("Let phones resolve merge conflicts"));
		expect(box(view())).toContain("disabled");
		expect(box(view({ status: ON }))).not.toMatch(/disabled|checked/);
		expect(box(view({ status: { ...ON, permissions: { conflicts: false, edit: true, repositories: false, issues: false, wake: false, removal: false } } }))).toContain("checked");
		expect(box(view({ status: { ...ON, permissions: { conflicts: true, edit: false, repositories: false, issues: false, wake: false, removal: false } } }))).not.toContain("checked");
		expect(view()).toContain("ignored files such as .env included, but not Git&#x27;s own files under .git.");
	});

	test("Allow waking sleeping sessions is off by default, needs Let phones connect, says that commands show, and is checked once allowed (issue 1164)", () => {
		const label = "Allow waking sleeping sessions from phones";
		const box = (markup: string) => new RegExp(`<input[^>]*>(?=<span class="check-text">${label}</span>)`).exec(markup)![0];
		expect(view()).toContain("Each shows its command first.");
		expect(box(view())).toContain("disabled");
		expect(box(view({ status: ON }))).not.toMatch(/disabled|checked/);
		expect(box(view({ status: { ...ON, permissions: { ...ON.permissions, wake: true } } }))).toContain("checked");
		expect(box(view({ status: { ...ON, permissions: { conflicts: true, edit: true, repositories: true, issues: true, wake: false, removal: true } } }))).not.toContain("checked");
	});

	test("Allow making and changing issues is off by default, sits under adding repositories, needs Let phones connect, and is checked once allowed (issue 1166)", () => {
		const label = "Allow making and changing issues from phones";
		const box = (markup: string) => new RegExp(`<input[^>]*>(?=<span class="check-text">${label}</span>)`).exec(markup)![0];
		expect(view().indexOf(label)).toBeGreaterThan(view().indexOf("Allow adding and removing repositories from phones"));
		expect(box(view())).toContain("disabled");
		expect(box(view({ status: ON }))).not.toMatch(/disabled|checked/);
		expect(box(view({ status: { ...ON, permissions: { ...ON.permissions, issues: true } } }))).toContain("checked");
		expect(box(view({ status: { ...ON, permissions: { conflicts: true, edit: true, repositories: true, issues: false, wake: false, removal: true } } }))).not.toContain("checked");
	});

	test("Allow adding and removing repositories is off by default, sits under editing files, needs Let phones connect, and is checked once allowed (issue 914)", () => {
		const label = "Allow adding and removing repositories from phones";
		const box = (markup: string) => new RegExp(`<input[^>]*>(?=<span class="check-text">${label}</span>)`).exec(markup)![0];
		expect(view().indexOf(label)).toBeGreaterThan(view().indexOf("Let phones edit files"));
		expect(box(view())).toContain("disabled");
		expect(box(view({ status: ON }))).not.toMatch(/disabled|checked/);
		expect(box(view({ status: { ...ON, permissions: { conflicts: false, edit: false, repositories: true, issues: false, wake: false, removal: false } } }))).toContain("checked");
		expect(box(view({ status: { ...ON, permissions: { conflicts: true, edit: true, repositories: false, issues: false, wake: false, removal: false } } }))).not.toContain("checked");
		expect(view()).toContain("browse the names of folders in your home folder, hidden ones left out");
		expect(view()).toContain("It can open terminals in a repository it adds, so turn this on only for phones you trust.");
	});

	test("Allow Done and Discard is off by default, comes last, needs Let phones connect, and is checked once allowed (issue 458)", () => {
		const label = "Allow Done and Discard from phones";
		const box = (markup: string) => new RegExp(`<input[^>]*>(?=<span class="check-text">${label}</span>)`).exec(markup)![0];
		expect(view().indexOf(label)).toBeGreaterThan(view().indexOf("Allow adding and removing repositories from phones"));
		expect(box(view())).toContain("disabled");
		expect(box(view({ status: ON }))).not.toMatch(/disabled|checked/);
		expect(box(view({ status: { ...ON, permissions: { conflicts: false, edit: false, repositories: false, issues: false, wake: false, removal: true } } }))).toContain("checked");
		expect(box(view({ status: { ...ON, permissions: { conflicts: true, edit: true, repositories: true, issues: false, wake: false, removal: false } } }))).not.toContain("checked");
	});

	test("a phone with notifications shows it and Send test, and one without shows neither", () => {
		const markup = view({ phones: [
			{ id: "a", name: "iPhone", connected: true, lastSeen: NOW, push: true },
			{ id: "b", name: "Pixel", connected: false, lastSeen: NOW, push: false },
		] });
		expect(markup).toContain("Connected now · Notifications on");
		expect(markup.match(/Notifications on/g)).toHaveLength(1);
		expect(markup).toContain('aria-label="Send test to iPhone"');
		expect(markup).not.toContain("Send test to Pixel");
	});

	test("a note after an action is plain, not an alert, and is left out when there is none", () => {
		const markup = view({ status: ON, note: "Test notification sent to iPhone." });
		expect(markup).toContain('<p class="settings-group-text" role="status">Test notification sent to iPhone.</p>');
		expect(markup).not.toContain("field-error");
		expect(view({ status: ON })).not.toContain('role="status"');
	});

	test("no em dash in the section", () => {
		expect(view({ status: ON, offer: OFFER, phones: [{ id: "a", name: "iPhone", connected: false, lastSeen: null, push: false }] })).not.toContain(String.fromCharCode(0x2014));
	});
});

test("Problem reports say who sent each and what went wrong, with its path and Copy path (issue 1188)", () => {
	expect(view()).toContain("No reports yet.");
	const html = view({ reports: [
		{ id: "b", at: NOW, phone: "Aphone", note: "The screen did not turn", path: "/config/phone-reports/b/report.md", screenshot: true },
		{ id: "a", at: NOW - 60_000, phone: "Aphone", note: "", path: "/config/phone-reports/a/report.md", screenshot: false },
	] });
	expect(html).toContain("The screen did not turn");
	expect(html).toContain("No description");
	expect(html).toContain("/config/phone-reports/b/report.md");
	expect(html).toContain("· Screenshot");
	expect(html.match(/>Copy path</g)).toHaveLength(2);
});
