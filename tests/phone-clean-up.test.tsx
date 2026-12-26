import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { NO_MERGED_REASON, PULL_REQUESTS_UNREAD_REASON, REPOSITORY_UNAVAILABLE_REASON } from "../src/mainview/clean-up-format";
import { DONE_EXPIRED_NOTE } from "../src/mainview/done-format";
import { createMockEngine, sampleMergedRepository } from "../src/mainview/engine/mock";
import { createCleanUpSession, readyRows, tickedRows } from "../src/mainview/store/clean-up-session";
import { CLEAN_UP_NOT_CONNECTED, type CleanUpSnapshot, type CleanUpWorld, cleanUpOff, createPhoneCleanUp } from "../src/phone/clean-up";
import { createFileDrafts, memoryDrafts } from "../src/phone/file-drafts";
import { CleanUpHost, CleanUpMergedRow, CleanUpView, type CleanUpViewProps } from "../src/phone/screens/CleanUpSheet";
import { writeUnknown } from "../src/phone/socket-engine";
import type { Repository } from "../src/shared/model";
import { PERMISSION_REFUSED } from "../src/shared/phone/settings";
import type { DoneApplyRequest, DonePreviewRequest } from "../src/shared/timber-done";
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

/** A sheet over a mock engine, holding what was asked, with the page's clock, sight, and connection in the test's hand. */
function sheet() {
	const mock = createMockEngine([structuredClone(repository)]);
	const previewed: DonePreviewRequest[] = [];
	const applied: DoneApplyRequest[] = [];
	const page = { hidden: false, late: 0, ran: 0, during: (_request: DoneApplyRequest): void | Promise<void> => {} };
	const drafts = createFileDrafts(memoryDrafts());
	const engine = () => ({
		previewDone: (request: DonePreviewRequest) => {
			previewed.push(request);
			return mock.previewDone(request);
		},
		applyDone: async (request: DoneApplyRequest) => {
			applied.push(request);
			await page.during(request);
			return mock.applyDone(request);
		},
	});
	const controller = createPhoneCleanUp({ drafts, changed: ignore, hidden: () => page.hidden, onRan: () => void page.ran++, now: () => Date.now() + page.late, schedule: () => ignore });
	const world: CleanUpWorld = { engine: engine(), repository, pullRequests: pulls };
	const keepDraft = (worktree: string) => void drafts.keep({ repository: repository.path, worktree, path: "src/cart.ts" }, { text: "x", base: "", crlf: false, at: 1 });
	const session = () => {
		const { standing } = controller.read();
		if (standing.kind !== "choosing") throw new Error(`Not choosing: ${standing.kind}`);
		return standing.session;
	};
	const settled = () => until(() => controller.read().standing.kind === "choosing" && session().rows.every(row => row.kind !== "loading"));
	const open = async () => {
		controller.look(world);
		await settled();
	};
	const statuses = () => controller.read().run?.rows.map(row => [row.worktree.path, row.status.kind]);
	const ran = () => until(() => controller.read().run?.running === false);
	return { controller, world, engine, previewed, applied, page, drafts, keepDraft, session, settled, open, statuses, ran };
}

