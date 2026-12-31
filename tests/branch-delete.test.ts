import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBranchDelete } from "../src/bun/branch-delete";
import { createRepositoryTurns } from "../src/bun/repository-turns";
import type { TimberStatus } from "../src/shared/model";
import { windows } from "./support/runtime";
import { REAL_TIMBER_TIMEOUT_MS, readyAt, standIn, standInResultTimber } from "./support/timber";

/**
 * The main process side of the Delete branch dialog (issue 1614), against a
 * stand-in Timber that prints what ./fixtures/timber-branch-delete recorded.
 * The same two commands against a real Timber on a real repository are in
 * ./engine-contract/suites/branch-delete.ts.
 */

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

const REPOSITORY = "/work/sample";
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-branch-delete", name), "utf8");

// The stand-in runs in the repository's folder, which these recordings name as /work/sample.
describe.skipIf(windows)("deleting a branch", () => {
	let work: string;
	let repository: string;
	let scratch: string;
	let printed: string;
	let count = 0;

	beforeAll(() => {
		work = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-branch-delete-")));
		repository = join(work, "sample");
		scratch = join(work, "temporary");
		mkdirSync(repository);
		mkdirSync(scratch);
		printed = fixture("preview-lost.json").replaceAll(REPOSITORY, repository);
	});

	afterEach(() => {
		// Whatever happened, no approval, no result, and no folder for them is left behind.
		expect(readdirSync(scratch)).toEqual([]);
	});

	afterAll(() => rmSync(work, { recursive: true, force: true }));

	/** A main process whose Timber is whatever `timber.path` names at the time. */
	function started(path: string, now?: () => number) {
		const timber = { path, version: "0.5.11" };
		const turns = createRepositoryTurns();
		const branches = createBranchDelete({
			timber: async (): Promise<TimberStatus> => readyAt(timber.version)(timber.path),
			isListed: async asked => asked === repository,
			turns, temporaryRoot: scratch, ...(now ? { now } : {}),
		});
		return { branches, timber, turns };
	}
	const previewing = (act: Parameters<typeof standIn>[2]) => standIn(work, `preview-${++count}`, act);
	const applying = (result: string | null, exitCode = 0) => standInResultTimber(work, `apply-${++count}`, { result: result?.replaceAll(REPOSITORY, repository) ?? null, exitCode });
	const ASKED = () => ({ repository, branch: "spike" });
	const held = async (main: ReturnType<typeof started>) => {
		const answer = await main.branches.preview(ASKED());
		if (answer.outcome !== "previewed") throw new Error(JSON.stringify(answer));
		return { ...ASKED(), preview: answer.id };
	};
	// The fixtures expire at a time of their own, so the clock is set before it.
	const BEFORE = () => (JSON.parse(printed) as { expiresAt: number }).expiresAt - 60_000;

	test("previews in the repository and deletes with what Timber printed, unchanged, once", async () => {
		const preview = previewing({ stdout: printed });
		const main = started(preview.path, BEFORE);
		const request = await held(main);
		expect(preview.notes()).toMatchObject({ arguments: ["__app-branch-delete", "preview", "--keep-review", "--", "spike"], cwd: repository });

		const apply = applying(fixture("result-deleted.json"));
		main.timber.path = apply.path;
		expect(await main.branches.remove(request)).toEqual({ outcome: "deleted" });
		const notes = apply.notes();
		expect(notes.arguments).toEqual(["__app-branch-delete", "apply", "--approval-file", notes.approvalFile!, "--result-file", notes.resultFile!, "--", "spike"]);
		expect(Buffer.from(notes.approval!, "base64").toString("utf8")).toBe(printed);
		expect(await main.branches.remove(request)).toMatchObject({ outcome: "failed", ran: false });
	});

	test("runs nothing for a repository not in the list, a Timber too old, or a preview for another branch", async () => {
		const preview = previewing({ stdout: printed });
		const main = started(preview.path, BEFORE);
		expect(await main.branches.preview({ repository: join(work, "other"), branch: "spike" })).toMatchObject({ outcome: "failed", failure: { command: null } });
		main.timber.version = "0.5.10";
		expect(await main.branches.preview(ASKED())).toEqual({ outcome: "failed", failure: { command: null, diagnostic: "Needs Timber 0.5.11 or newer. This one is 0.5.10. Nothing was run.", output: null } });
		expect(preview.notes()).toBeNull();
		main.timber.version = "0.5.11";
		const request = await held(main);
		expect(await main.branches.remove({ ...request, branch: "other" })).toMatchObject({ outcome: "failed", ran: false });
	});

	test("shows Timber's whole reason for a refusal, however long", async () => {
		const reason = `Branch spike is checked out in the worktree at ${join(work, "x".repeat(400))}. Use timber done to remove that worktree and its branch.`;
		const main = started(previewing({ stderr: `error: ${reason}\n`, exitCode: 1 }).path);
		expect(await main.branches.preview(ASKED())).toMatchObject({ outcome: "failed", failure: { diagnostic: reason } });
	});

	test("shows everything a refusal of several lines printed", async () => {
		const main = started(previewing({ stderr: "warning: one\nerror: two\n", exitCode: 1 }).path);
		expect(await main.branches.preview(ASKED())).toMatchObject({
			outcome: "failed", failure: { diagnostic: expect.stringContaining("Nothing was deleted."), output: { text: "warning: one\nerror: two\n" } },
		});
	});

	test("holds nothing it cannot read", async () => {
		const main = started(previewing({ stdout: "{}" }).path);
		expect(await main.branches.preview(ASKED())).toMatchObject({ outcome: "failed", failure: { diagnostic: expect.stringContaining("reads version 1 only") } });
	});

	test("looks at the expiry once its turn comes, and runs nothing after it", async () => {
		let now = BEFORE();
		const main = started(previewing({ stdout: printed }).path, () => now);
		const request = await held(main);
		const apply = applying(fixture("result-deleted.json"));
		main.timber.path = apply.path;
		const busy = Promise.withResolvers<void>();
		void main.turns.inTurn(repository, () => busy.promise);
		const removal = main.branches.remove(request);
		now += 120_000;
		busy.resolve();
		expect(await removal).toMatchObject({ outcome: "failed", ran: false, failure: { diagnostic: expect.stringContaining("The preview expired.") } });
		expect(() => apply.notes()).toThrow();
	});

	test("does not know what a run that left no result did", async () => {
		const main = started(previewing({ stdout: printed }).path, BEFORE);
		const request = await held(main);
		main.timber.path = applying(null, 1).path;
		expect(await main.branches.remove(request)).toMatchObject({ outcome: "failed", ran: true, failure: { diagnostic: expect.stringContaining("what it did is unknown") } });
	});
});
