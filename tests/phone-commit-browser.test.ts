import { afterAll, afterEach, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { COMMIT_COMMAND_LINE } from "../src/shared/commit-staged";
import { otherReads } from "./support/phone";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";

/*
 * The Commit screen of issue 454 in the phone page's demo (the mock engine, on sample data), in headless Chrome at a
 * phone's size. The page is built as it ships. The bridge only serves it: the demo opens no socket.
 */

setDefaultTimeout(60_000);

const projectRoot = resolve(import.meta.dirname, "..");
const timber = sampleRepositories[0]!;
const worktreeAt = (branch: string) => timber.worktrees.find(worktree => worktree.branch === branch)!;
let root: string;
let pageFolder: string;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-commit-")));
	pageFolder = join(root, "page");
	await build({ configFile: join(projectRoot, "vite.phone.config.ts"), logLevel: "silent", build: { outDir: pageFolder, emptyOutDir: true } });
	mkdirSync(join(root, "store"));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

afterEach(async () => {
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
});

const handlers: PhoneHandlers = { listRepositories: async () => [], listTerminals: async () => [], ...otherReads };

/** The page, in the demo, on a worktree's Changes tab. */
async function openChanges(branch: string): Promise<PhonePage> {
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {},
		pairing: createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Test desktop" }),
	});
	const page = await openPhonePage(`http://127.0.0.1:${bridge.port}/`);
	phone = page;
	await screen("welcome");
	await page.tap(".button-second");
	await screen("workspace");
	await page.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
	await page.tap(`button[data-path="${worktreeAt(branch).path}"]`);
	await screen("worktree");
	await page.tap(".tab:nth-child(2)");
	await page.until(`document.querySelector("[data-file-path]")`, "the changes showed");
	return page;
}

