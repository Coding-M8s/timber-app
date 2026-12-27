import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { EMPTY_GROUP_REASON, GROUP_PULL_REQUESTS_UNREAD_REASON, GROUP_UNAVAILABLE_REASON, NO_MERGED_IN_GROUP_REASON, OVER_LIMIT_REASON, groupCleanUpUnavailableReason, mergedCandidates } from "../src/mainview/clean-up-format";
import { CLEAN_UP_LIMIT } from "../src/shared/removals";
import { CleanUpMergedGroupDialogView, openGroupCleanUp, removeTicked, sectionsNow } from "../src/mainview/components/CleanUpMergedGroupDialog";
import { createMockEngine, sampleMergedAdminRepository, sampleMergedRepository, sampleRepositories, sampleUnavailableRepository } from "../src/mainview/engine/mock";
import { paletteEntries, rowTarget } from "../src/mainview/palette";
import { groupMenuItems } from "../src/mainview/repository-menu-format";
import { createCleanUpSession, previewedRows, readyRows, sharePreviews, tickedRows } from "../src/mainview/store/clean-up-session";
import { type AppStore, createAppStore } from "../src/mainview/store/store";
import { groupCleanUpMenuItem } from "../src/mainview/worktree-menu-format";
import type { Repository } from "../src/shared/model";
import { defaultPreferences } from "../src/shared/preferences";
import type { PullRequestList } from "../src/shared/pull-requests";
import { type RepositoryGroup, itemsInGroup } from "../src/shared/repository-groups";
import { DEFAULT_DONE_OPTIONS, type DonePreviewRequest, type DonePreviewResult, describeDoneApply } from "../src/shared/timber-done";
import { emptySidebarTags } from "../src/shared/worktree-tags";

/**
 * Clean up merged for a whole group (issue 690): the group's menu and the
 * palette offer it when a repository in the group or its subgroups, at any
 * depth, has a merged worktree, and one dialog holds a section per such
 * repository, over the mock engine.
 */

const settle = () => Bun.sleep(0);
const STOREFRONT = sampleMergedRepository.path;
const ADMIN = sampleMergedAdminRepository.path;
const TIMBER = "/work/timber";
const API = "/work/api-server";

// Shop holds timber (nothing merged), storefront, and a repository whose folder is gone; Admin, inside it, holds storefront-admin.
const GROUPS: RepositoryGroup[] = [
	{ id: "shop", name: "Shop" },
	{ id: "admin", name: "Admin", parent: "shop" },
	{ id: "clients", name: "Clients" },
	{ id: "quiet", name: "Quiet" },
];
const MEMBERSHIP: Record<string, string> = {
	[TIMBER]: "shop",
	[STOREFRONT]: "shop",
	[sampleUnavailableRepository.path]: "shop",
	[ADMIN]: "admin",
	[API]: "clients",
};

async function startedStore() {
	const engine = createMockEngine([...sampleRepositories, sampleMergedRepository, sampleMergedAdminRepository, sampleUnavailableRepository], undefined, {
		sidebar: { tags: defaultPreferences().tags, sidebarTags: emptySidebarTags(), groups: GROUPS, membership: MEMBERSHIP },
	});
	const applied: string[] = [];
	let running = 0;
	let most = 0;
	const applyDone = engine.applyDone;
	engine.applyDone = async request => {
		applied.push(request.path);
		running++;
		most = Math.max(most, running);
		try {
			return await applyDone(request);
		} finally {
			running--;
		}
	};
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	await settle();
	return { store, engine, applied, most: () => most };
}

const listedIn = (store: AppStore, repository: string, path: string) => store.getState().repositories.find(candidate => candidate.path === repository)?.worktrees.some(worktree => worktree.path === path) ?? false;
const named = (paths: readonly { path: string }[]) => paths.map(item => item.path);

