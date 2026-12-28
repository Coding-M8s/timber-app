import { sampleRepositories } from "../../src/mainview/engine/mock";
import { type PhoneBridge } from "../../src/bun/phone-bridge";
import { type PhonePage, openPhonePage } from "./browser";
import { demoBridge } from "./phone-demo-bridge";

/*
 * What the tests of the Workspace list's colors on the phone share (issue 912): the demo on sample data, in headless
 * Chrome with real touches. The tests are two files (phone-colors and phone-color-sheet), so a change can run one part
 * of them (issue 1507).
 */

export const timber = sampleRepositories[0]!;
export const experiment = timber.worktrees.find(worktree => worktree.path.endsWith("fix-macos-portability"))!;
export const item = (path: string) => `.worktree-item[data-worktree-path="${path}"]`;
export const timberHead = `section[data-repository="${timber.path}"] .repository-head`;
export const clientsHeader = `section[data-group] .repository-group-header`;
const demo = demoBridge("colors");
export let bridge: PhoneBridge | null = null;
export let phone: PhonePage | null = null;
export const screen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
export const evaluate = <Value>(expression: string) => phone!.evaluate<Value>(expression);

/** The demo on Workspace, in a fresh page. `kept` is what the phone had saved for Worktree colors, if anything. */
export async function openDemo(options: { kept?: string; way?: "sideways" | "upright"; scheme?: "light" | "dark" } = {}): Promise<void> {
	bridge = demo.start();
	phone = await openPhonePage(`http://127.0.0.1:${bridge.port}/`);
	if (options.kept !== undefined) await evaluate(`localStorage.setItem("timber-phone-worktree-colors", ${JSON.stringify(options.kept)})`);
	if (options.scheme !== undefined) await phone.colorScheme(options.scheme);
	if (options.way !== undefined) await phone.turn(options.way);
	if (options.kept !== undefined) await phone.open(`http://127.0.0.1:${bridge.port}/`);
	await screen("welcome");
	await phone.tap(".button-second");
	await screen("workspace");
	await phone.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
}

export const colorsMode = () => evaluate<string>(`document.querySelector(".workspace-list").dataset.colors`);

/** The tint layer a row or header is drawn with: its background image, which is "none" without one. */
export const backgroundOf = (selector: string) => evaluate<string>(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).backgroundImage`);

export const tagOfRow = (path: string) => evaluate<string>(`document.querySelector(${JSON.stringify(item(path))}).dataset.tag`);
export const customProperty = (selector: string, name: string) => evaluate<string>(`document.querySelector(${JSON.stringify(selector)}).style.getPropertyValue(${JSON.stringify(name)})`);

/** The setup and cleanup of one test file. Each file calls it once, at its top. */
export function setUpPhoneColors(): void {
	demo.setUp(async () => {
		await phone?.close();
		phone = null;
		bridge = null;
	});
}
