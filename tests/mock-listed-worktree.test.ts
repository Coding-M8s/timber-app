import { describe, expect, test } from "bun:test";
import { createMockEngine, sampleRepositories, sampleStatesRepository } from "../src/mainview/engine/mock";
import { SAMPLE_BITBUCKET_BOT, sampleBots } from "../src/mainview/engine/mock-bots";
import { indexCommand } from "../src/shared/index-writes";
import type { Repository } from "../src/shared/model";
import { DEFAULT_DONE_OPTIONS } from "../src/shared/timber-done";

/**
 * The mock's refusals of a worktree that is not listed, for the requests the
 * engine contract suite cannot ask (tests/engine-contract/suites/listed-worktrees.ts),
 * each ended as the main process ends it (issues 1405 and 1428).
 */
const sample = sampleRepositories[0]!;
const repository = sample.path;
const linked = sample.worktrees.find(worktree => !worktree.primary && worktree.pathExists && worktree.branch !== null)!;

type Mock = ReturnType<typeof createMockEngine>;
const file = { area: "untracked" as const, path: "new.txt", previousPath: null };
const changed = { area: "unstaged" as const, path: "src/index.ts", previousPath: null };

/** The app ends a refused backup with this too (src/bun/backups.ts). */
const after = (name: string) => name === "backupPausedRebase" ? " Nothing was run." : "";

const requests: [name: string, consequence: string, ask: (engine: Mock, worktree: string) => Promise<unknown>][] = [
	["discardFiles", "Nothing was discarded.", (engine, worktree) => engine.discardFiles({ repository, worktree, files: [file], shown: indexCommand("stage", [file], true).args })],
	["commitStaged", "Nothing was committed.", (engine, worktree) => engine.commitStaged({ repository, worktree, message: "Words", shown: ["commit"] })],
	["generateText", "Nothing was generated.", (engine, worktree) => engine.generateText({ id: "words", kind: "commit", repository, worktree, base: null, shown: [] })],
	["readFileDiff", "No changes were read.", (engine, worktree) => engine.readFileDiff({ repository, worktree, compare: "uncommitted", file: changed })],
	["readChangedFile", "No changes were read.", (engine, worktree) => engine.readChangedFile({ repository, worktree, compare: "uncommitted", file: changed })],
	["readWorktreeFile", "The file was not read.", (engine, worktree) => engine.readWorktreeFile({ repository, worktree, path: "README.md" })],
	["readImageFile", "The file was not read.", (engine, worktree) => engine.readImageFile({ repository, worktree, path: "logo.png" })],
	["writeWorktreeFile", "Nothing was saved.", (engine, worktree) => engine.writeWorktreeFile({ repository, worktree, path: "README.md", text: "Words", expected: null })],
	["createWorktreeFile", "Nothing was made.", (engine, worktree) => engine.createWorktreeFile({ repository, worktree, path: "new.txt" })],
	["listWorktreeFolder", "The folder was not listed.", (engine, worktree) => engine.listWorktreeFolder({ repository, worktree, folder: "", ignored: false })],
	["listWorktreeFiles", "The files were not listed.", (engine, worktree) => engine.listWorktreeFiles({ repository, worktree, ignored: false })],
	["searchWorktreeText", "The files were not searched.", (engine, worktree) => engine.searchWorktreeText({ repository, worktree, query: "words" })],
	["blameLine", "Git was not asked about the line.", (engine, worktree) => engine.blameLine({ repository, worktree, path: "README.md", line: 1, text: "Words" })],
	["rebaseWorktree", "Nothing was run.", (engine, worktree) => engine.rebaseWorktree({ repository, worktree, onto: null })],
	["setWorktreeBase", "Nothing was run.", (engine, worktree) => engine.setWorktreeBase({ repository, worktree, base: "main" })],
	["createPullRequest", "Nothing was run.", (engine, worktree) => engine.createPullRequest({ repository, worktree, title: "Words", body: "", base: null, draft: false, reviewers: [] })],
	["runSyncAction", "Nothing was run.", (engine, worktree) => engine.runSyncAction({ repository, worktree, action: "pull", target: { remote: "origin", upstreamRef: "refs/remotes/origin/main" } })],
	["previewDone", "Nothing was run.", (engine, worktree) => engine.previewDone({ repository, path: worktree, options: DEFAULT_DONE_OPTIONS })],
	["backupPausedRebase", "Nothing was backed up.", (engine, worktree) => engine.backupPausedRebase({ repository, worktree })],
	["showInFileManager", "No file manager was opened.", (engine, worktree) => engine.showInFileManager({ repository, worktree })],
	["readPullRequestComments", "No review comments were read.", (engine, worktree) => engine.readPullRequestComments({ repository, worktree })],
];