describe("which repositories a group's Clean up merged is about", () => {
	test("every repository in the group and its subgroups, in the order the sidebar shows them", async () => {
		const { store } = await startedStore();
		const { repositories, repositoryGroups } = store.getState();
		expect(named(itemsInGroup(repositories, repositoryGroups, "shop"))).toEqual([TIMBER, STOREFRONT, sampleUnavailableRepository.path, ADMIN]);
		expect(named(itemsInGroup(repositories, repositoryGroups, "admin"))).toEqual([ADMIN]);
		expect(itemsInGroup(repositories, repositoryGroups, "quiet")).toEqual([]);
		expect(itemsInGroup(repositories, repositoryGroups, "nowhere")).toEqual([]);
	});

	test("it can run once one of them has a merged worktree, and says why otherwise", async () => {
		const { store } = await startedStore();
		const { repositories, pullRequests } = store.getState();
		const pick = (...paths: string[]) => repositories.filter(repository => paths.includes(repository.path));
		expect(groupCleanUpUnavailableReason(pick(TIMBER, STOREFRONT), pullRequests)).toBeNull();
		expect(groupCleanUpUnavailableReason([], pullRequests)).toBe(EMPTY_GROUP_REASON);
		expect(groupCleanUpUnavailableReason(pick(sampleUnavailableRepository.path), pullRequests)).toBe(GROUP_UNAVAILABLE_REASON);
		expect(groupCleanUpUnavailableReason(pick(TIMBER), pullRequests)).toBe(NO_MERGED_IN_GROUP_REASON);
		// Pull requests not read yet are not the same as none merged.
		expect(groupCleanUpUnavailableReason(pick(TIMBER, STOREFRONT), {})).toBe(GROUP_PULL_REQUESTS_UNREAD_REASON);
		const failed: PullRequestList = { ok: false, reason: "failed", diagnostic: "No network." } as unknown as PullRequestList;
		expect(groupCleanUpUnavailableReason(pick(STOREFRONT), { [STOREFRONT]: failed })).toBe(GROUP_PULL_REQUESTS_UNREAD_REASON);
	});

	test("the group's menu has it first, enabled only when it can run, and the menu is as before without it", async () => {
		const { store } = await startedStore();
		const { repositories, repositoryGroups, pullRequests } = store.getState();
		const item = (id: string) => groupCleanUpMenuItem(itemsInGroup(repositories, repositoryGroups, id), pullRequests);
		const shop = groupMenuItems(GROUPS, "shop", null, item("shop"));
		expect(shop[0]).toMatchObject({ id: "clean-up-merged", label: "Clean up merged", disabled: false, note: null, choice: { kind: "clean-up-merged" } });
		expect(shop.slice(1).map(entry => entry.id)).toEqual(groupMenuItems(GROUPS, "shop", null).map(entry => entry.id));
		expect(groupMenuItems(GROUPS, "admin", null, item("admin"))[0]).toMatchObject({ disabled: false });
		expect(groupMenuItems(GROUPS, "quiet", null, item("quiet"))[0]).toMatchObject({ disabled: true, note: EMPTY_GROUP_REASON, description: null });
		expect(groupMenuItems(GROUPS, "quiet", null)[0]!.id).toBe("rename");
	});

	test("the palette lists one entry per group that can run it, named as the sidebar names the group", async () => {
		const { store } = await startedStore();
		const entries = paletteEntries(store.getState()).filter(entry => entry.id.startsWith("action:clean-up-group:"));
		expect(entries.map(entry => [entry.label, entry.section, entry.detail, entry.disabledReason])).toEqual([
			["Clean up merged in Shop", "app", "6 merged", null],
			["Clean up merged in Shop › Admin", "app", "2 merged", null],
			["Clean up merged in Clients", "app", `${mergedCandidates(store.getState().repositories.find(repository => repository.path === API)!, store.getState().pullRequests[API]).length} merged`, null],
		]);
		expect(entries[0]!.action).toEqual({ kind: "dialog", request: { kind: "clean-up-merged-group", group: "shop" } });
		// About no one repository, so a row names none.
		expect(rowTarget(entries[0]!, null, false, false)).toBeNull();
		// Each repository keeps its own entry.
		expect(paletteEntries(store.getState()).filter(entry => entry.label === "Clean up merged").map(entry => entry.repositoryName)).toEqual(["timber", "api-server", "storefront", "storefront-admin"]);
	});
});

