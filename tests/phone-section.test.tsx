import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PhoneSectionView, type PhoneSectionViewProps } from "../src/mainview/components/settings/PhoneSection";
import { SETTINGS_NAV_GROUPS, SETTINGS_SECTION_LABELS } from "../src/mainview/shell";
import { SETTINGS_SECTIONS } from "../src/mainview/store/state";

const NOW = Date.UTC(2026, 5, 15, 12, 0, 0);
const OFF = { enabled: false, running: false, address: null, problem: null, fingerprint: null };
const ON = { enabled: true, running: true, address: "192.168.1.24:7420", problem: null, fingerprint: "7K3Q · M9XD · 2RT8" };
const OFFER = { link: "http://192.168.1.24:7420/#offer", expiresAt: NOW + 600_000 };

const noop = () => {};
const props = (more: Partial<PhoneSectionViewProps> = {}): PhoneSectionViewProps => ({
	status: OFF, offer: null, phones: [], now: NOW, problem: null, onToggle: noop, onCopyLink: noop, onNewCode: noop, onRevoke: noop, ...more,
});
const view = (more: Partial<PhoneSectionViewProps> = {}) => renderToStaticMarkup(<PhoneSectionView {...props(more)} />);

describe("Settings, Phone", () => {
	test("is listed under Workflow after Shortcuts", () => {
		expect(SETTINGS_SECTIONS).toContain("phone");
		expect(SETTINGS_SECTION_LABELS.phone).toBe("Phone");
		expect(SETTINGS_NAV_GROUPS.find(group => group.label === "Workflow")?.sections.slice(-2)).toEqual(["shortcuts", "phone"]);
	});

	test("shows the title, the intro, and an unchecked box by default, with no pairing parts", () => {
		const markup = view();
		expect(markup).toContain(">Phone</h3>");
		expect(markup).toContain("Watch and control worktrees, sessions, and agents from your phone on the same Wi-Fi.");
		expect(markup).toContain("Let phones connect");
		expect(markup).not.toContain("checked");
		expect(markup).not.toContain("<svg");
		expect(markup).not.toContain("Copy link");
		expect(markup).not.toContain("New code");
		expect(markup).toContain("No phones paired yet.");
	});

	test("while running shows the address, the QR code, the key, and the buttons", () => {
		const markup = view({ status: ON, offer: OFFER });
		expect(markup).toContain("checked");
		expect(markup).toContain("192.168.1.24:7420");
		expect(markup).toContain('aria-label="QR code to pair a phone"');
		expect(markup).toContain("<path");
		expect(markup).toContain("Pair a phone");
		expect(markup).toContain("Open Timber on the phone and scan this code. It holds this desktop&#x27;s key, so the phone only talks to this desktop. A new code is made for each phone.");
		expect(markup).toContain("This desktop&#x27;s key");
		expect(markup).toContain("7K3Q · M9XD · 2RT8");
		expect(markup).toContain("Copy link");
		expect(markup).toContain("New code");
		expect(markup).not.toContain("#offer");
	});

	test("lists phones as connected now or last seen, with Revoke", () => {
		const markup = view({ phones: [
			{ id: "a", name: "iPhone", connected: true, lastSeen: NOW },
			{ id: "b", name: "Pixel", connected: false, lastSeen: NOW - 3 * 3_600_000 },
		] });
		expect(markup).toContain("iPhone");
		expect(markup).toContain(" · connected now");
		expect(markup).toContain("Pixel");
		expect(markup).toContain(" · last seen 3 hours ago");
		expect(markup).toContain('aria-label="Revoke iPhone"');
		expect(markup).not.toContain("No phones paired yet.");
	});

	test("shows the bridge's problem and an action's error as an alert", () => {
		const markup = view({ status: { ...OFF, enabled: true, problem: "Port 7420 is in use by another program." }, problem: "Could not revoke the phone: gone" });
		expect(markup).toContain("Port 7420 is in use by another program.");
		expect(markup).toContain('role="alert">Could not revoke the phone: gone');
		expect(markup).not.toContain("Copy link");
	});

	test("the same problem is shown once", () => {
		const text = "Port 7420 is in use by another program.";
		const markup = view({ status: { ...OFF, enabled: true, problem: text }, problem: text });
		expect(markup.split(text)).toHaveLength(2);
	});

	test("no em dash in the section", () => {
		expect(view({ status: ON, offer: OFFER, phones: [{ id: "a", name: "iPhone", connected: false, lastSeen: null }] })).not.toContain(String.fromCharCode(0x2014));
	});
});
