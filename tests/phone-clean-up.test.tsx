import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { NO_MERGED_REASON, PULL_REQUESTS_UNREAD_REASON, REPOSITORY_UNAVAILABLE_REASON } from "../src/mainview/clean-up-format";
import { CLEAN_UP_DELETES_REVIEWS_NOTE, CLEAN_UP_REVIEW_SWITCH_LABEL, DONE_EXPIRED_NOTE, DONE_REVIEW_STAYS } from "../src/mainview/done-format";
import { createMockEngine, sampleMergedRepository } from "../src/mainview/engine/mock";
import { createCleanUpSession, readyRows, tickedRows } from "../src/mainview/store/clean-up-session";
import { CLEAN_UP_NOT_CONNECTED, type CleanUpStanding, type CleanUpWorld, cleanUpOff, createPhoneCleanUp } from "../src/phone/clean-up";
import { demoRemovals } from "../src/phone/demo-engine";
import { createFileDrafts, memoryDrafts } from "../src/phone/file-drafts";
import { CleanUpHost, CleanUpMergedRow, CleanUpView, type CleanUpViewProps } from "../src/phone/screens/CleanUpSheet";
import { type CleanUpButtonProps, RemovalNotices, cleanUpButton } from "../src/phone/screens/Removals";
import { noRemovals } from "./support/phone-removals";
import type { Repository } from "../src/shared/model";
import type { PhoneRemovals, RemovalRow, StartRemovals } from "../src/shared/removals";
import { type PullRequest, type PullRequestList, pullRequestOf } from "../src/shared/pull-requests";
import { reviewOptionFor } from "../src/shared/timber-done";
import { PERMISSION_REFUSED } from "../src/shared/phone/settings";
import type { DonePreviewRequest } from "../src/shared/timber-done";
import { unsavedOnPhone } from "../src/shared/unsaved-text";

/** The phone's Clean up merged (issue 1263): its controller over the mock engine, and how each state draws. The real removal is in phone-removal.test.ts. */

const repository = sampleMergedRepository;
const at = (branch: string) => `/work/storefront-worktrees/${branch.replaceAll("/", "-")}`;
const COUPONS = at("feat/coupons");
const CI_CACHE = at("chore/ci-cache");
const CART = at("feat/cart-redesign");
const ROUNDING = at("fix/currency-rounding");
const ignore = () => {};
const pulls = await createMockEngine([repository]).readPullRequests(repository.path);

/** A new object of the same list, as another read answers. */
const readAgain = (): Repository => structuredClone(repository);

const until = async (done: () => boolean) => {
	for (let turn = 0; turn < 200 && !done(); turn++) await new Promise(resolve => setTimeout(resolve, 0));
	if (!done()) throw new Error("It never happened.");
};

/** A sheet over a mock engine, holding what was asked and sent, with the page's clock and connection in the test's hand. */
function sheet() {
	const mock = createMockEngine([structuredClone(repository)]);
	const previewed: DonePreviewRequest[] = [];
	const sent: StartRemovals[] = [];
	const page = { late: 0 };
	const drafts = createFileDrafts(memoryDrafts());
	const engine = () => ({
		previewDone: (request: DonePreviewRequest) => {
			previewed.push(request);
			return mock.previewDone(request);
		},
	});
	const controller = createPhoneCleanUp({ drafts, changed: ignore, send: request => void sent.push(request), now: () => Date.now() + page.late, schedule: () => ignore });
	const world: CleanUpWorld = { engine: engine(), repository, pullRequests: pulls, held: new Set() };
	const keepDraft = (worktree: string) => void drafts.keep({ repository: repository.path, worktree, path: "src/cart.ts" }, { text: "x", base: "", crlf: false, at: 1 });
	const session = () => {
		const standing = controller.read();
		if (standing.kind !== "choosing") throw new Error(`Not choosing: ${standing.kind}`);
		return standing.session;
	};
	const settled = () => until(() => controller.read().kind === "choosing" && session().rows.every(row => row.kind !== "loading"));
	const open = async () => {
		controller.look(world);
		await settled();
	};
	const paths = () => sent.flatMap(request => request.worktrees.map(worktree => worktree.path));
	return { controller, world, engine, previewed, sent, paths, page, drafts, keepDraft, session, settled, open };
}

