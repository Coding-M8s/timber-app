import { describe, expect, test } from "bun:test";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import type { CleanUpItem } from "../src/mainview/store/clean-up-session";
import { createAppStore } from "../src/mainview/store/store";
import { FINISH_OWN_KEPT } from "../src/mainview/landing-finish";
import type { Landing } from "../src/shared/landing";
import type { LandedClose, LandedCloseAnswer } from "../src/shared/landing-finish";
import type { Worktree } from "../src/shared/model";
import type { DonePreview } from "../src/shared/timber-done";

/* The store's Finish merged branches (issue 1552): the closes first, then Clean up merged's own removals. */

const repository = sampleRepositories[0]!;
const [first, second] = repository.worktrees.filter(worktree => !worktree.primary) as [Worktree, Worktree];
const item = (worktree: Worktree): CleanUpItem => ({ worktree, preview: `preview of ${worktree.path}`, shown: { worktree: { branch: worktree.branch }, options: { keepBranch: false }, review: null } as unknown as DonePreview });
const close: LandedClose[] = [{ branch: first.branch!, number: 12, command: "c" }, { branch: second.branch!, number: 13, command: "c" }];

/** `own`: the branch of the repository's landing, when it has one. */
async function started(answer: LandedCloseAnswer, own?: string) {
	const engine = createMockEngine(sampleRepositories);
	if (own !== undefined) engine.readLanding = async () => ({ id: "1", repository: repository.path, branch: own, phase: "opened" }) as Landing;
	const calls: string[] = [];
	engine.closeLandedPullRequests = async () => {
		calls.push("close");
		return answer;
	};
	engine.applyDone = async request => {
		calls.push(request.path);
		return { outcome: "removed", review: null };
	};
	const store = createAppStore(engine, () => () => {});
	store.start();
	await Bun.sleep(1);
	if (own !== undefined) await store.readLanding(repository.path);
	const finish = (items: CleanUpItem[], pulls = close) => store.finishLanding({ repository: repository.path, id: "1", close: pulls, items });
	const toasts = () => store.getState().toasts.map(toast => [toast.text, toast.problem]);
	return { calls, finish, toasts };
}

describe("finishing a landing in the store", () => {
	test("the pull requests are closed before any removal, and one whose close failed keeps its worktree", async () => {
		const app = await started({ outcome: "done", closed: [second.branch!], failed: [{ branch: first.branch!, message: "No access." }] });
		await app.finish([item(first), item(second)]);
		expect(app.calls).toEqual(["close", second.path]);
		expect(app.toasts()).toContainEqual([`Closed 1 pull request. #12 of ${first.branch} was not closed: No access. Its worktree was left.`, true]);
	});

	test("the landing's own worktree stays while a pull request is not closed, so Finish can be pressed again", async () => {
		const app = await started({ outcome: "done", closed: [], failed: [{ branch: first.branch!, message: "No access." }] }, second.branch!);
		await app.finish([item(first), item(second)], close.slice(0, 1));
		expect(app.calls).toEqual(["close"]);
		expect(app.toasts()).toContainEqual([`#12 of ${first.branch} was not closed: No access. Its worktree was left. ${FINISH_OWN_KEPT}`, true]);
	});

	test("a refused close removes nothing that had a pull request", async () => {
		const app = await started({ outcome: "refused", message: "Not merged." });
		await app.finish([item(first), item(second)], close.slice(0, 1));
		expect(app.calls).toEqual(["close", second.path]);
		expect(app.toasts()).toContainEqual([`#12 of ${first.branch} was not closed: Not merged. Its worktree was left.`, true]);
	});

	test("with nothing to close the engine is not asked, and there is no toast for pull requests", async () => {
		const app = await started({ outcome: "refused", message: "never" });
		await app.finish([item(first)], []);
		expect(app.calls).toEqual([first.path]);
		expect(app.toasts().some(([text]) => String(text).includes("pull request"))).toBe(false);
	});
});
