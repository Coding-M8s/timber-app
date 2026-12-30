import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ConnectPhoneView, type ConnectPhoneViewProps } from "../src/mainview/components/ConnectPhoneDialog";
import { PHONE_FIXES, PHONE_STEPS, awaySteps } from "../src/mainview/phone-settings-format";

/* Connect a phone (issue 1224): what the dialog says in each state. What it does is tests/connect-phone-browser.test.ts's. */

const OFF = { enabled: false, running: false, address: null, problem: null, fingerprint: null, secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false, permissions: { conflicts: false, edit: false, repositories: false, issues: false, removal: false, landings: false } };
const ON = { ...OFF, enabled: true, running: true, address: "192.168.1.24:7420", fingerprint: "7K3Q · M9XD · 2RT8" };
const SECURE = { ...ON, secureAddress: "desk.tail1234.ts.net:7420" };
const OFFER = { link: "http://192.168.1.24:7420/#offer", wifiLink: "http://192.168.1.24:7420/#offer", expiresAt: 0 };
const AWAY = { installed: true, signedIn: false, certificates: false, phoneOnline: false };

const noop = () => {};
const view = (more: Partial<ConnectPhoneViewProps> = {}) => renderToStaticMarkup(
	<ConnectPhoneView status={ON} offer={OFFER} asks={{ asks: [], spent: false }} connected={[]} kind={null} away={null} checking={false} problem={null}
		onKind={noop} onAnswer={noop} onCopy={noop} onNewCode={noop} onCheckAway={noop} onClose={noop} {...more} />,
);
/** The text a person reads, with the marks React leaves taken out. */
const text = (markup: string) => markup.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ");

describe("Connect a phone", () => {
	test("shows the Wi-Fi code, the key, the way in without a camera, and that Tailscale is optional", () => {
		const markup = view();
		expect(markup).toContain('aria-label="QR code to connect a phone"');
		expect(text(markup)).toContain("Put the phone on the same Wi-Fi as this computer");
		expect(text(markup)).toContain("7K3Q · M9XD · 2RT8");
		expect(text(markup)).toContain("Cannot scan? Open http://192.168.1.24:7420");
		expect(text(markup)).toContain("Use it away from home (optional)");
		expect(text(markup)).toContain("Timber works on your Wi-Fi without this.");
		expect(text(markup)).toContain("phones block notifications and Timber's own microphone button");
		expect(text(markup)).toContain('"Let phones connect" stays on after you close it.');
		expect(text(markup)).not.toContain("Allow this phone?");
	});

	test("asks iPhone or Android, then shows that phone's steps, each with a drawing said to be one", () => {
		expect(view()).toContain("iPhone or Android?");
		expect(view()).not.toContain("<ol class=\"connect-list\"");
		for (const kind of ["iphone", "android"] as const) {
			const markup = view({ kind });
			expect(markup.match(/class="phone-drawing"/g)).toHaveLength(PHONE_STEPS[kind].length);
			expect(text(markup)).toContain("These are drawings, not screenshots");
		}
		expect(text(view({ kind: "iphone" }))).toContain("Add to Home Screen");
		expect(text(view({ kind: "android" }))).toContain("Chrome");
	});

	test("says what to fix for another Wi-Fi, a firewall, an expired code, and Tailscale off", () => {
		const said = PHONE_FIXES.map(each => `${each.problem} ${each.fix}`).join(" ");
		for (const cause of ["same Wi-Fi", "firewall", "New code", "Tailscale is off"]) expect(said).toContain(cause);
		expect(text(view())).toContain("Not working?");
		expect(view()).toContain('aria-label="Copy sudo ufw allow 7420/tcp"');
	});

	test("shows a row for each phone that asks, with its digits, and says when several do", () => {
		const one = view({ asks: { asks: [{ id: "a", name: "iPhone", check: "004815" }], spent: false } });
		expect(text(one)).toContain("Allow this phone?");
		expect(text(one)).toContain("Allow only if your phone shows 004 815.");
		expect(one).toContain('aria-label="Allow iPhone showing 004 815" disabled=""');
		expect(one).not.toContain("More than one device");
		const two = view({ asks: { asks: [{ id: "a", name: "iPhone", check: "004815" }, { id: "b", name: "Phone", check: "999000" }], spent: false } });
		expect(text(two)).toContain("More than one device is asking.");
		expect(text(view({ asks: { asks: [], spent: true } }))).toContain("Scanning the code still works.");
	});

	test("says a phone is connected, the bridge's problem, and that it is turning on", () => {
		expect(text(view({ connected: [{ id: "a", name: "iPhone", connected: true, lastSeen: 0, push: false, addedFrom: null }] }))).toContain("iPhone is connected.");
		const problem = "Port 7420 is in use by another program.";
		const broken = view({ status: { ...OFF, enabled: true, problem }, offer: null, problem });
		expect(text(broken).split(problem)).toHaveLength(2);
		expect(broken).not.toContain("<svg");
		expect(text(view({ status: OFF, offer: null }))).toContain("Turning the phone connection on");
		expect(view({ offer: null })).not.toContain('aria-label="QR code to connect a phone"');
	});

	test("away from home checks each step, and shows the second code only with an https address", () => {
		const half = view({ away: AWAY });
		expect(text(half)).toContain("Tailscale is installed on this computer : done");
		expect(text(half)).toContain("Tailscale is on and signed in : not yet");
		expect(half).toContain('aria-label="Copy sudo tailscale up"');
		expect(half).not.toContain("QR code of the HTTPS address");
		const done = view({ status: SECURE, offer: { ...OFFER, link: "https://desk.tail1234.ts.net:7420/#offer" }, away: { ...AWAY, signedIn: true, certificates: true, phoneOnline: true }, checking: true });
		expect(done).toContain("QR code of the HTTPS address");
		expect(text(done)).toContain("pairs again and gets its own row");
		expect(text(done)).toContain("Checking…");
	});

	test("the https problem is what the address step says", () => {
		const steps = awaySteps(AWAY, { secureAddress: null, secureProblem: "Certificates are off." });
		expect(steps.map(step => step.done)).toEqual([true, false, false, false, false]);
		expect(steps[3]!.help).toBe("Certificates are off.");
	});

	test("no em dash in the dialog", () => {
		expect(view({ kind: "iphone", away: AWAY }) + view({ kind: "android" })).not.toContain(String.fromCharCode(0x2014));
	});
});