describe("previews shared by the sessions of a group", () => {
	function deferred() {
		const asked: { request: DonePreviewRequest; answer: (result: DonePreviewResult) => void; fail: (error: Error) => void }[] = [];
		const preview = (request: DonePreviewRequest) => new Promise<DonePreviewResult>((answer, fail) => void asked.push({ request, answer, fail }));
		return { asked, preview };
	}
	const failed: DonePreviewResult = { outcome: "failed", failure: { command: null, diagnostic: "No.", output: null } };

	test("never more than the limit at once, the rest in the order asked, and a throw reaches its caller", async () => {
		const { asked, preview } = deferred();
		const shared = sharePreviews(preview, 2);
		const results: string[] = [];
		const ask = (path: string) => shared.preview({ repository: "/r", path, options: DEFAULT_DONE_OPTIONS }).then(result => results.push(`${path}:${result.outcome}`), (error: Error) => results.push(`${path}:${error.message}`));
		const all = ["a", "b", "c", "d"].map(ask);
		await settle();
		expect(asked.map(turn => turn.request.path)).toEqual(["a", "b"]);
		asked[0]!.fail(new Error("threw"));
		await settle();
		expect(asked.map(turn => turn.request.path)).toEqual(["a", "b", "c"]);
		asked[1]!.answer(failed);
		await settle();
		expect(asked.map(turn => turn.request.path)).toEqual(["a", "b", "c", "d"]);
		asked[2]!.answer(failed);
		asked[3]!.answer(failed);
		await Promise.all(all);
		expect(results).toEqual(["a:threw", "b:failed", "c:failed", "d:failed"]);
	});

	test("clear answers the ones still waiting as failed, without asking Timber", async () => {
		const { asked, preview } = deferred();
		const shared = sharePreviews(preview, 1);
		const first = shared.preview({ repository: "/r", path: "a", options: DEFAULT_DONE_OPTIONS });
		const second = shared.preview({ repository: "/r", path: "b", options: DEFAULT_DONE_OPTIONS });
		await settle();
		shared.clear();
		expect((await second).outcome).toBe("failed");
		asked[0]!.answer(failed);
		await first;
		await settle();
		expect(asked).toHaveLength(1);
	});

	test("drop answers only one repository's waiting previews, and the others still run", async () => {
		const { asked, preview } = deferred();
		const shared = sharePreviews(preview, 1);
		const ask = (repository: string, path: string) => shared.preview({ repository, path, options: DEFAULT_DONE_OPTIONS });
		const first = ask("/one", "a");
		const gone = ask("/two", "b");
		const kept = ask("/one", "c");
		await settle();
		shared.drop("/two");
		expect((await gone).outcome).toBe("failed");
		asked[0]!.answer(failed);
		await first;
		await settle();
		await settle();
		expect(asked.map(turn => turn.request.path)).toEqual(["a", "c"]);
		asked[1]!.answer(failed);
		await kept;
	});

	test("a preview that throws before it returns a promise still frees its place", async () => {
		const shared = sharePreviews(() => {
			throw new Error("at once");
		}, 1);
		await expect(shared.preview({ repository: "/r", path: "a", options: DEFAULT_DONE_OPTIONS })).rejects.toThrow("at once");
		await expect(shared.preview({ repository: "/r", path: "b", options: DEFAULT_DONE_OPTIONS })).rejects.toThrow("at once");
	});

	test("a session previews only up to its limit and lists the rest as over it", async () => {
		const { store } = await startedStore();
		const storefront = store.getState().repositories.find(repository => repository.path === STOREFRONT)!;
		const session = createCleanUpSession({
			repository: STOREFRONT,
			candidates: mergedCandidates(storefront, store.getState().pullRequests[STOREFRONT]),
			limit: 1,
			preview: store.previewDone,
			current: () => null,
			beingRemoved: () => false,
			apply: () => {},
		});
		const { rows } = session.getState();
		expect(rows.map(row => row.kind)).toEqual(["loading", "skipped", "skipped", "skipped"]);
		expect(rows.slice(1).every(row => row.kind === "skipped" && row.reason === OVER_LIMIT_REASON)).toBe(true);
		expect(previewedRows(session.getState())).toEqual([rows[0]!]);
	});
});