describe("why the Clean up merged row is off", () => {
	const allowed = { conflicts: true, edits: true, repositories: true, issues: true, sleeping: true, removal: true, landings: true, edit: true };

	test("not connected, then the permission, then the desktop's own reasons", () => {
		expect(cleanUpOff(repository, pulls, allowed, true)).toBeNull();
		expect(cleanUpOff(repository, pulls, null, true)).toBeNull();
		expect(cleanUpOff(repository, pulls, allowed, false)).toBe(CLEAN_UP_NOT_CONNECTED);
		expect(cleanUpOff(repository, pulls, { ...allowed, removal: false, landings: false }, true)).toBe(PERMISSION_REFUSED.removal);
		expect(cleanUpOff(repository, undefined, allowed, true)).toBe(PULL_REQUESTS_UNREAD_REASON);
		expect(cleanUpOff(repository, { ok: false, message: "no" }, allowed, true)).toBe(PULL_REQUESTS_UNREAD_REASON);
		expect(cleanUpOff(repository, { ok: true, worktrees: [] }, allowed, true)).toBe(NO_MERGED_REASON);
		expect(cleanUpOff({ ...repository, available: false }, pulls, allowed, true)).toBe(REPOSITORY_UNAVAILABLE_REASON);
	});

	test("the row says it, and does not open while off", () => {
		const off = renderToStaticMarkup(<CleanUpMergedRow off={NO_MERGED_REASON} busy={false} onChoose={ignore} />);
		expect(off).toContain('aria-disabled="true"');
		expect(off).toContain(NO_MERGED_REASON);
		expect(renderToStaticMarkup(<CleanUpMergedRow off={null} busy={false} onChoose={ignore} />)).toContain('aria-disabled="false"');
		expect(renderToStaticMarkup(<CleanUpMergedRow off={null} busy onChoose={ignore} />)).toContain('aria-disabled="true"');
	});
});

