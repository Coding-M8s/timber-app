import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { OpenReviewLinkView, type OpenReviewLinkViewProps } from "../src/mainview/components/OpenReviewLinkDialog";
import { createMockEngine } from "../src/mainview/engine/mock";
import { MOCK_REVIEW_WORKTREE } from "../src/mainview/engine/mock-review-artifacts";
import { paletteEntries } from "../src/mainview/palette";
import { LINK_WAITING_TEXT, OPEN_REVIEW_LINK_LABEL } from "../src/mainview/review-link-format";
import { createAppStore } from "../src/mainview/store/store";
import { buildReviewLink } from "../src/shared/review-link";

/**
 * Review links (issue 676) in the store, over the mock engine: Copy link,
 * where a link leads, opening it on the worktree's Review tab at its round,
 * and links the operating system hands over. Clicks are in
 * tests/review-link-browser.test.ts.
 */

const TIMBER = "/work/timber";
const BRANCH = "feat/github-issue-lookup";
const settle = async () => {
	for (let round = 0; round < 16; round++) await Bun.sleep(0);
};

async function started() {
	const engine = createMockEngine();
	const store = createAppStore(engine);
	store.start();
	await settle();
	const worktree = store.getState().repositories.flatMap(repository => repository.worktrees).find(entry => entry.path === MOCK_REVIEW_WORKTREE)!;
	return { engine, store, id: worktree.id };
}
const toasts = (store: ReturnType<typeof createAppStore>) => store.getState().toasts.map(toast => toast.text);
/** The sample timber repository's remote, written the https way: the mock lists it the ssh way. */
const linkTo = (branch: string, round: number, remote = "https://github.com/coding-m8s/timber") => buildReviewLink({ remote, branch, round });

describe("Copy link", () => {
	test("copies a link with the remote, the branch, and the round shown, and says so with the link", async () => {
		const { engine, store, id } = await started();
		store.select(id);
		store.lookReview(TIMBER, id);
		await settle();
		await store.copyReviewLink(id);
		const latest = "timber://review?remote=git%40github.com%3Acoding-m8s%2Ftimber.git&branch=feat%2Fgithub-issue-lookup&round=2";
		expect(await engine.readClipboard()).toBe(latest);
		expect(toasts(store)).toContain(`Copied the review link: ${latest}`);
		await store.showReviewRound(id, 1);
		await store.copyReviewLink(id);
		expect(await engine.readClipboard()).toBe(latest.replace("round=2", "round=1"));
	});

	test("never copies credentials, and says why when the remote is a folder", async () => {
		const { engine, store, id } = await started();
		store.select(id);
		store.lookReview(TIMBER, id);
		await settle();
		engine.setRemotes(TIMBER, [{ name: "origin", url: "https://bob:ghp_secret@github.com/coding-m8s/timber.git" }]);
		await store.copyReviewLink(id);
		expect(await engine.readClipboard()).toBe("timber://review?remote=https%3A%2F%2Fgithub.com%2Fcoding-m8s%2Ftimber.git&branch=feat%2Fgithub-issue-lookup&round=2");
		engine.setRemotes(TIMBER, [{ name: "origin", url: "/srv/git/timber" }]);
		await engine.writeClipboard("before");
		await store.copyReviewLink(id);
		expect(await engine.readClipboard()).toBe("before");
		expect(toasts(store)).toContain("The remote origin is a folder on this machine, so a link to it would lead nowhere for anyone else.");
	});
});

describe("where a link leads, over the mock engine", () => {
	test("https finds the repository listed with the ssh remote, and its worktree on the branch", async () => {
		const { store, id } = await started();
		const resolution = await store.resolveReviewLink(linkTo(BRANCH, 1));
		expect(resolution).toMatchObject({ kind: "found", places: [{ repository: TIMBER, repositoryName: "timber", worktree: id, path: MOCK_REVIEW_WORKTREE }] });
	});

	test("no listed repository, no worktree on the branch, and a malformed link each get their own answer", async () => {
		const { store } = await started();
		expect(await store.resolveReviewLink(linkTo(BRANCH, 1, "https://github.com/acme/unknown.git"))).toMatchObject({ kind: "no-repository" });
		expect(await store.resolveReviewLink(linkTo("feat/not-here", 1))).toMatchObject({ kind: "no-worktree", repositories: [{ path: TIMBER, name: "timber" }] });
		expect(await store.resolveReviewLink("timber://review?branch=main")).toEqual({ kind: "bad", message: "This review link has no remote." });
		expect(await store.resolveReviewLink("https://example.com")).toMatchObject({ kind: "bad" });
	});
});

