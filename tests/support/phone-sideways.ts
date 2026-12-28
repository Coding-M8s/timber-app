import { sampleRepositories } from "../../src/mainview/engine/mock";
import { type PhoneBridge } from "../../src/bun/phone-bridge";
import { type PhonePage, openPhonePage } from "./browser";
import { demoBridge } from "./phone-demo-bridge";

/*
 * What the tests of the phone page turned sideways share (issue 862): the demo on sample data, in headless Chrome. The
 * tests are two files (phone-sideways and phone-sideways-terminal), so a change can run one part of them (issue 1507).
 */

export const timber = sampleRepositories[0]!;
export const worktreeAt = (branch: string) => timber.worktrees.find(worktree => worktree.branch === branch)!;
export const BRANCH = "feat/github-issue-lookup";
const demo = demoBridge("sideways");
export let bridge: PhoneBridge | null = null;
export let phone: PhonePage | null = null;

export function startBridge(): PhoneBridge {
	bridge = demo.start();
	return bridge;
}

/** Makes this page the one the helpers look at and the one closed after the test. */
export function usePhone(page: PhonePage): void {
	phone = page;
}

export const screen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
export const tap = (selector: string) => phone!.tap(selector);

/** The page opened sideways, from `link` or on Welcome. */
export async function open(link?: string, small = false): Promise<void> {
	const started = startBridge();
	phone = await openPhonePage(link === "offer" ? started.newOffer().link : `http://127.0.0.1:${started.port}/`);
	await phone.turn("sideways", small);
}

/** The demo, sideways, on Workspace. */
export async function openDemo(small = false): Promise<void> {
	await open(undefined, small);
	await screen("welcome");
	await tap(".button-second");
	await screen("workspace");
	await phone!.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
}

export async function openWorktree(tab: 1 | 2 | 3): Promise<void> {
	await tap(`button[data-path="${worktreeAt(BRANCH).path}"]`);
	await screen("worktree");
	await tap(`.tab:nth-child(${tab})`);
}

/** The setup and cleanup of one test file. Each file calls it once, at its top. */
export function setUpPhoneSideways(): void {
	demo.setUp(async () => {
		await phone?.close();
		phone = null;
		bridge = null;
	});
}