describe("why the Clean up merged row is off", () => {
	const allowed = { conflicts: true, edits: true, repositories: true, issues: true, sleeping: true, removal: true, edit: true, wake: true };

	test("not connected, then the permission, then the desktop's own reasons", () => {
		expect(cleanUpOff(repository, pulls, allowed, true)).toBeNull();
		expect(cleanUpOff(repository, pulls, null, true)).toBeNull();
		expect(cleanUpOff(repository, pulls, allowed, false)).toBe(CLEAN_UP_NOT_CONNECTED);
		expect(cleanUpOff(repository, pulls, { ...allowed, removal: false }, true)).toBe(PERMISSION_REFUSED.removal);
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
	test("the same worktrees are Ready and Skipped as on the desktop, for the same reasons, and every preview keeps the review", async () => {
		const phone = sheet();
		await phone.open();
		const mock = createMockEngine([structuredClone(repository)]);
		const desktop = createCleanUpSession({
			repository: repository.path,
			candidates: repository.worktrees.filter(worktree => [COUPONS, CI_CACHE, CART, ROUNDING].includes(worktree.path)),
			preview: request => mock.previewDone(request),
			current: path => repository.worktrees.find(worktree => worktree.path === path) ?? null,
			beingRemoved: () => false,
			apply: ignore,
			schedule: () => ignore,
		});
		desktop.start();
		await until(() => desktop.getState().rows.every(row => row.kind !== "loading"));
		const words = (rows: ReturnType<typeof phone.session>["rows"]) => rows.map(row => [row.worktree.path, row.kind, row.kind === "skipped" ? row.reason : null]);
		expect(words(phone.session().rows)).toEqual(words(desktop.getState().rows));
		expect(readyRows(phone.session()).map(row => row.worktree.path)).toEqual([COUPONS, CI_CACHE, ROUNDING]);
		expect(phone.previewed.map(request => request.options.review)).toEqual(["keep", "keep", "keep", "keep"]);
		expect(phone.session().deletesReviews).toBeNull();
	});

	test("only ticked Ready rows are removed, each with its own preview, and one failure does not stop the others", async () => {
		const phone = sheet();
		await phone.open();
		phone.controller.tick(CI_CACHE, false);
		const ids = tickedRows(phone.session()).map(row => row.id);
		phone.controller.remove(new Set());
		await phone.ran();
		expect(phone.applied.map(request => [request.path, request.preview])).toEqual([[COUPONS, ids[0]!], [ROUNDING, ids[1]!]]);
		expect(phone.statuses()).toEqual([[COUPONS, "removed"], [ROUNDING, "failed"]]);
		expect(phone.controller.read().standing.kind).toBe("ended");
		expect(phone.page.ran).toBe(1);
	});

	test("nothing is removed while a preview is still asked for", () => {
		const phone = sheet();
		phone.controller.look(phone.world);
		phone.controller.remove(new Set());
		expect(phone.applied).toEqual([]);
		expect(phone.controller.read().run).toBeNull();
	});

	test("an expired preview is never applied: not at the press, and not when its turn comes", async () => {
		const before = sheet();
		await before.open();
		before.page.late = 11 * 60_000;
		before.controller.remove(new Set());
		expect(before.applied).toEqual([]);
		expect(before.session().rows.every(row => row.kind === "skipped")).toBe(true);

		const during = sheet();
		await during.open();
		during.page.during = () => void (during.page.late = 11 * 60_000);
		during.controller.remove(new Set());
		await during.ran();
		expect(during.applied.map(request => request.path)).toEqual([COUPONS]);
		expect(during.controller.read().run!.rows.slice(1).map(row => row.status)).toEqual(Array(2).fill({ kind: "failed", problem: DONE_EXPIRED_NOTE }));
	});

	test("a worktree with unsaved edits on this phone is not removed: left out at the press, and refused when one comes later", async () => {
		const phone = sheet();
		phone.keepDraft(COUPONS);
		await phone.open();
		expect(phone.controller.blocked(COUPONS)).toBe(unsavedOnPhone(["src/cart.ts"]));
		expect(phone.controller.blocked(CI_CACHE)).toBeNull();
		phone.page.during = request => {
			if (request.path === CI_CACHE) phone.keepDraft(ROUNDING);
		};
		phone.controller.remove(new Set([COUPONS]));
		await phone.ran();
		expect(phone.applied.map(request => request.path)).toEqual([CI_CACHE]);
		expect(phone.controller.read().run!.rows.map(row => [row.worktree.path, row.status])).toEqual([[CI_CACHE, { kind: "removed" }], [ROUNDING, { kind: "failed", problem: unsavedOnPhone(["src/cart.ts"])! }]]);
	});

	test("after a lost connection no further removal starts, and new previews wait for the new engine's list and pull requests", async () => {
		const phone = sheet();
		await phone.open();
		phone.controller.tick(CI_CACHE, false);
		phone.page.during = () => {
			phone.controller.look({ ...phone.world, engine: null });
			throw new Error(writeUnknown("The connection was lost."));
		};
		phone.controller.remove(new Set());
		await phone.ran();
		expect(phone.statuses()).toEqual([[COUPONS, "unheard"], [ROUNDING, "not-started"]]);
		expect(phone.applied).toHaveLength(1);
		expect(phone.controller.read().standing).toEqual({ kind: "unavailable", reason: CLEAN_UP_NOT_CONNECTED, readAgain: false });

		const asked = phone.previewed.length;
		const engine = phone.engine();
		// The old list and pull requests are still drawn.
		phone.controller.look({ ...phone.world, engine });
		expect(phone.controller.read().standing.kind).toBe("reading");
		// The pull requests can answer before the list.
		phone.controller.look({ ...phone.world, engine, pullRequests: undefined });
		phone.controller.look({ ...phone.world, engine, pullRequests: structuredClone(pulls) });
		expect(phone.controller.read().standing.kind).toBe("reading");
		expect(phone.previewed).toHaveLength(asked);
		phone.controller.look({ engine, repository: readAgain(), pullRequests: structuredClone(pulls) });
		await phone.settled();
		expect(phone.previewed.length).toBeGreaterThan(asked);
		expect(phone.session().unticked.has(CI_CACHE)).toBe(true);
		expect(tickedRows(phone.session()).map(row => row.worktree.path)).not.toContain(CI_CACHE);
		expect(phone.controller.read().run!.rows).toHaveLength(2);
	});

	test("a removal that got no answer stops the run, also before the page hears that the connection went", async () => {
		const phone = sheet();
		await phone.open();
		phone.page.during = () => {
			throw new Error(writeUnknown("The connection was lost."));
		};
		phone.controller.remove(new Set());
		await phone.ran();
		expect(phone.statuses()).toEqual([[COUPONS, "unheard"], [CI_CACHE, "not-started"], [ROUNDING, "not-started"]]);
		expect(phone.applied).toHaveLength(1);
		phone.controller.look({ ...phone.world, engine: null });
		expect(phone.controller.read().standing.kind).toBe("unavailable");
	});

	test("a folder that is missing after a reconnect is said, though no pull requests are read for it", async () => {
		const phone = sheet();
		await phone.open();
		phone.controller.look({ ...phone.world, engine: null });
		const engine = phone.engine();
		phone.controller.look({ ...phone.world, engine });
		phone.controller.look({ engine, repository: { ...repository, available: false, worktrees: [] }, pullRequests: undefined });
		expect(phone.controller.read().standing).toEqual({ kind: "unavailable", reason: REPOSITORY_UNAVAILABLE_REASON, readAgain: false });
	});

	test("after a reconnect it says when nothing merged is left, or the pull requests could not be read", async () => {
		const phone = sheet();
		await phone.open();
		phone.controller.look({ ...phone.world, engine: null });
		const engine = phone.engine();
		phone.controller.look({ ...phone.world, engine });
		phone.controller.look({ engine, repository: readAgain(), pullRequests: { ok: false, message: "no" } });
		expect(phone.controller.read().standing).toEqual({ kind: "unavailable", reason: PULL_REQUESTS_UNREAD_REASON, readAgain: true });
		phone.controller.look({ engine, repository: readAgain(), pullRequests: { ok: true, worktrees: [] } });
		expect(phone.controller.read().standing).toEqual({ kind: "unavailable", reason: NO_MERGED_REASON, readAgain: false });
	});

	test("a page out of sight stops the run, also when it is back before the removal answers, and new previews wait for that answer", async () => {
		const phone = sheet();
		await phone.open();
		let answer = ignore;
		phone.page.during = () => new Promise<void>(resolve => void (answer = resolve));
		phone.controller.remove(new Set());
		await until(() => phone.applied.length === 1);
		phone.page.hidden = true;
		phone.controller.interrupt();
		phone.page.hidden = false;
		const asked = phone.previewed.length;
		phone.controller.shown();
		expect(phone.controller.read().standing.kind).toBe("running");
		expect(phone.previewed).toHaveLength(asked);
		answer();
		await phone.ran();
		await phone.settled();
		expect(phone.statuses()).toEqual([[COUPONS, "removed"], [CI_CACHE, "not-started"], [ROUNDING, "not-started"]]);
		expect(phone.applied).toHaveLength(1);
		expect(phone.session().rows.map(row => row.worktree.path)).not.toContain(COUPONS);
	});

	test("a run that ends while the page is out of sight asks for previews once it is back", async () => {
		const phone = sheet();
		await phone.open();
		phone.page.during = () => {
			phone.page.hidden = true;
		};
		phone.controller.remove(new Set());
		await phone.ran();
		expect(phone.controller.read().standing.kind).toBe("reading");
		phone.page.hidden = false;
		phone.controller.shown();
		await phone.settled();
	});

	test("a sheet that is gone starts nothing more", async () => {
		const phone = sheet();
		await phone.open();
		phone.page.during = () => phone.controller.dispose();
		phone.controller.remove(new Set());
		await phone.ran();
		expect(phone.applied).toHaveLength(1);
		expect(phone.statuses()!.map(([, status]) => status)).toEqual(["removed", "not-started", "not-started"]);
	});

	test("Select none, Select all, and Preview again", async () => {
		const phone = sheet();
		await phone.open();
		phone.controller.tickAll(false);
		expect(tickedRows(phone.session())).toEqual([]);
		phone.controller.remove(new Set());
		expect(phone.applied).toEqual([]);
		phone.controller.tickAll(true);
		expect(tickedRows(phone.session())).toHaveLength(3);
		const asked = phone.previewed.length;
		phone.controller.refresh();
		await phone.settled();
		expect(phone.previewed).toHaveLength(asked * 2);
	});
});

describe("the Clean up merged sheet", () => {
	const view = (snapshot: CleanUpSnapshot, change: Partial<CleanUpViewProps> = {}) => renderToStaticMarkup(
		<CleanUpView repository="storefront" snapshot={snapshot} runningIn={() => 0} blocked={() => null} onTick={ignore} onTickAll={ignore} onRefresh={ignore} onReadAgain={ignore} onRemove={ignore} onClose={ignore} {...change} />,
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
		const reading = view({ run: null, standing: { kind: "reading" } });
		expect(reading).toContain("Reading the list again");
		expect(button(reading, "read-again")).not.toBeNull();
		const offline = view({ run: null, standing: { kind: "unavailable", reason: CLEAN_UP_NOT_CONNECTED, readAgain: false } });
		expect(offline).toContain(CLEAN_UP_NOT_CONNECTED);
		expect(button(offline, "read-again")).toBeNull();
		expect(button(view({ run: null, standing: { kind: "unavailable", reason: PULL_REQUESTS_UNREAD_REASON, readAgain: true } }), "read-again")).not.toBeNull();
	});

	const rows = repository.worktrees.slice(1, 4);

	test("a run shows how far it is, and it cannot be closed", () => {
		const markup = view({ run: { running: true, rows: [{ worktree: rows[0]!, status: { kind: "removed" } }, { worktree: rows[1]!, status: { kind: "removing" } }, { worktree: rows[2]!, status: { kind: "waiting" } }] }, standing: { kind: "running" } });
		expect(markup).toContain("Removing 2 of 3.");
		expect(button(markup, "cancel")).toContain("disabled");
		expect(markup).not.toContain('data-run="stopped"');
	});

	test("an ended run says how many went, why any failed, and which never started", () => {
		const markup = view({ run: { running: false, rows: [{ worktree: rows[0]!, status: { kind: "removed" } }, { worktree: rows[1]!, status: { kind: "failed", problem: "Timber refused." } }, { worktree: rows[2]!, status: { kind: "not-started" } }] }, standing: { kind: "ended" } });
		expect(markup).toContain("Removed 1 of 3 merged worktrees from storefront.");
		expect(markup).toContain("Timber refused.");
		expect(markup).toContain("1 was not started");
		expect(button(markup, "cancel")).toContain("Close");
		expect(button(markup, "cancel")).not.toContain("disabled");
	});

	test("the host draws the sheet, reading until the page is looked at", () => {
		const phone = sheet();
		const markup = renderToStaticMarkup(<CleanUpHost engine={null} repository={repository} pullRequests={pulls} sessions={[]} drafts={phone.drafts} onReadAgain={ignore} onClose={ignore} />);
		expect(markup).toContain('data-sheet="clean-up"');
		expect(markup).toContain("Clean up merged worktrees in storefront");
	});
});