describe("opening a link", () => {
	test("selects the worktree, shows its Review tab at the link's round, and syncs it", async () => {
		const { engine, store, id } = await started();
		const runs = engine.reviewRuns().length;
		const resolution = await store.resolveReviewLink(linkTo(BRANCH, 1));
		if (resolution.kind !== "found") throw new Error(resolution.kind);
		await store.openReviewLink(resolution.places[0]!, linkTo(BRANCH, 1));
		await settle();
		const state = store.getState();
		expect(state.selection?.worktree).toBe(id);
		expect(state.tab).toBe("review");
		expect(state.reviewTabs[id]?.round).toMatchObject({ round: 1, state: "read" });
		expect(engine.reviewRuns().slice(runs).map(run => run.action)).toContain("sync");
		expect(renderToStaticMarkup(<App store={store} />)).toContain("Round 1 of 2: older rounds are read-only.");
	});

	test("a round the review lacks shows the latest, and says so", async () => {
		const { store, id } = await started();
		const resolution = await store.resolveReviewLink(linkTo(BRANCH, 7));
		if (resolution.kind !== "found") throw new Error(resolution.kind);
		await store.openReviewLink(resolution.places[0]!, linkTo(BRANCH, 7));
		await settle();
		expect(store.getState().tab).toBe("review");
		expect(store.getState().reviewTabs[id]?.round).toBeNull();
		expect(toasts(store)).toContain(`The review of ${BRANCH} has no round 7. The latest round, 2, shows.`);
	});

	test("a branch with no review says so, and the Workspace tab stays", async () => {
		const { engine, store } = await started();
		engine.publishReviewRound(MOCK_REVIEW_WORKTREE, null);
		const main = store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees.find(worktree => worktree.branch === "main")!;
		await store.openReviewLink({ repository: TIMBER, repositoryName: "timber", worktree: main.id, path: main.path, remotes: ["origin"] }, linkTo("main", 1));
		await settle();
		expect(store.getState().selection?.worktree).toBe(main.id);
		expect(store.getState().tab).toBe("workspace");
		expect(toasts(store)).toContain("There is no review on main yet, so the Review tab does not show.");
	});

	test("a Timber without __app-review says so, in place of no review", async () => {
		const { engine, store, id } = await started();
		engine.setReviewSupport(false);
		await store.openReviewLink({ repository: TIMBER, repositoryName: "timber", worktree: id, path: MOCK_REVIEW_WORKTREE, remotes: ["origin"] }, linkTo(BRANCH, 1));
		await settle();
		expect(toasts(store).some(text => text.startsWith("The review could not be read: This Timber has no timber __app-review"))).toBe(true);
		expect(toasts(store).some(text => text.startsWith("There is no review"))).toBe(false);
	});

	test("a link matched through a remote other than the one Timber shares reviews through says so", async () => {
		const { engine, store } = await started();
		engine.setRemotes(TIMBER, [{ name: "origin", url: "https://github.com/me/timber-fork.git" }, { name: "upstream", url: "git@github.com:coding-m8s/timber.git" }]);
		const resolution = await store.resolveReviewLink(linkTo(BRANCH, 2));
		if (resolution.kind !== "found") throw new Error(resolution.kind);
		expect(resolution.places[0]!.remotes).toEqual(["upstream"]);
		await store.openReviewLink(resolution.places[0]!, linkTo(BRANCH, 2));
		await settle();
		expect(toasts(store)).toContain("Timber shares this worktree's reviews through origin, not upstream, which the link names: the review shown may not be the link's.");
	});
});