describe("the phone's rows and removals", () => {
	test("the same worktrees are Ready and Skipped as on the desktop, for the same reasons, and the switch starts on", async () => {
		const phone = sheet();
		await phone.open();
		const mock = createMockEngine([structuredClone(repository)]);
		const desktop = createCleanUpSession({
			repository: repository.path,
			candidates: repository.worktrees.filter(worktree => [COUPONS, CI_CACHE, CART, ROUNDING].includes(worktree.path)),
			preview: request => mock.previewDone(request),
			current: path => repository.worktrees.find(worktree => worktree.path === path) ?? null,
			beingRemoved: () => false,
			reviewOf: worktree => reviewOptionFor(pullRequestOf(pulls, worktree.path), worktree.branch, false),
			apply: ignore,
			schedule: () => ignore,
		});
		desktop.start();
		await until(() => desktop.getState().rows.every(row => row.kind !== "loading"));
		const words = (rows: ReturnType<typeof phone.session>["rows"]) => rows.map(row => [row.worktree.path, row.kind, row.kind === "skipped" ? row.reason : null]);
		expect(words(phone.session().rows)).toEqual(words(desktop.getState().rows));
		expect(readyRows(phone.session()).map(row => row.worktree.path)).toEqual([COUPONS, CI_CACHE, ROUNDING]);
		expect(phone.previewed.map(request => request.options.review)).toEqual(["default", "default", "default", "default"]);
		expect(phone.session().deletesReviews).toBe(true);
	});

	test("only ticked Ready rows are sent, each with its own preview, all together", async () => {
		const phone = sheet();
		await phone.open();
		phone.controller.tick(CI_CACHE, false);
		const ids = tickedRows(phone.session()).map(row => row.id);
		expect(phone.controller.remove(new Set())).toBe(true);
		expect(phone.sent).toEqual([{ repository: repository.path, worktrees: [{ path: COUPONS, preview: ids[0]! }, { path: ROUNDING, preview: ids[1]! }] }]);
		expect(phone.controller.remove(new Set())).toBe(false);
		expect(phone.sent).toHaveLength(1);
	});

	test("nothing is sent while a preview is still asked for", () => {
		const phone = sheet();
		phone.controller.look(phone.world);
		expect(phone.controller.remove(new Set())).toBe(false);
		expect(phone.sent).toEqual([]);
	});

	test("an expired preview is never sent", async () => {
		const phone = sheet();
		await phone.open();
		phone.page.late = 11 * 60_000;
		expect(phone.controller.remove(new Set())).toBe(false);
		expect(phone.sent).toEqual([]);
		expect(phone.session().rows.every(row => row.kind === "skipped")).toBe(true);
		expect(phone.session().rows.some(row => row.kind === "skipped" && row.reason === DONE_EXPIRED_NOTE)).toBe(true);
	});

	test("a worktree with unsaved edits on this phone is not sent: left out by its row, and also when they came since it drew", async () => {
		const phone = sheet();
		phone.keepDraft(COUPONS);
		await phone.open();
		expect(phone.controller.blocked(COUPONS)).toBe(unsavedOnPhone(["src/cart.ts"]));
		expect(phone.controller.blocked(CI_CACHE)).toBeNull();
		phone.keepDraft(ROUNDING);
		phone.controller.remove(new Set([COUPONS]));
		expect(phone.paths()).toEqual([CI_CACHE]);
	});

	test("a worktree that waits or is being removed gets no row, and one taken while the sheet is open is not sent", async () => {
		const before = sheet();
		before.controller.look({ ...before.world, held: new Set([COUPONS]) });
		await before.settled();
		expect(before.session().rows.map(row => row.worktree.path)).not.toContain(COUPONS);

		const open = sheet();
		await open.open();
		open.controller.look({ ...open.world, engine: open.world.engine, held: new Set([COUPONS]) });
		open.controller.remove(new Set());
		expect(open.paths()).toEqual([CI_CACHE, ROUNDING]);
	});

	test("after a lost connection new previews wait for the new engine's list and pull requests", async () => {
		const phone = sheet();
		await phone.open();
		phone.controller.tick(CI_CACHE, false);
		phone.controller.look({ ...phone.world, engine: null });
		expect(phone.controller.read()).toEqual({ kind: "unavailable", reason: CLEAN_UP_NOT_CONNECTED, readAgain: false });

		const asked = phone.previewed.length;
		const engine = phone.engine();
		// The old list and pull requests are still drawn.
		phone.controller.look({ ...phone.world, engine });
		expect(phone.controller.read().kind).toBe("reading");
		// The pull requests can answer before the list.
		phone.controller.look({ ...phone.world, engine, pullRequests: undefined });
		phone.controller.look({ ...phone.world, engine, pullRequests: structuredClone(pulls) });
		expect(phone.controller.read().kind).toBe("reading");
		expect(phone.previewed).toHaveLength(asked);
		phone.controller.look({ ...phone.world, engine, repository: readAgain(), pullRequests: structuredClone(pulls) });
		await phone.settled();
		expect(phone.previewed.length).toBeGreaterThan(asked);
		expect(phone.session().unticked.has(CI_CACHE)).toBe(true);
		expect(tickedRows(phone.session()).map(row => row.worktree.path)).not.toContain(CI_CACHE);
	});

	test("a folder that is missing after a reconnect is said, though no pull requests are read for it", async () => {
		const phone = sheet();
		await phone.open();
		phone.controller.look({ ...phone.world, engine: null });
		const engine = phone.engine();
		phone.controller.look({ ...phone.world, engine });
		phone.controller.look({ ...phone.world, engine, repository: { ...repository, available: false, worktrees: [] }, pullRequests: undefined });
		expect(phone.controller.read()).toEqual({ kind: "unavailable", reason: REPOSITORY_UNAVAILABLE_REASON, readAgain: false });
	});

	test("after a reconnect it says when nothing merged is left, or the pull requests could not be read", async () => {
		const phone = sheet();
		await phone.open();
		phone.controller.look({ ...phone.world, engine: null });
		const engine = phone.engine();
		phone.controller.look({ ...phone.world, engine });
		phone.controller.look({ ...phone.world, engine, repository: readAgain(), pullRequests: { ok: false, message: "no" } });
		expect(phone.controller.read()).toEqual({ kind: "unavailable", reason: PULL_REQUESTS_UNREAD_REASON, readAgain: true });
		phone.controller.look({ ...phone.world, engine, repository: readAgain(), pullRequests: { ok: true, worktrees: [] } });
		expect(phone.controller.read()).toEqual({ kind: "unavailable", reason: NO_MERGED_REASON, readAgain: false });
	});

	test("Select none, Select all, and Preview again", async () => {
		const phone = sheet();
		await phone.open();
		phone.controller.tickAll(false);
		expect(tickedRows(phone.session())).toEqual([]);
		phone.controller.remove(new Set());
		expect(phone.sent).toEqual([]);
		phone.controller.tickAll(true);
		expect(tickedRows(phone.session())).toHaveLength(3);
		const asked = phone.previewed.length;
		phone.controller.refresh();
		await phone.settled();
		expect(phone.previewed).toHaveLength(asked * 2);
	});
});

