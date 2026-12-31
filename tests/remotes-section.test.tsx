import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { factsBody, readFacts } from "../src/mainview/components/FactsSection";
import { RemoteItem, RemotesBody } from "../src/mainview/components/RemotesSection";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { existingBranchMode } from "../src/mainview/components/worktree-modes/existing-branch";
import { createExistingBranchForm } from "../src/mainview/components/worktree-modes/existing-branch-form";
import { REMOTE_BRANCH_MENU_ENTRIES, chooseFromRemoteBranchMenu, chooseFromRemoteMenu, openRemoteBranch, remoteMenuEntries } from "../src/mainview/remote-menu-format";
import { StoreProvider } from "../src/mainview/store/react";
import { createAppStore } from "../src/mainview/store/store";
import type { RemoteWithBranches } from "../src/shared/remote-branches";

/**
 * The Changes view's Remotes section (issue 1618), without a window: what it
 * draws, what its menus offer and do, and Open in worktree over the mock
 * engine. Git itself is tested in ./remote-branches.test.ts, and the mouse and
 * the keyboard in ./remotes-section-browser.test.ts.
 */

const REPOSITORY = sampleRepositories[0]!;
const FEATURE = REPOSITORY.worktrees[1]!;
const PLACE = { repository: REPOSITORY.path, worktree: FEATURE.id };

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};

async function started() {
	const engine = createMockEngine();
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(FEATURE.id);
	return { engine, store };
}

type Store = Awaited<ReturnType<typeof started>>["store"];

const remote = (name: string, extra: Partial<RemoteWithBranches> = {}): RemoteWithBranches => ({ name, url: `https://github.com/acme/${name}.git`, followed: true, branches: [], ...extra });

/** A remote's row, unfolded. */
const unfolded = (shownRemote: RemoteWithBranches, fetchable = true) => renderToStaticMarkup(
	<RemoteItem remote={shownRemote} shown={shownRemote.branches} matched={shownRemote.branches.length} open filtering={false} fetchable={fetchable} worktrees={REPOSITORY.worktrees} menus={{ context: () => ({}) as never, row: () => ({}) as never }} onToggle={() => {}} />,
);

const drawn = (store: Store, remotes: RemoteWithBranches[], fetchedAt: number | null = null) =>
	renderToStaticMarkup(<StoreProvider store={store}><RemotesBody remotes={remotes} fetchedAt={fetchedAt} repository={REPOSITORY} worktree={FEATURE} /></StoreProvider>);

describe("what Remotes draws", () => {
	test("each remote starts folded, with its address, and reading it fetches nothing", async () => {
		const { engine, store } = await started();
		let fetches = 0;
		engine.fetchNow = async () => {
			fetches += 1;
			return { outcome: "not-listed", message: "No." };
		};
		const markup = renderToStaticMarkup(<StoreProvider store={store}>{factsBody(await readFacts(store, "remotes", FEATURE.id), { repository: REPOSITORY, worktree: FEATURE })}</StoreProvider>);
		expect(markup).toContain("git@github.com:coding-m8s/timber.git");
		expect(markup).toContain('aria-expanded="false"');
		expect(markup).not.toContain("remote-branch");
		expect(markup).toContain("Fetch now");
		expect(fetches).toBe(0);
	});

	test("a branch shows its age, and one with a worktree says so, in words for screen readers too", () => {
		const at = Date.now() - 3 * 86_400_000;
		const markup = unfolded(remote("origin", { branches: [
			{ name: "taken", at, followers: [{ branch: FEATURE.branch!, worktree: FEATURE.path }], local: FEATURE.branch, follows: null },
			{ name: "free", at, followers: [], local: null, follows: null },
		] }));
		const [taken, free] = markup.split('<li>').slice(2);
		expect(taken).toContain('aria-hidden="true">worktree</span><span class="visually-hidden">, has a worktree</span>');
		expect(free).not.toContain("worktree");
		expect(free).toContain(">3d<");
	});

	test("an unfolded remote says it has no branches, and that Fetch now skips one nothing follows", () => {
		const markup = unfolded(remote("fork", { followed: false }));
		expect(markup).toContain("No branches of fork have been fetched.");
		expect(markup).toContain("No local branch follows this remote, so Fetch now skips it.");
		expect(markup).not.toContain("<ul");
		expect(unfolded(remote("fork", { followed: false }), false)).not.toContain("skips it");
	});

	test("each remote says how many branches it has, after its name for screen readers too, and 500+ past what it lists (issue 1622)", () => {
		const branches = (count: number) => Array.from({ length: count }, (_, index) => ({ name: `b${index}`, at: 0, followers: [], local: null, follows: null }));
		const row = (count: number) => renderToStaticMarkup(
			<RemoteItem remote={remote("origin", { branches: branches(count) })} shown={[]} matched={0} open={false} filtering={false} fetchable worktrees={[]} menus={{ context: () => ({}) as never, row: () => ({}) as never }} onToggle={() => {}} />,
		);
		for (const [count, shown] of [[0, "0"], [12, "12"], [500, "500"], [501, "500+"]] as const) {
			expect(row(count)).toContain(`aria-label="origin, ${shown}, https://github.com/acme/origin.git"`);
			expect(row(count)).toContain(`<span class="facts-meta">${shown}</span>`);
		}
	});

	test("says when the last fetch was, or that there was none", async () => {
		const { store } = await started();
		expect(drawn(store, [remote("origin")])).toContain("Never fetched");
		expect(drawn(store, [remote("origin")], Date.now() - 120_000)).toContain("Last fetched 2 minutes ago");
	});

	test("says there are no remotes, and why a read failed", async () => {
		const { engine, store } = await started();
		expect(drawn(store, [])).toContain("No remotes.");
		engine.readRemoteBranches = async () => ({ outcome: "failed", message: "Git took too long." });
		const markup = renderToStaticMarkup(<>{factsBody(await readFacts(store, "remotes", FEATURE.id), { repository: REPOSITORY, worktree: FEATURE })}</>);
		expect(markup).toContain('role="alert">Git took too long.');
		expect(markup).not.toContain("No remotes.");
	});

	test("the menu of a branch has Branches' entries in the same order", () => {
		expect(REMOTE_BRANCH_MENU_ENTRIES.map(entry => entry.label)).toEqual(["Open in worktree", "Copy name", "Show in graph"]);
	});

	test("a remote's menu has Copy address, and Open in browser only with a web page", () => {
		expect(remoteMenuEntries("git@github.com:acme/app.git").map(entry => entry.label)).toEqual(["Copy address", "Open in browser"]);
		expect(remoteMenuEntries("/srv/git/app.git").map(entry => entry.label)).toEqual(["Copy address"]);
	});
});

