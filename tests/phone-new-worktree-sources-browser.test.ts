import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readBranches } from "../src/bun/git-engine";
import { type PhoneBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { type RecentListings, createRecentListings } from "../src/bun/recent-listings";
import { type RepositoryList, createRepositoryList } from "../src/bun/repository-list";
import { createRepositoryReader } from "../src/bun/repository-reader";
import { createSettingsHolder } from "../src/bun/settings";
import { createSidebarTags } from "../src/bun/sidebar-tags";
import { createWorktreeCommands } from "../src/bun/worktree-commands";
import type { IssueListResult } from "../src/shared/issue-lists";
import type { SuggestedIssue } from "../src/shared/issue-search";
import type { NewWorktreeRequest } from "../src/shared/model";
import { serializeSettings } from "../src/shared/settings";
import { DEFAULT_TAGS } from "../src/shared/worktree-tags";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { quietParts, quietTable } from "./support/phone-page";
import { REAL_TIMBER_TIMEOUT_MS, git, isolatedEnvironment, listedWorktrees, makeRepository, ready, realTimber } from "./support/timber";
import { phonePageFolder } from "./support/phone-page-build";
import { quietUpkeep } from "./support/upkeep";

/*
 * New worktree from an issue or an existing branch (issue 821), end to end: the phone page as it ships, the real
 * bridge on 127.0.0.1, and the installed Timber on a real temporary repository with a bare "origin" that holds a
 * branch the repository has no local branch for. The trackers and the issue lists are stand-ins, since a test has no
 * network. The way in is the + on the repository's header.
 */

setDefaultTimeout(Math.max(REAL_TIMBER_TIMEOUT_MS, 90_000));

let root: string;
let pageFolder: string;
let repository: string;
let listings: RecentListings;
let repositories: RepositoryList;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;
/** What the page asked the stand-in tracker for, and the new worktrees that reached the stand-in `timber new`. */
const listAsked: unknown[] = [];
const created: NewWorktreeRequest[] = [];
/** What the stand-in's list of issues waits for, so a test can look at the page while they are read. */
let listGate: Promise<void> = Promise.resolve();
/** The trackers the stand-in says are set up: one, as most repositories, unless a test sets two. */
let availableTrackers: Array<"github" | "jira"> = ["github"];

const LONG_TITLE = `Make the very long title of this issue wrap and never push the page sideways ${"wordy ".repeat(30)}`;
const issue = (key: string, title: string): SuggestedIssue => ({
	tracker: "github", key, url: `https://github.com/o/r/issues/${key}`, title, status: { name: "Open", category: "open" }, assignee: null,
	worktree: null, pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: "none", generatedBranch: key === "42" ? "GH-42-fix-the-login" : null,
});
const listed: IssueListResult = { ok: true, outcome: "found", issues: [issue("42", "Fix the login"), issue("43", LONG_TITLE)], truncated: false, sprint: null };

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-sources-")));
	pageFolder = await phonePageFolder();
	if (realTimber === null) return;

	repository = makeRepository(root, "repo");
	const remote = join(root, "origin.git");
	git(root, "init", "--bare", "--initial-branch=main", remote);
	git(repository, "remote", "add", "origin", remote);
	git(repository, "push", "-q", "origin", "main");
	git(repository, "switch", "-q", "-c", "topic");
	writeFileSync(join(repository, "topic.txt"), "topic\n");
	git(repository, "add", ".");
	git(repository, "commit", "-q", "-m", "Topic");
	git(repository, "push", "-q", "origin", "topic");
	git(repository, "switch", "-q", "main");
	git(repository, "branch", "-q", "-D", "topic");
	git(repository, "branch", "local-only");

	const environment = isolatedEnvironment(root);
	const reader = createRepositoryReader(async () => ready(realTimber!), environment);
	mkdirSync(join(root, "config"));
	const settingsFile = join(root, "config", "settings.json");
	writeFileSync(settingsFile, serializeSettings({ repositories: [{ path: repository, commonDir: join(repository, ".git") }] }));
	listings = createRecentListings(reader);
	repositories = createRepositoryList({ settingsFile, pickFolder: async () => null, reader: listings, environment, warn: () => {} });
	const holder = createSettingsHolder(settingsFile, () => {});
	const scratch = join(root, "temporary");
	mkdirSync(scratch);
	const real = createWorktreeCommands({
		timber: async () => ready(realTimber!),
		findRepository: async () => null,
		isListed: async path => path === repository,
		environment,
		temporaryRoot: scratch,
	});
	const sidebarTags = createSidebarTags(holder, {});
	const upkeep = quietUpkeep({ repositories, listings, sidebarTags });
	const handlers = quietTable({
		shown: { list: upkeep.list, reload: upkeep.load },
		repositories: { includes: path => repositories.includes(path) },
		// The real `timber open`, so a branch makes a real worktree; a stand-in `timber new`, which an issue would send to the network.
		worktrees: { ...quietParts().worktrees!, open: request => real.open(request), create: async request => (created.push(request), { outcome: "cancelled" }) },
		readBranches: path => readBranches(path),
		reads: {
			listTags: async () => [...DEFAULT_TAGS],
			readIssueTrackers: async () => ({ ok: true, defaultTracker: "github", available: availableTrackers, githubRepository: "o/r", githubProject: null }),
			listIssues: async request => {
				listAsked.push(request);
				await listGate;
				return listed;
			},
			searchIssues: async () => ({ ok: true, outcome: "found", issues: [], truncated: false }),
		},
		sidebarTags,
	});
	mkdirSync(join(root, "store"));
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {},
		pairing: createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Test desktop" }),
	});
});

