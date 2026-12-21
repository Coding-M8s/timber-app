import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * "Unlock keys" (issue 1154), over the mock engine: in Settings, About, and
 * beside the problem locked keys cause in Settings, Phone, at an agent's key,
 * and in Connect Slack. It shows only while keys are locked, says when the
 * keyring still does not give them, and goes once it does, with no restart.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const DIALOG = `document.querySelector(".slack-connect-dialog")`;
const button = (root: string, text: string) => `[...(${root}?.querySelectorAll("button") ?? [])].find(button => button.textContent.trim() === ${JSON.stringify(text)})`;
const UNLOCK = button(PANEL, "Unlock keys");
const LOCKED = "phone.json keeps its keys in the system keyring, which did not give them.";

describe.skipIf(browserPath === null || process.platform === "win32")("Unlock keys", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	const open = async (section: string, title: string) => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "${section}" })`);
		await page.until(`${PANEL}?.querySelector(".settings-section-title")?.textContent === "${title}"`, `${title} showed`);
	};

	test("in About: not shown while nothing is locked; says when the keyring stays locked; then goes", async () => {
		await open("about", "About");
		await page.until(`${PANEL}.textContent.includes("In the system keyring.")`, "the places showed");
		expect(await page.evaluate<boolean>(`${UNLOCK} == null`)).toBe(true);
		await page.evaluate(`${STORE}.closeDialog(); ${ENGINE}.setKeyPlaces({ phone: "unreadable", slack: "unreadable" }); ${ENGINE}.keepKeysLocked(true)`);
		await open("about", "About");
		await page.until(`${UNLOCK} != null`, "Unlock keys showed");
		await page.evaluate(`${UNLOCK}.click()`);
		await page.until(`${PANEL}.querySelector('.key-places [role="alert"]')?.textContent.startsWith("The keyring still did not give the keys.")`, "the failure showed");
		await page.resize(360, 800);
		expect(await page.evaluate<boolean>(`[...${PANEL}.querySelectorAll(".key-places *")].every(element => element.getBoundingClientRect().right <= ${PANEL}.getBoundingClientRect().right + 0.5)`)).toBe(true);
		await page.resize(1280, 800);
		await page.evaluate(`${ENGINE}.keepKeysLocked(false); ${UNLOCK}.click()`);
		await page.until(`${UNLOCK} == null && !${PANEL}.textContent.includes("which did not give them")`, "the keys were given");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("in Phone: beside the bridge's problem only while the keys are why", async () => {
		await page.evaluate(`window.realStatus = ${ENGINE}.phoneBridgeStatus; ${ENGINE}.phoneBridgeStatus = async () => ({ ...await window.realStatus(), problem: ${JSON.stringify(LOCKED)} }); ${ENGINE}.setKeyPlaces({ phone: "unreadable" })`);
		await open("phone", "Phone");
		await page.until(`${UNLOCK} != null`, "Unlock keys showed");
		expect(await page.evaluate<string>(`${UNLOCK}.closest('[role="group"]').querySelector(".settings-group-title").textContent`)).toBe("Connection");
		await page.evaluate(`${UNLOCK}.click()`);
		await page.until(`${UNLOCK} == null`, "Unlock keys went");
		await page.evaluate(`${STORE}.closeDialog()`);
		// Another problem, such as a port in use, offers nothing to unlock.
		await open("phone", "Phone");
		await page.until(`${PANEL}.querySelector(".field-error") != null`, "the problem showed");
		await page.evaluate(`${ENGINE}.keyPlaces().then(() => new Promise(resolve => requestAnimationFrame(() => resolve(true))))`);
		expect(await page.evaluate<boolean>(`${UNLOCK} == null`)).toBe(true);
		await page.evaluate(`${ENGINE}.phoneBridgeStatus = window.realStatus; ${STORE}.closeDialog()`);
	}, 30_000);

	test("at an agent's key: the problem goes with the lock", async () => {
		await page.evaluate(`window.realKeys = ${ENGINE}.agentUsageKeys; ${ENGINE}.setKeyPlaces({ agents: "unreadable" });
			${ENGINE}.agentUsageKeys = async () => ({ agents: ["cursor"], problem: (await ${ENGINE}.keyPlaces()).agents === "unreadable" ? "agent-keys.json is locked." : null })`);
		await open("agents", "Agents");
		await page.until(`${UNLOCK} != null`, "Unlock keys showed");
		await page.evaluate(`${UNLOCK}.click()`);
		await page.until(`${UNLOCK} == null && !${PANEL}.textContent.includes("agent-keys.json is locked.")`, "the problem went");
		await page.evaluate(`${ENGINE}.agentUsageKeys = window.realKeys; ${STORE}.closeDialog()`);
	}, 30_000);

	test("in Connect Slack: once unlocked, the dialog starts again", async () => {
		await page.evaluate(`window.realStart = ${ENGINE}.slackConnectStart; window.starts = 0; ${ENGINE}.setKeyPlaces({ slack: "unreadable" });
			${ENGINE}.slackConnectStart = async () => {
				window.starts += 1;
				if ((await ${ENGINE}.keyPlaces()).slack === "unreadable") throw new Error("slack-tokens.json is locked.");
				return { outcome: "needs-config" };
			};
			${STORE}.openDialog({ kind: "slack-connect", repository: ${STORE}.getState().repositories[0].path, bot: "helper" })`);
		const unlock = button(DIALOG, "Unlock keys");
		await page.until(`${unlock} != null`, "Unlock keys showed");
		const before = await page.evaluate<number>("window.starts");
		await page.evaluate(`${unlock}.click()`);
		await page.until(`${unlock} == null && window.starts === ${before + 1} && !${DIALOG}.textContent.includes("is locked")`, "the dialog started again");
		await page.evaluate(`${ENGINE}.slackConnectStart = window.realStart; ${STORE}.closeDialog()`);
	}, 30_000);
});