describe("the Clean up merged sheet", () => {
	const view = (standing: CleanUpStanding, change: Partial<CleanUpViewProps> = {}) => renderToStaticMarkup(
		<CleanUpView repository="storefront" standing={standing} runningIn={() => 0} blocked={() => null} onTick={ignore} onTickAll={ignore} onDeletesReviews={ignore} onRefresh={ignore} onReadAgain={ignore} onRemove={ignore} onClose={ignore} {...change} />,
	);
	const button = (markup: string, action: string) => new RegExp(`<button[^>]*data-action="${action}"[^>]*>[^<]*`).exec(markup)?.[0] ?? null;

	test("choosing: Ready and Skipped, the sessions that end, both commands, and Remove for the ticked rows", async () => {
		const phone = sheet();
		await phone.open();
		const markup = view(phone.controller.read(), { runningIn: worktree => worktree.path === CI_CACHE ? 2 : 0 });
		expect(markup).toContain("Ready (3)");
		expect(markup).toContain("Skipped (1)");
		expect(markup).toContain(`data-skipped="${CART}"`);
		expect(markup).toContain("2 sessions are running in it.");
		expect(markup).toContain("Remove ends 2 running sessions");
		expect(markup).toContain("__ide-done preview");
		expect(markup).toContain("__ide-done apply");
		expect(button(markup, "remove")).toContain("Remove 3 worktrees");
		expect(button(markup, "remove")).not.toContain("disabled");
		expect(button(markup, "preview-again")).not.toBeNull();
	});

	test("choosing: a row with edits on this phone says why, is off, and is not counted or commanded", async () => {
		const phone = sheet();
		phone.keepDraft(COUPONS);
		await phone.open();
		const markup = view(phone.controller.read(), { blocked: phone.controller.blocked });
		expect(markup).toContain(unsavedOnPhone(["src/cart.ts"])!);
		expect(button(markup, "remove")).toContain("Remove 2 worktrees");
		const commands = /data-commands="sheet">([^<]*)/.exec(markup)![1]!;
		expect(commands).not.toContain("feat-coupons");
		expect(commands).toContain("chore-ci-cache");
	});

	test("choosing: while previews are asked for, Remove is off and the preview commands already show", () => {
		const phone = sheet();
		phone.controller.look(phone.world);
		const markup = view(phone.controller.read());
		expect(markup).toContain("Asking Timber");
		expect(markup).toContain("__ide-done preview");
		expect(button(markup, "remove")).toContain("disabled");
		expect(button(markup, "preview-again")).toBeNull();
	});

	test("reading, not connected, and unread pull requests", () => {
		const reading = view({ kind: "reading" });
		expect(reading).toContain("Reading the list again");
		expect(button(reading, "read-again")).not.toBeNull();
		const offline = view({ kind: "unavailable", reason: CLEAN_UP_NOT_CONNECTED, readAgain: false });
		expect(offline).toContain(CLEAN_UP_NOT_CONNECTED);
		expect(button(offline, "read-again")).toBeNull();
		expect(button(view({ kind: "unavailable", reason: PULL_REQUESTS_UNREAD_REASON, readAgain: true }), "read-again")).not.toBeNull();
	});

	test("the host draws the sheet, reading until the page is looked at", () => {
		const phone = sheet();
		const markup = renderToStaticMarkup(<CleanUpHost engine={null} repository={repository} pullRequests={pulls} sessions={[]} drafts={phone.drafts} removals={[]} onSend={ignore} onReadAgain={ignore} onClose={ignore} />);
		expect(markup).toContain('data-sheet="clean-up"');
		expect(markup).toContain("Clean up merged worktrees in storefront");
	});
});