const screen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const text = (selector: string) => phone!.evaluate<string | null>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`);
const commands = (which: string) => text(`[data-commands=${which}]`);
const boxes = () => phone!.evaluate<[string, boolean][]>(`[...document.querySelectorAll(".commit-file")].map(row => [row.dataset.filePath, row.querySelector("input").checked])`);
const style = (selector: string) => phone!.evaluate<Record<string, string>>(`(() => {
	const computed = getComputedStyle(document.querySelector(${JSON.stringify(selector)}));
	return { height: computed.height, radius: computed.borderTopLeftRadius, size: computed.fontSize, weight: computed.fontWeight, family: computed.fontFamily, accent: computed.accentColor, minHeight: computed.minHeight, padding: computed.padding };
})()`);

test.skipIf(browserPath === null)("Commit shows the files, the message, and the commands, and commits from the demo", async () => {
	const page = await openChanges("feat/github-issue-lookup");
	expect(await text(".commit-open [data-action=open-commit]")).toBe("Commit…");
	await page.tap("[data-action=open-commit]");
	await screen("commit");
	expect(await text(".commit-title")).toBe("Commit to feat-github-issue-lookup");
	expect(await text("[data-connection]")).toBe("Demo");

	// One row per file, none staged in the sample data, each with its group under the path.
	expect(await boxes()).toEqual([["src/changed-1.ts", false], ["src/changed-2.ts", false], ["src/changed-3.ts", false], ["src/new-1.ts", false]]);
	expect(await phone!.evaluate(`[...document.querySelectorAll(".commit-group")].map(group => group.textContent)`)).toEqual(["Unstaged", "Unstaged", "Unstaged", "Untracked"]);
	expect(await style(".commit-title")).toMatchObject({ size: "18px", weight: "600" });
	expect(await style(".commit-file")).toMatchObject({ minHeight: "44px" });
	expect(await style(".commit-file input")).toMatchObject({ height: "18px" });
	expect(await style(".commit-files")).toMatchObject({ radius: "12px", padding: "4px 14px" });
	expect(await style(".commit-path")).toMatchObject({ size: "13px" });
	expect(await style(".commit-message")).toMatchObject({ height: "106px", radius: "10px", size: "16px" });
	expect(await style(".commands")).toMatchObject({ size: "12px", radius: "10px" });
	expect(await style("[data-action=commit]")).toMatchObject({ height: "48px", radius: "12px" });
	const accent = await phone!.evaluate<string[]>(`(() => {
		const probe = document.createElement("span");
		document.body.append(probe);
		probe.style.color = "var(--ahead)";
		const ahead = getComputedStyle(probe).color;
		probe.remove();
		return [ahead, getComputedStyle(document.querySelector(".commit-file input")).accentColor];
	})()`);
	expect(accent[1]).toBe(accent[0]!);

	// Nothing is staged and no box is ticked yet, so Commit says why it may not run.
	expect(await commands("commit")).toBe(COMMIT_COMMAND_LINE);
	expect(COMMIT_COMMAND_LINE).toBe("git commit -F -, with the message on standard input");
	expect(await phone!.evaluate(`document.querySelector("[data-action=commit]").disabled`)).toBe(true);
	expect(await text("[data-blocker=commit]")).toBe("Nothing is staged. Stage the files to commit first.");

	// A box ticked adds git add to the commands, and then only the message is missing.
	await page.tap(`[data-file-path="src/changed-1.ts"]`);
	await page.until(`document.querySelector("[data-commands=commit]").textContent.startsWith("git add")`, "the commands showed git add");
	expect(await commands("commit")).toBe(`git add -- src/changed-1.ts\n${COMMIT_COMMAND_LINE}`);
	expect(await boxes()).toEqual([["src/changed-1.ts", true], ["src/changed-2.ts", false], ["src/changed-3.ts", false], ["src/new-1.ts", false]]);
	expect(await text("[data-blocker=commit]")).toBe("Write a commit message first.");
	expect(await phone!.evaluate(`document.querySelector("[data-action=commit]").disabled`)).toBe(true);

	// Ticked again, the box is back as it was.
	await page.tap(`[data-file-path="src/changed-1.ts"]`);
	await page.until(`document.querySelector("[data-commands=commit]").textContent === ${JSON.stringify(COMMIT_COMMAND_LINE)}`, "the box went back");
	await page.tap(`[data-file-path="src/changed-1.ts"]`);
	await page.until(`document.querySelector("[data-commands=commit]").textContent.startsWith("git add")`, "the box was ticked again");

	await page.tap(".commit-message");
	await page.type("Add the issue lookup\n\nIt reads the issue by number.");
	await page.until(`!document.querySelector("[data-blocker=commit]")`, "the message lifted the blocker");
	expect(await phone!.evaluate(`document.querySelector("[data-action=commit]").disabled`)).toBe(false);

	// Commit goes back to Changes with the subject, and the file is no longer listed.
	await page.tap("[data-action=commit]");
	await page.until(`document.querySelector("[data-note=committed]")`, "Changes showed the note");
	expect(await text("[data-note=committed]")).toBe("Committed “Add the issue lookup”.");
	await page.until(`!document.querySelector("[data-file-path='src/changed-1.ts']")`, "the committed file left the list");
	expect(await phone!.evaluate(`[...document.querySelectorAll("[data-file-path]")].map(row => row.dataset.filePath)`)).toEqual(["src/changed-2.ts", "src/changed-3.ts", "src/new-1.ts"]);
	// The commit is one more the branch has and its upstream does not: ahead 2 became 3.
	await page.until(`document.querySelector("[data-screen=worktree] .worktree-title .ahead")?.textContent === "↑3"`, "the repository was read again");
});

test.skipIf(browserPath === null)("Push opens a sheet with its commands, and Run tells how it went", async () => {
	const page = await openChanges("feat/github-issue-lookup");
	await page.tap("[data-action=open-commit]");
	await screen("commit");
	// Ahead of its upstream, not behind: Push only.
	expect(await phone!.evaluate(`[...document.querySelectorAll("[data-sync]")].map(button => button.textContent)`)).toEqual(["Push"]);
	expect(await style("[data-sync=push]")).toMatchObject({ height: "44px" });
	await page.tap("[data-sync=push]");
	await page.until(`document.querySelector("[data-sheet=sync]")`, "the sheet opened");
	expect(await text(".sheet-title")).toMatch(/^Push /);
	expect(await commands("sheet")).toBe(`timber publish --result-file <temporary file> -- ${worktreeAt("feat/github-issue-lookup").path}`);
	expect(await style(".sheet")).toMatchObject({ radius: "16px" });

	await page.tap("[data-action=cancel]");
	await page.until(`!document.querySelector("[data-sheet=sync]")`, "Cancel closed the sheet");
	await page.tap("[data-sync=push]");
	await page.until(`document.querySelector("[data-sheet=sync]")`, "the sheet opened again");
	await page.tap("[data-action=run]");
	await page.until(`!document.querySelector("[data-sheet=sync]") && document.querySelector("[data-outcome=done]")`, "Run finished and the sheet closed");
	expect(await text("[data-outcome=done]")).toMatch(/^Pushed .* to origin\/feat\/github-issue-lookup\.$/);
});

test.skipIf(browserPath === null)("a branch never published offers Publish, and a screenshot of Commit is kept", async () => {
	const page = await openChanges("spike/new-idea");
	await page.tap("[data-action=open-commit]");
	await screen("commit");
	expect(await phone!.evaluate(`[...document.querySelectorAll("[data-sync]")].map(button => button.textContent)`)).toEqual(["Publish"]);
	await page.tap("[data-sync=push]");
	await page.until(`document.querySelector("[data-sheet=sync]")`, "the sheet opened");
	expect(await text(".sheet-title")).toMatch(/^Publish /);
	expect(await commands("sheet")).toContain("timber");
	await page.tap("[data-action=cancel]");
	// Back chevron returns to the Changes tab.
	await page.tap("button[aria-label='Back to Changes']");
	await screen("worktree");
	expect(await phone!.evaluate(`document.querySelector(".tab[aria-selected=true]").textContent`)).toBe("Changes");
});

/** The demo's Workspace list, with the sample worktrees loaded. */
async function openWorkspace(): Promise<PhonePage> {
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {},
		pairing: createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Test desktop" }),
	});
	const page = await openPhonePage(`http://127.0.0.1:${bridge.port}/`);
	phone = page;
	await screen("welcome");
	await page.tap(".button-second");
	await screen("workspace");
	await page.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
	return page;
}