describe("links the operating system hands over", () => {
	test("one that arrives with no dialog open opens Open review link with it, showing where it leads before anything runs", async () => {
		const { engine, store } = await started();
		const runs = engine.reviewRuns().length;
		const selected = store.getState().selection;
		engine.arriveReviewLink(linkTo(BRANCH, 1));
		await settle();
		expect(store.getState().dialog).toEqual({ kind: "open-review-link", link: linkTo(BRANCH, 1) });
		expect(store.getState().selection).toEqual(selected);
		expect(engine.reviewRuns().length).toBe(runs);
	});

	test("one that arrives while another dialog shows waits, and Open review link starts with it", async () => {
		const { engine, store } = await started();
		store.openDialog({ kind: "settings" });
		engine.arriveReviewLink(linkTo(BRANCH, 2));
		await settle();
		expect(store.getState().dialog).toEqual({ kind: "settings" });
		expect(toasts(store)).toContain(LINK_WAITING_TEXT);
		store.closeDialog();
		const entry = paletteEntries(store.getState()).find(candidate => candidate.label === OPEN_REVIEW_LINK_LABEL)!;
		expect(entry.disabledReason).toBeNull();
		if (entry.action.kind !== "dialog") throw new Error(entry.action.kind);
		store.openDialog(entry.action.request);
		expect(store.getState().dialog).toEqual({ kind: "open-review-link", link: linkTo(BRANCH, 2) });
	});

	test("a link waiting at start is offered once the list is read", async () => {
		const engine = createMockEngine();
		engine.arriveReviewLink(linkTo(BRANCH, 1));
		const store = createAppStore(engine);
		store.start();
		await settle();
		expect(store.getState().dialog).toEqual({ kind: "open-review-link", link: linkTo(BRANCH, 1) });
	});

	test("anything but a review link is never kept", async () => {
		const { engine, store } = await started();
		engine.arriveReviewLink("file:///Users/me/notes.txt");
		engine.arriveReviewLink("timber://review?remote=x&branch=main&round=1&run=1");
		await settle();
		expect(store.getState().dialog).toBeNull();
		expect(await engine.takeReviewLink()).toBeNull();
	});
});

describe("the Open review link dialog, drawn", () => {
	const read = { remote: "https://github.com/coding-m8s/timber", branch: BRANCH, round: 1 };
	const place = { repository: TIMBER, repositoryName: "timber", worktree: "w", path: MOCK_REVIEW_WORKTREE, remotes: ["origin"] };
	const draw = (lead: OpenReviewLinkViewProps["lead"], blocked: string | null = null) => renderToStaticMarkup(
		<OpenReviewLinkView text="x" lead={lead} blocked={blocked} onText={() => {}} onOpen={() => {}} onNewWorktree={() => {}} onClose={() => {}} />,
	);

	test("says what to paste, and that it is looking", () => {
		expect(draw({ state: "empty" })).toContain("Paste a link that starts with timber://review");
		expect(draw({ state: "reading" })).toContain("Looking for the repository");
	});

	test("a bad link, no repository, and no worktree each say so; no worktree offers New worktree", () => {
		expect(draw({ state: "read", text: "x", resolution: { kind: "bad", message: "This review link has no round." } })).toContain("This review link has no round.");
		expect(draw({ state: "read", text: "x", resolution: { kind: "no-repository", link: read } })).toContain("No repository in the list has the remote https://github.com/coding-m8s/timber.");
		const none = draw({ state: "read", text: "x", resolution: { kind: "no-worktree", link: read, repositories: [{ path: TIMBER, name: "timber" }] } });
		expect(none).toContain(`timber has no worktree on ${BRANCH}.`);
		expect(none).toContain("New worktree…");
	});

	test("a found place shows where it leads and the sync it runs, with Open; several are named by repository", () => {
		const one = draw({ state: "read", text: "x", resolution: { kind: "found", link: read, places: [place] } });
		expect(one).toContain(`Shows round 1 of the review of ${BRANCH} in timber, at ${MOCK_REVIEW_WORKTREE}, and syncs it.`);
		expect(one).toContain(`timber __app-review sync -- ${MOCK_REVIEW_WORKTREE}`);
		expect(one).toContain(">Open</button>");
		const two = draw({ state: "read", text: "x", resolution: { kind: "found", link: read, places: [place, { ...place, repository: "/b", repositoryName: "copy", worktree: "w2" }] } });
		expect(two).toContain("Open in timber");
		expect(two).toContain("Open in copy");
		const blocked = draw({ state: "read", text: "x", resolution: { kind: "found", link: read, places: [place] } }, "Timber is not ready");
		expect(blocked).toContain("disabled");
		expect(blocked).toContain("Timber is not ready");
	});
});