describe("the header's button (issue 1346)", () => {
	const allowed = { conflicts: true, edit: true, edits: true, repositories: true, issues: true, sleeping: true, removal: true, landings: true };
	const draw = (over: Partial<CleanUpButtonProps> = {}) => {
		const taps: [string, string | null][] = [];
		const { button, why } = cleanUpButton({
			repository, pullRequests: pulls, removals: [], permissions: allowed, connected: true, asked: null, onTap: (path, off) => void taps.push([path, off]), ...over,
		});
		return { button: renderToStaticMarkup(<>{button}</>), why: renderToStaticMarkup(<>{why}</>), tap: () => (button!.props as { onClick: () => void }).onClick(), taps };
	};
	const row = (path: string): RemovalRow => ({ repository: repository.path, path, status: "waiting" });

	test("says how many merged worktrees no removal has, and is not there at none", () => {
		expect(draw().button).toContain('aria-label="Clean up 4 merged worktrees"');
		expect(draw({ removals: [row(COUPONS), row(CI_CACHE), row(ROUNDING)] }).button).toContain('aria-label="Clean up 1 merged worktree"');
		expect(draw({ removals: repository.worktrees.map(worktree => row(worktree.path)) }).button).toBe("");
		expect(draw({ pullRequests: undefined }).button).toBe("");
		expect(draw({ pullRequests: { ok: false, host: "github", message: "No login." } as unknown as CleanUpButtonProps["pullRequests"] }).button).toBe("");
	});

	test("on, a tap opens; off, it is drawn off and a tap asks for the reason, which shows under its own repository", () => {
		const on = draw();
		on.tap();
		expect(on.taps).toEqual([[repository.path, null]]);
		for (const [over, reason] of [[{ connected: false }, CLEAN_UP_NOT_CONNECTED], [{ permissions: { ...allowed, removal: false, landings: false } }, PERMISSION_REFUSED.removal]] as const) {
			const off = draw(over);
			expect(off.button).toContain('aria-disabled="true"');
			expect(off.why).toBe("");
			off.tap();
			expect(off.taps).toEqual([[repository.path, reason]]);
			expect(draw({ ...over, asked: repository.path }).why).toContain(reason);
			expect(draw({ ...over, asked: "/another" }).why).toBe("");
		}
	});
});

describe("the demo's removals (issue 1346)", () => {
	test("waits, removes one at a time with the mock's own Done, tells the end, and drops it when dismissed", async () => {
		const mock = createMockEngine([structuredClone(repository)]);
		const demo = demoRemovals(mock);
		const told: PhoneRemovals[] = [];
		const stop = demo.onRemovalsChanged(state => void told.push(state));
		const preview = async (path: string) => {
			const result = await mock.previewDone({ repository: repository.path, path, options: { keepBranch: false, keepIgnored: false, base: null, review: "keep" } });
			if (result.outcome !== "previewed") throw new Error(result.failure.diagnostic);
			return { path, preview: result.id };
		};
		const worktrees = [await preview(COUPONS), await preview(CI_CACHE), { path: "/gone", preview: "no-such-preview" }];
		expect(await demo.startRemovals({ repository: repository.path, worktrees })).toEqual({ outcome: "started" });
		await until(() => told.at(-1)?.ended.length === 1);
		const [end] = (await demo.readRemovals()).ended;
		expect([end!.name, end!.removed, end!.failures.map(failure => failure.label)]).toEqual(["storefront", 2, ["/gone"]]);
		expect(told.some(state => state.active.some(each => each.status === "removing"))).toBe(true);
		stop();
		const heard = told.length;
		await demo.dismissRemovals(end!.id);
		expect((await demo.readRemovals()).ended).toEqual([]);
		expect(told).toHaveLength(heard);
	});
});