/** The sample, with `linked`'s folder gone. */
const gone = (): Repository[] => sampleRepositories.map(each => each.path !== repository ? each : {
	...each, worktrees: each.worktrees.map(worktree => worktree.path !== linked.path ? worktree : { ...worktree, pathExists: false }),
});

describe("the mock engine's refusal of a worktree", () => {
	test.each(requests)("%s: not listed", async (name, consequence, ask) => {
		const answer = JSON.stringify(await ask(createMockEngine(), "/nowhere"));
		expect(answer).toContain(JSON.stringify(`Timber lists no worktree at /nowhere in ${repository}. ${consequence} Refresh the list.${after(name)}`));
	});

	// Not the Done preview: Done also removes a worktree whose folder is gone.
	test.each(requests.filter(([name]) => name !== "previewDone"))("%s: its folder is gone", async (name, consequence, ask) => {
		const answer = JSON.stringify(await ask(createMockEngine(gone()), linked.path));
		expect(answer).toContain(JSON.stringify(`The folder ${linked.path} is missing. ${consequence}${after(name)}`));
	});

	test.each(requests)("%s: Timber could not list the worktrees", async (name, consequence, ask) => {
		const engine = createMockEngine();
		engine.failTimber(repository, "boom");
		const answer = JSON.stringify(await ask(engine, linked.path));
		const ending = consequence.charAt(0).toLowerCase() + consequence.slice(1, -1);
		expect(answer).toContain(JSON.stringify(`Timber could not list the worktrees of ${repository}, so ${ending}: boom${after(name)}`));
	});

	test("a terminal is refused for a folder that is gone, and for a failed listing", async () => {
		const request = { repository, worktree: linked.path, cols: 80, rows: 24 };
		expect(await createMockEngine(gone()).openTerminal(request)).toEqual({ outcome: "not-listed", message: `The folder ${linked.path} is missing. No terminal was started.` });
		const engine = createMockEngine();
		engine.failTimber(repository, "boom");
		expect(await engine.openTerminal(request)).toEqual({ outcome: "not-listed", message: `Timber could not list the worktrees of ${repository}, so no terminal was started: boom` });
	});
});

/** A bot opens a pull request only for a worktree it took, so each case takes one and then loses it (issue 1428). */
describe("the mock engine's refusal of a bot's pull request", () => {
	const billing = "/work/billing";
	const consequence = "No pull request was opened.";
	/** The sample list with billing in it, as it is before any take. */
	const withBilling = [...sampleRepositories, sampleStatesRepository];

	/** The sample pr bot's worktree, taken, with no commits ahead of its base. */
	async function took() {
		const engine = createMockEngine(withBilling);
		const list = sampleBots(billing);
		if (list.state !== "listed") throw new Error("No sample bots.");
		const bot = list.bots.find(each => each.name === SAMPLE_BITBUCKET_BOT)!;
		await engine.approveBot(billing, bot.name, bot.digest, bot.workflowDigest);
		await engine.setBotEnabled(billing, bot.name, true);
		const take = await engine.takeBot(billing, bot.name, "PAY-7");
		if (take.outcome !== "taken") throw new Error(`Not taken: ${take.outcome}`);
		const request = { repository: billing, worktree: take.worktree.path };
		engine.setBotCommitsAhead(request.worktree, 0);
		// While it is listed, no commits is the answer the refusals below take the place of.
		expect((await engine.openBotPullRequest(request)).outcome).toBe("no-commits");
		return { engine, request };
	}

	test("not listed", async () => {
		const { engine, request } = await took();
		engine.setRepositories(withBilling);
		expect(await engine.openBotPullRequest(request)).toEqual({ outcome: "failed", message: `Timber lists no worktree at ${request.worktree} in ${billing}. ${consequence} Refresh the list.` });
	});

	test("its folder is gone", async () => {
		const { engine, request } = await took();
		engine.setRepositories((await engine.listRepositories()).map(each => ({
			...each, worktrees: each.worktrees.map(worktree => worktree.path !== request.worktree ? worktree : { ...worktree, pathExists: false }),
		})));
		expect(await engine.openBotPullRequest(request)).toEqual({ outcome: "failed", message: `The folder ${request.worktree} is missing. ${consequence}` });
	});

	test("Timber could not list the worktrees", async () => {
		const { engine, request } = await took();
		engine.failTimber(billing, "boom");
		expect(await engine.openBotPullRequest(request)).toEqual({ outcome: "failed", message: `Timber could not list the worktrees of ${billing}, so no pull request was opened: boom` });
	});
});