describe("what the menus do over the mock", () => {
	test("Copy address copies it as shown, and Open in browser opens the web page", async () => {
		const { engine, store } = await started();
		const opened: string[] = [];
		engine.openLink = async url => {
			opened.push(url);
			return true;
		};
		await chooseFromRemoteMenu(store, "git@github.com:acme/app.git", "copy-address");
		expect(await engine.readClipboard()).toBe("git@github.com:acme/app.git");
		await chooseFromRemoteMenu(store, "git@github.com:acme/app.git", "browser");
		expect(opened).toEqual(["https://github.com/acme/app"]);
	});

	test("Copy name copies the name without the remote, and Show in graph reads the remote branch", async () => {
		const { engine, store } = await started();
		await chooseFromRemoteBranchMenu(store, FEATURE.id, { remote: "origin", name: "release/0.2" }, "copy");
		expect(await engine.readClipboard()).toBe("release/0.2");
		await chooseFromRemoteBranchMenu(store, FEATURE.id, { remote: "origin", name: "release/0.2" }, "graph");
		expect(store.getState().graphChoices[FEATURE.id]).toEqual({ scope: "remote", ref: "origin/release/0.2" });
	});

	test("New worktree says the note about the text it was opened with, until that is changed", async () => {
		const { store } = await started();
		const form = createExistingBranchForm(store, REPOSITORY.path, { clearFailure: () => {} }, "foo");
		const note = { selector: "foo", text: "Local branch foo follows upstream/foo, not origin/foo." };
		const fields = () => renderToStaticMarkup(<StoreProvider store={store}>{existingBranchMode(form, form.getState(), REPOSITORY.path, false, undefined, null, note).fields}</StoreProvider>);
		expect(fields()).toContain(note.text);
		form.setSelector("foo2");
		expect(fields()).not.toContain(note.text);
	});

	test("the mock's remotes keep credentials out", async () => {
		const { engine, store } = await started();
		engine.setRemotes(REPOSITORY.path, [{ name: "origin", url: "https://bob:secret@github.com/acme/app.git" }]);
		expect(JSON.stringify(await store.readRemoteBranches(FEATURE.id))).not.toContain("secret");
	});

	test("Open in worktree switches to the worktree that follows the branch, or opens New worktree", async () => {
		const { store } = await started();
		const followed = REPOSITORY.worktrees.find(worktree => !worktree.primary && worktree.sync?.kind === "tracking")!;
		const upstream = (followed.sync as { upstream: string }).upstream;
		await openRemoteBranch(store, PLACE, "origin", upstream.slice("origin/".length), () => true);
		expect(store.getState().selection?.worktree).toBe(followed.id);
		await openRemoteBranch(store, PLACE, "origin", "release/0.2", () => true);
		expect(store.getState().dialog).toEqual({ kind: "new-worktree", repository: REPOSITORY.path, mode: "existing", selector: "origin/release/0.2" });
	});
});