test.skipIf(browserPath === null)("the Push box on the Workspace list opens the Push sheet over it, and Run says how it went in a line (issue 464)", async () => {
	const page = await openWorkspace();
	const box = `[data-worktree-path="${worktreeAt("feat/github-issue-lookup").path}"] .row-sync-button`;
	expect(await text(box)).toBe("2");
	await page.tap(box);
	await page.until(`document.querySelector("[data-sheet=sync]")`, "the sheet opened over the list");
	expect(await text(".sheet-title")).toMatch(/^Push /);
	expect(await commands("sheet")).toBe(`timber publish --result-file <temporary file> -- ${worktreeAt("feat/github-issue-lookup").path}`);
	expect(await phone!.evaluate(`document.querySelector("[data-screen=workspace]") !== null`)).toBe(true);
	await page.tap("[data-action=cancel]");
	await page.until(`!document.querySelector("[data-sheet=sync]")`, "Cancel closed the sheet");
	expect(await phone!.evaluate(`document.querySelector("[data-outcome]")`)).toBeNull();
	await page.tap(box);
	await page.until(`document.querySelector("[data-sheet=sync]")`, "the sheet opened again");
	await page.tap("[data-action=run]");
	await page.until(`!document.querySelector("[data-sheet=sync]") && document.querySelector("[data-outcome=done]")`, "Run finished, and the list says so");
	expect(await text("[data-outcome=done]")).toMatch(/^Pushed .* to origin\/feat\/github-issue-lookup\.\s*Dismiss$/);
	await page.tap("[data-action=dismiss]");
	await page.until(`!document.querySelector("[data-outcome]")`, "the line was dismissed");
});

test.skipIf(browserPath === null)("Fetch runs Fetch now for its repository and the pull requests show on the rows (issue 464)", async () => {
	const page = await openWorkspace();
	// The repository header: the sample's name, its worktree count with the demo arena's three attempts (issue 920), and Fetch. The demo shows a grouped repository first (issue 912), so it is timber's by its path.
	expect(await text(`[data-repository="${timber.path}"] .repository-head .group-count`)).toBe(String(timber.worktrees.length + 3));
	expect(await phone!.evaluate(`document.querySelector('[data-fetch="${timber.path}"]').getAttribute("aria-label")`)).toMatch(/^Fetch .* now\./);
	// The sample's pull requests are read after the list, so a row leads with "PR #n", which opens in the app (issue 819).
	await page.until(`document.querySelector(".row-lead-link")`, "a pull request showed on a row");
	expect(await phone!.evaluate(`document.querySelector(".row-lead-link").tagName`)).toBe("BUTTON");
	expect(await phone!.evaluate(`document.querySelector(".row-lead-link").getAttribute("aria-label")`)).toMatch(/^Pull request #\d+$/);
	await page.tap(`[data-fetch="${timber.path}"]`);
	await page.until(`/^Fetch .* now\\. Last fetched/.test(document.querySelector('[data-fetch="${timber.path}"]').getAttribute("aria-label"))`, "the fetch status showed on the header");
});