/** A repository with `count` linked worktrees whose pull requests merged, with the list of them. */
function manyMerged(name: string, count: number): { repository: Repository; pullRequests: PullRequestList } {
	const worktrees = Array.from({ length: count }, (_, index) => ({ ...sampleMergedAdminRepository.worktrees[1]!, id: `${name}-${index}`, path: `/work/${name}-worktrees/w${index}`, branch: `w${index}` }));
	const pullRequest = { state: "merged" } as const;
	return {
		repository: { ...sampleMergedAdminRepository, path: `/work/${name}`, name, worktrees: [sampleMergedAdminRepository.worktrees[0]!, ...worktrees] },
		pullRequests: { ok: true, host: "github", worktrees: worktrees.map(worktree => ({ path: worktree.path, branch: worktree.branch, outcome: "found", pullRequest })) } as unknown as PullRequestList,
	};
}

describe("the dialog for a group", () => {
	test("a section per repository that can run it, in the sidebar's order; the others are left out", async () => {
		const { store } = await startedStore();
		const opened = openGroupCleanUp(store, "shop")!;
		expect(opened.label).toBe("Shop");
		expect(opened.sections.map(section => section.repository)).toEqual([STOREFRONT, ADMIN]);
		expect(openGroupCleanUp(store, "admin")!.label).toBe("Shop › Admin");
		expect(openGroupCleanUp(store, "quiet")).toBeNull();
		expect(openGroupCleanUp(store, "nowhere")).toBeNull();
	});

	test("the sections share the most one run previews, handed out in order", () => {
		const first = manyMerged("first", 20);
		const second = manyMerged("second", 20);
		const state = {
			repositories: [first.repository, second.repository],
			repositoryGroups: { groups: [{ id: "g", name: "G" }], membership: { [first.repository.path]: "g", [second.repository.path]: "g" } },
			pullRequests: { [first.repository.path]: first.pullRequests, [second.repository.path]: second.pullRequests },
			removals: [],
			preferences: defaultPreferences(),
		};
		const fake = { getState: () => state, previewDone: () => new Promise<DonePreviewResult>(() => {}) } as unknown as AppStore;
		const opened = openGroupCleanUp(fake, "g")!;
		const counts = opened.sections.map(section => previewedRows(section.session.getState()).length);
		expect(counts).toEqual([20, CLEAN_UP_LIMIT - 20]);
	});

	test("opens from the store with its sections, and shows nothing for a group without candidates or not known", async () => {
		const { store } = await startedStore();
		store.openDialog({ kind: "clean-up-merged-group", group: "shop" });
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain("Clean up merged worktrees in Shop");
		expect(markup).toContain('<section class="clean-up-repository" aria-label="storefront">');
		expect(markup).toContain('<section class="clean-up-repository" aria-label="storefront-admin">');
		expect(markup.indexOf('aria-label="storefront"')).toBeLessThan(markup.indexOf('aria-label="storefront-admin"'));
		// timber has nothing merged and old-prototype's folder is gone, so neither has a section.
		expect(markup.match(/<section class="clean-up-repository" aria-label="[^"]*"/g)).toHaveLength(2);
		store.openDialog({ kind: "clean-up-merged-group", group: "quiet" });
		expect(renderToStaticMarkup(<App store={store} />)).not.toContain("<dialog");
		store.openDialog({ kind: "clean-up-merged-group", group: "nowhere" });
		expect(renderToStaticMarkup(<App store={store} />)).not.toContain("<dialog");
	});

	test("its rows, commands, and Remove count span every section", async () => {
		const { store } = await startedStore();
		const opened = openGroupCleanUp(store, "shop")!;
		for (const section of opened.sections) section.session.start();
		await settle();
		await settle();
		const render = () => renderToStaticMarkup(
			<CleanUpMergedGroupDialogView
				group={opened.label}
				sections={opened.sections.map(section => ({ repository: section.repository, name: section.repository.split("/").at(-1)!, session: section.session.getState() }))}
				beingRemoved={() => false}
				runningSessions={() => 0}
				onDeletesReviews={() => {}}
				onRefresh={() => {}}
				onOpenDone={() => {}}
				onTick={() => {}}
				onTickAll={() => {}}
				onRemove={() => {}}
				onClose={() => {}}
			/>,
		);
		const all = render();
		expect(all).toContain("Ready (5)");
		expect(all).toContain('aria-label="Ready in storefront"');
		expect(all).toContain('aria-label="Ready in storefront-admin"');
		expect(all).toContain('aria-label="Skipped in storefront"');
		expect(all).not.toContain('aria-label="Skipped in storefront-admin"');
		expect(all).toContain(">Remove 5 worktrees</button>");
		// Select none in one section is not Select none: the other section keeps its ticks.
		opened.sections[0]!.session.tickAll(false);
		const some = render();
		expect(some).toContain(">Remove 2 worktrees</button>");
		const escaped = (text: string) => text.replaceAll("<", "&lt;").replaceAll(">", "&gt;");
		expect(some).not.toContain(escaped(describeDoneApply("/work/storefront-worktrees/feat-coupons")));
		expect(some).toContain(escaped(describeDoneApply("/work/storefront-admin-worktrees/feat-coupons")));
		for (const section of opened.sections) section.session.tickAll(false);
		expect(render()).toContain("No worktree is ticked, so Remove runs nothing.");
		for (const section of opened.sections) section.session.stop();
	});

	test("Remove removes only the ticked worktrees, one at a time across every repository", async () => {
		const { store, applied, most } = await startedStore();
		const opened = openGroupCleanUp(store, "shop")!;
		for (const section of opened.sections) section.session.start();
		await settle();
		await settle();
		const [storefront, admin] = opened.sections;
		expect(readyRows(storefront!.session.getState())).toHaveLength(3);
		expect(readyRows(admin!.session.getState())).toHaveLength(2);
		// Untick one in each, and the one the mock engine refuses.
		storefront!.session.tick(`/work/storefront-worktrees/chore-ci-cache`, false);
		storefront!.session.tick(`/work/storefront-worktrees/fix-currency-rounding`, false);
		admin!.session.tick(`/work/storefront-admin-worktrees/chore-ci-cache`, false);
		expect(opened.sections.reduce((total, section) => total + tickedRows(section.session.getState()).length, 0)).toBe(2);
		for (const section of opened.sections) section.session.remove();
		const runs = opened.removals.splice(0);
		expect(runs.map(run => [run.repository, run.items.map(item => item.worktree.path)])).toEqual([
			[STOREFRONT, ["/work/storefront-worktrees/feat-coupons"]],
			[ADMIN, ["/work/storefront-admin-worktrees/feat-coupons"]],
		]);
		await Promise.all(runs.map(run => store.cleanUpMerged(run)));
		expect(applied).toEqual(["/work/storefront-worktrees/feat-coupons", "/work/storefront-admin-worktrees/feat-coupons"]);
		expect(most()).toBe(1);
		expect(listedIn(store, STOREFRONT, "/work/storefront-worktrees/feat-coupons")).toBe(false);
		expect(listedIn(store, ADMIN, "/work/storefront-admin-worktrees/feat-coupons")).toBe(false);
		expect(listedIn(store, STOREFRONT, "/work/storefront-worktrees/chore-ci-cache")).toBe(true);
		expect(listedIn(store, ADMIN, "/work/storefront-admin-worktrees/chore-ci-cache")).toBe(true);
		// One toast per repository, as for its own Clean up merged.
		expect(store.getState().toasts.map(toast => toast.text)).toEqual(expect.arrayContaining(["Removed 1 merged worktree from storefront.", "Removed 1 merged worktree from storefront-admin."]));
	});

	test("a section shows while its repository is listed and there, and once dropped never comes back", async () => {
		const { store } = await startedStore();
		const opened = openGroupCleanUp(store, "shop")!;
		const repositories = store.getState().repositories;
		const names = (sections: readonly { repository: string }[]) => sections.map(section => section.repository);
		expect(names(sectionsNow(opened.sections, new Set(), repositories).live)).toEqual([STOREFRONT, ADMIN]);
		// Its folder went.
		const unavailable = repositories.map(repository => repository.path === ADMIN ? { ...repository, available: false } : repository);
		const now = sectionsNow(opened.sections, new Set(), unavailable);
		expect([names(now.live), names(now.gone)]).toEqual([[STOREFRONT], [ADMIN]]);
		// It came back, but was dropped meanwhile.
		expect(sectionsNow(opened.sections, new Set([ADMIN]), repositories)).toEqual({ live: [opened.sections[0]!], gone: [] });
		// It left the list.
		expect(names(sectionsNow(opened.sections, new Set(), repositories.filter(repository => repository.path !== STOREFRONT)).gone)).toEqual([STOREFRONT]);
	});

	test("Remove starts nothing and keeps the dialog when nothing is ticked, and one run per repository with ticked rows", async () => {
		const { store } = await startedStore();
		const opened = openGroupCleanUp(store, "shop")!;
		for (const section of opened.sections) section.session.start();
		await settle();
		await settle();
		const runs: string[] = [];
		const cleanUpMerged: AppStore["cleanUpMerged"] = request => {
			runs.push(`${request.repository}:${request.items.length}`);
			return Promise.resolve();
		};
		for (const section of opened.sections) section.session.tickAll(false);
		expect(removeTicked(opened, opened.sections, cleanUpMerged)).toBe(false);
		expect(runs).toEqual([]);
		opened.sections[1]!.session.tickAll(true);
		expect(removeTicked(opened, opened.sections, cleanUpMerged)).toBe(true);
		expect(runs).toEqual([`${ADMIN}:2`]);
		for (const section of opened.sections) section.session.stop();
	});

	test("a run whose engine threw never holds back the next, in another repository", async () => {
		const { store, engine } = await startedStore();
		const applyDone = engine.applyDone;
		engine.applyDone = async request => {
			if (request.repository === STOREFRONT) throw new Error("broken");
			return applyDone(request);
		};
		const opened = openGroupCleanUp(store, "shop")!;
		for (const section of opened.sections) section.session.start();
		await settle();
		await settle();
		for (const section of opened.sections) section.session.remove();
		const [first, second] = opened.removals.splice(0).map(run => store.cleanUpMerged(run));
		await first!.catch(() => {});
		await second;
		expect(listedIn(store, ADMIN, "/work/storefront-admin-worktrees/feat-coupons")).toBe(false);
		expect(store.getState().removals.filter(removal => removal.repository === ADMIN)).toEqual([]);
	});

	test("runs in two repositories started side by side still remove one worktree at a time, all queued at once", async () => {
		const { store, most } = await startedStore();
		const item = (repository: Repository, branch: string) => {
			const worktree = repository.worktrees.find(candidate => candidate.branch === branch)!;
			return { worktree, preview: "", shown: {} as never };
		};
		const storefront = store.getState().repositories.find(repository => repository.path === STOREFRONT)!;
		const admin = store.getState().repositories.find(repository => repository.path === ADMIN)!;
		const previewOf = async (repository: string, worktree: { path: string }) => {
			const result = await store.previewDone({ repository, path: worktree.path, options: DEFAULT_DONE_OPTIONS });
			if (result.outcome !== "previewed") throw new Error("no preview");
			return { preview: result.id, shown: result.preview };
		};
		const one = item(storefront, "chore/ci-cache");
		const two = item(admin, "chore/ci-cache");
		const first = store.cleanUpMerged({ repository: STOREFRONT, items: [{ ...one, ...(await previewOf(STOREFRONT, one.worktree)) }] });
		const second = store.cleanUpMerged({ repository: ADMIN, items: [{ ...two, ...(await previewOf(ADMIN, two.worktree)) }] });
		expect(store.getState().removals.map(removal => removal.repository)).toEqual([STOREFRONT, ADMIN]);
		await Promise.all([first, second]);
		expect(most()).toBe(1);
	});
});