describe("deleting your own reviews (issue 1531)", () => {
	const draw = (phone: ReturnType<typeof sheet>) => renderToStaticMarkup(
		<CleanUpView repository="storefront" standing={phone.controller.read()} runningIn={() => 0} blocked={() => null} onTick={ignore} onTickAll={ignore} onDeletesReviews={ignore} onRefresh={ignore} onReadAgain={ignore} onRemove={ignore} onClose={ignore} />,
	);
	/** The sample's pull requests with every one changed. */
	const pullsWith = (change: Partial<PullRequest>): PullRequestList => {
		if (!pulls.ok) throw new Error("The mock has pull requests.");
		return { ...pulls, worktrees: pulls.worktrees.map(each => each.outcome === "found" ? { ...each, pullRequest: { ...each.pullRequest, ...change } } : each) };
	};

	test("on, each row that may lose its review says so, and so does the foot", async () => {
		const phone = sheet();
		await phone.open();
		const markup = draw(phone);
		expect(markup).toContain('data-switch="delete-reviews"');
		expect(markup).toContain(CLEAN_UP_REVIEW_SWITCH_LABEL);
		expect(markup.match(/data-review="true"/g)).toHaveLength(3);
		expect(markup).toContain(CLEAN_UP_DELETES_REVIEWS_NOTE);
		expect(markup).not.toContain("--keep-review");
	});

	test("off keeps every review and asks again, Remove waits, and it stays off after a reconnect", async () => {
		const phone = sheet();
		await phone.open();
		phone.previewed.length = 0;
		phone.controller.deleteReviews(false);
		expect(phone.controller.remove(new Set())).toBe(false);
		expect(draw(phone)).toMatch(/data-action="remove" disabled=""/);
		await phone.settled();
		expect(phone.previewed.map(request => request.options.review)).toEqual(["keep", "keep", "keep", "keep"]);
		const markup = draw(phone);
		expect(markup).toContain(DONE_REVIEW_STAYS);
		expect(markup).toContain("--keep-review");
		expect(markup).not.toContain('data-review="true"');

		phone.previewed.length = 0;
		phone.controller.look({ ...phone.world, engine: null });
		const engine = phone.engine();
		phone.controller.look({ ...phone.world, engine });
		phone.controller.look({ ...phone.world, engine, repository: readAgain(), pullRequests: structuredClone(pulls) });
		await phone.settled();
		expect(phone.session().deletesReviews).toBe(false);
		expect(phone.previewed.map(request => request.options.review)).toEqual(["keep", "keep", "keep", "keep"]);
	});

	test("no switch for someone else's pull request or an author not known, and one that did not merge is never deleted", async () => {
		const cases: Partial<PullRequest>[] = [{ viewerIsAuthor: false }, { viewerIsAuthor: null }];
		for (const change of cases) {
			const phone = sheet();
			phone.controller.look({ ...phone.world, pullRequests: pullsWith(change) });
			await phone.settled();
			expect(phone.session().deletesReviews).toBeNull();
			expect(phone.previewed.map(request => request.options.review)).toEqual(["keep", "keep", "keep", "keep"]);
			expect(draw(phone)).not.toContain("data-switch");
		}
		const list = pullsWith({ state: "open" });
		for (const worktree of repository.worktrees) expect(reviewOptionFor(pullRequestOf(list, worktree.path), worktree.branch, false)).toBe("keep");
	});

	test("the option is Timber's own rule for your merged pull request of this branch, and never --delete-review", () => {
		const entry = pullRequestOf(pulls, COUPONS);
		expect(reviewOptionFor(entry, "feat/coupons", false)).toBe("default");
		expect(reviewOptionFor(entry, "another", false)).toBe("keep");
		expect(reviewOptionFor(entry, null, false)).toBe("keep");
		expect(reviewOptionFor(null, "feat/coupons", false)).toBe("keep");
		expect(reviewOptionFor(pullRequestOf(pullsWith({ state: "open" }), COUPONS), "feat/coupons", false)).toBe("keep");
	});
});

describe("what a phone is told of a review that was not deleted (issue 1531)", () => {
	test("a run's end names each worktree and why, and a note of Done stands by itself, with no word of a sidebar", () => {
		const reviews = [
			{ label: "feat/coupons", outcome: { kind: "failed", ref: "refs/timber/reviews/feat/coupons", diagnostic: "The remote refused." } },
			{ label: "chore/ci-cache", outcome: { kind: "kept", reason: "different-commit", diagnostic: null } },
		] as const;
		const ended = [{ id: "1", repository: repository.path, name: "storefront", removed: 2, failures: [], reviews: [...reviews] }];
		const markup = renderToStaticMarkup(<RemovalNotices removals={{ ...noRemovals, ended, notes: ["Removed feat-x. Review not deleted: feat-x."] }} />);
		expect(markup).toContain('data-reviews="true"');
		expect(markup).toContain("feat/coupons (The remote refused)");
		expect(markup).toContain("chore/ci-cache (the pull request merged a different commit");
		expect(markup).toContain("Review not deleted: feat-x.");
		expect(markup).not.toContain("sidebar");
	});
});