afterAll(async () => {
	await phone?.close();
	bridge?.stop();
	rmSync(root, { recursive: true, force: true });
});

const screen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const exists = (selector: string) => phone!.evaluate<boolean>(`document.querySelector(${JSON.stringify(selector)}) !== null`);

/** The page, paired, on Workspace with the repository listed. */
async function openWorkspace(): Promise<void> {
	phone = await openPhonePage(bridge!.newOffer().link);
	await screen("confirm");
	await phone.tap(".button-main");
	await screen("workspace");
	await phone.until(`document.querySelector("[data-worktree-path]")`, "the repository's worktree showed");
}

const NAME = "[data-field=name] input";
const box = (selector: string) => phone!.evaluate<{ top: number; bottom: number; height: number }>(`(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { top: box.top, bottom: box.bottom, height: box.height }; })()`);

describe.skipIf(browserPath === null || realTimber === null)("New worktree from a branch or an issue, with the installed Timber", () => {
	test("from the +, a remote branch opens a local branch that tracks it, and no local origin/ branch exists", async () => {
		await openWorkspace();
		expect(git(repository, "for-each-ref", "refs/remotes/origin/topic")).toContain("refs/remotes/origin/topic");
		expect(git(repository, "for-each-ref", "refs/heads/topic")).toBe("");
		await phone!.tap(`[data-new-worktree=${JSON.stringify(repository)}]`);
		await screen("new-worktree");
		// New branch is the mode chosen first, and Existing branch is the other one, in a switch as wide as the form.
		expect(await phone!.evaluate(`[...document.querySelectorAll(".mode-option")].map(option => [option.textContent, option.classList.contains("selected")])`)).toEqual([["New branch", true], ["Existing branch", false]]);
		expect((await box(".mode-option")).height).toBeGreaterThanOrEqual(44);
		await phone!.tap(".mode-option:nth-child(2)");
		await phone!.until(`document.querySelector("[data-branch='origin/topic']")`, "the remote branch was listed");
		expect(await exists("[data-branch='local-only']")).toBe(true);
		expect(await phone!.evaluate<boolean>(`document.querySelector("[data-action=create]").disabled`)).toBe(true);
		await phone!.tap("#branch-filter");
		await phone!.type("topic");
		await phone!.until(`!document.querySelector("[data-branch='local-only']")`, "the filter narrowed the list");
		expect(await phone!.evaluate<number>(`parseFloat(getComputedStyle(document.querySelector("#branch-filter")).fontSize)`)).toBeGreaterThanOrEqual(16);
		expect((await box("[data-branch='origin/topic']")).height).toBeGreaterThanOrEqual(44);
		await phone!.tap("[data-branch='origin/topic']");
		// A pick fills the field and closes the list.
		await phone!.until(`!document.querySelector("[data-branch]")`, "the list closed");
		expect(await phone!.evaluate<string>(`document.querySelector("#branch-filter").value`)).toBe("origin/topic");
		expect(await phone!.evaluate<string>(`document.querySelector("[data-note=remote-branch]").textContent`)).toContain("without the remote's");
		expect(await phone!.evaluate<string>(`document.querySelector("[data-commands=open]").textContent`)).toContain("timber open");
		expect(await phone!.evaluate<string>(`document.querySelector("[data-action=create]").textContent`)).toBe("Open worktree");
		expect(await phone!.evaluate<number>(`document.documentElement.scrollWidth - innerWidth`)).toBeLessThanOrEqual(0);
		// Editing the text opens the list again and drops the pick: only a listed branch can be opened.
		await phone!.evaluate(`(() => { const field = document.querySelector("#branch-filter"); field.focus(); field.setSelectionRange(field.value.length, field.value.length); })()`);
		await phone!.type("x");
		await phone!.until(`document.querySelector("[data-note=branches]")`, "the list opened again and no branch matched");
		expect(await phone!.evaluate<boolean>(`document.querySelector("[data-action=create]").disabled`)).toBe(true);
		await phone!.evaluate(`document.querySelector("#branch-filter").select()`);
		await phone!.type("origin/topic");
		await phone!.until(`document.querySelector("[data-branch='origin/topic']")`, "the branch was listed again");
		await phone!.tap("[data-branch='origin/topic']");
		await phone!.until(`document.querySelector("[data-action=create]").disabled === false`, "the pick was made again");
		await phone!.tap("[data-switch=setup] input");
		await phone!.tap("[data-start=none]");
		await phone!.tap("[data-action=create]");
		await screen("workspace");

		expect(git(repository, "for-each-ref", "--format=%(refname)", "refs/heads")).toContain("refs/heads/topic");
		expect(git(repository, "rev-parse", "--abbrev-ref", "topic@{upstream}").trim()).toBe("origin/topic");
		expect(git(repository, "for-each-ref", "refs/heads/origin")).toBe("");
		expect(listedWorktrees(repository).some(path => path.endsWith("topic"))).toBe(true);
		await phone!.close();
		phone = null;
	});

	test("from the +, tapping an issue fills Name with its branch name, linked and ready to edit, and sends it beside the issue", async () => {
		created.length = 0;
		listAsked.length = 0;
		await openWorkspace();
		const gate = Promise.withResolvers<void>();
		listGate = gate.promise;
		await phone!.tap(`[data-new-worktree=${JSON.stringify(repository)}]`);
		await screen("new-worktree");
		await phone!.until(`document.querySelector(".suggestion-hint").textContent !== ""`, "the page said the issues are being read");
		expect(await exists("[data-issue], .suggestion-list")).toBe(false);
		const tagBefore = await box("[data-field=tag]");
		gate.resolve();
		await phone!.until(`document.querySelector(".suggestion-hint").textContent === ""`, "the issues were read");
		// The hint got shorter, and the fields below it stayed where they were.
		expect(await box("[data-field=tag]")).toEqual(tagBefore);
		await phone!.tap(NAME);
		await phone!.until(`document.querySelector("[data-field=name] .suggestion")`, "the desktop's list of issues showed");
		expect(await exists("[data-chips=tracker], [data-picked], [data-note=not-assigned]")).toBe(false);
		// The list floats over the form: nothing moved, it is bounded in height, and rows are tall enough to tap and wrap long titles.
		expect(await box("[data-field=tag]")).toEqual(tagBefore);
		expect((await box(".suggestion-list")).height).toBeLessThanOrEqual(250);
		expect(await phone!.evaluate<number>(`document.documentElement.scrollWidth - innerWidth`)).toBeLessThanOrEqual(0);
		expect(await phone!.evaluate<boolean>(`[...document.querySelectorAll(".suggestion")].every(row => row.getBoundingClientRect().height >= 44 && row.scrollWidth <= row.clientWidth + 1)`)).toBe(true);
		expect(await phone!.evaluate<number>(`parseFloat(getComputedStyle(document.querySelector(${JSON.stringify(NAME)})).fontSize)`)).toBeGreaterThanOrEqual(16);
		expect(await phone!.evaluate<boolean>(`document.querySelector("[data-action=create]").disabled`)).toBe(true);

		// The list closes when Name loses the keyboard, and on a tap outside.
		await phone!.tap(".worktree-title");
		await phone!.until(`!document.querySelector(".suggestion-list")`, "the list closed on a tap outside");
		await phone!.tap(NAME);
		await phone!.until(`document.querySelector(".suggestion-list")`, "the list opened with the keyboard");
		await phone!.evaluate(`document.activeElement.blur()`);
		await phone!.until(`!document.querySelector(".suggestion-list")`, "the list closed on blur");

		await phone!.tap(NAME);
		await phone!.until(`document.querySelector("[data-field=name] .suggestion")`, "the list opened again");
		await phone!.tap(".suggestion");
		await phone!.until(`!document.querySelector(".suggestion-list")`, "the list closed on a pick");
		expect(await phone!.evaluate<string>(`document.querySelector(${JSON.stringify(NAME)}).value`)).toBe("GH-42-fix-the-login");
		expect(await phone!.evaluate<string>(`document.querySelector(".name-link-issue").textContent`)).toBe("Linked to #42");
		// The keyboard stays, so the name can be edited at once, and editing neither lists nor searches.
		expect(await phone!.evaluate<boolean>(`document.activeElement === document.querySelector(${JSON.stringify(NAME)})`)).toBe(true);
		expect((await box("[data-action=unlink]")).height).toBeGreaterThanOrEqual(44);
		await phone!.evaluate(`document.querySelector(${JSON.stringify(NAME)}).select()`);
		await phone!.type("login");
		await phone!.until(`document.querySelector(".name-link .field-error")`, "a name without the issue's ID was explained");
		expect(await phone!.evaluate<boolean>(`document.querySelector("[data-action=create]").disabled`)).toBe(true);
		expect(await exists(".suggestion-list")).toBe(false);
		await phone!.evaluate(`document.querySelector(${JSON.stringify(NAME)}).select()`);
		await phone!.type("GH-42-login");
		await phone!.until(`!document.querySelector(".name-link .field-error")`, "the name was fine again");
		expect(await phone!.evaluate<number>(`document.documentElement.scrollWidth - innerWidth`)).toBeLessThanOrEqual(0);
		expect(await phone!.evaluate<string>(`document.querySelector("[data-commands=new]").textContent`)).toContain("--branch GH-42-login");
		expect(await phone!.evaluate<string>(`document.querySelector("[data-commands=new]").textContent`)).toContain("github:42");
		// Changing the mode and back keeps the Name and its link.
		await phone!.tap(".mode-option:nth-child(2)");
		await phone!.until(`document.querySelector("#branch-filter")`, "Existing branch showed");
		await phone!.tap(".mode-option:nth-child(1)");
		expect(await phone!.evaluate<string>(`document.querySelector(${JSON.stringify(NAME)}).value`)).toBe("GH-42-login");
		expect(await exists(".name-link")).toBe(true);
		await phone!.tap("[data-switch=setup] input");
		await phone!.tap("[data-start=none]");
		await phone!.tap("[data-action=create]");
		await phone!.until(`document.querySelector("[data-problem=name]")`, "the stand-in's answer showed under the Name field");
		expect(created).toEqual([{ repository, name: "github:42", base: null, branch: "GH-42-login" }]);
		// The failure is the Name's: it never shows under another mode's field.
		await phone!.tap(".mode-option:nth-child(2)");
		await phone!.until(`document.querySelector("#branch-filter")`, "the Branch field showed");
		expect(await exists("[data-problem]")).toBe(false);
		await phone!.tap(".mode-option:nth-child(1)");
		await phone!.until(`document.querySelector("[data-problem=name]")`, "the Name's failure showed again");
		expect(await phone!.evaluate<number>(`window.scrollY`)).toBe(0);
		// An issue Timber names no branch for fills in its selector, and puts the keyboard away.
		await phone!.tap("[data-action=unlink]");
		await phone!.until(`!document.querySelector(".name-link")`, "the link was removed");
		expect(await phone!.evaluate<string>(`document.querySelector("[data-commands=new]").textContent`)).not.toContain("--branch");
		await phone!.evaluate(`document.querySelector(${JSON.stringify(NAME)}).select()`);
		await phone!.type("very long");
		await phone!.until(`document.querySelector(".suggestion")`, "the other issue was listed");
		await phone!.tap(".suggestion");
		await phone!.until(`document.querySelector(${JSON.stringify(NAME)}).value === "github:43"`, "the selector filled Name");
		expect(await exists(".name-link")).toBe(false);
		expect(await phone!.evaluate<boolean>(`document.activeElement === document.querySelector(${JSON.stringify(NAME)})`)).toBe(false);
		// The page asked the desktop for the suggestion lists only, with no filter.
		expect(listAsked.length).toBeGreaterThan(0);
		for (const request of listAsked) expect(Object.keys(request as object).sort()).toEqual(["list", "repository", "tracker"]);
		expect(new Set(listAsked.map(request => (request as { list: string }).list))).toEqual(new Set(["open", "assigned", "my-sprint"]));
		await phone!.close();
		phone = null;
	});

	test("with two trackers set up, Tracker shows with the desktop's Default, and a chosen tracker prefixes the name in the command shown and the request sent", async () => {
		created.length = 0;
		availableTrackers = ["github", "jira"];
		try {
			await openWorkspace();
			await phone!.tap(`[data-new-worktree=${JSON.stringify(repository)}]`);
			await screen("new-worktree");
			await phone!.until(`document.querySelector("select[name=tracker]")`, "the Tracker field showed");
			expect(await phone!.evaluate(`[...document.querySelectorAll("select[name=tracker] option")].map(option => option.textContent)`)).toEqual(["Default (GitHub)", "GitHub", "Jira"]);
			expect((await box("select[name=tracker]")).height).toBeGreaterThanOrEqual(44);
			await phone!.tap(NAME);
			await phone!.type("eng-7");
			// Default passes the name unchanged.
			await phone!.until(`document.querySelector("[data-commands=new]").textContent.includes("eng-7")`, "the command followed the name");
			expect(await phone!.evaluate<string>(`document.querySelector("[data-commands=new]").textContent`)).not.toContain("jira:");
			await phone!.evaluate(`(() => { const select = document.querySelector("select[name=tracker]"); select.value = "jira"; select.dispatchEvent(new Event("change", { bubbles: true })); })()`);
			await phone!.until(`document.querySelector("[data-commands=new]").textContent.includes("jira:eng-7")`, "the command took the tracker");
			await phone!.tap("[data-switch=setup] input");
			await phone!.tap("[data-start=none]");
			await phone!.tap("[data-action=create]");
			await phone!.until(`document.querySelector("[data-problem=name]")`, "the stand-in's answer showed");
			expect(created).toEqual([{ repository, name: "jira:eng-7", base: null }]);
			await phone!.close();
			phone = null;
		} finally {
			availableTrackers = ["github"];
		}
	});
});
