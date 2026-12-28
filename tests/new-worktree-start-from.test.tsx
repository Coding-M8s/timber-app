import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { StartFromField } from "../src/mainview/components/worktree-modes/start-from-field";
import { newBranchMode } from "../src/mainview/components/worktree-modes/new-branch";
import { createNewBranchModel } from "../src/mainview/components/worktree-modes/new-branch-model";
import { createWorktreeDialogController } from "../src/mainview/components/worktree-modes/dialog-controller";
import { MOCK_TAG } from "../src/mainview/engine/mock-base-refs";
import { createMockEngine } from "../src/mainview/engine/mock";
import { StoreProvider } from "../src/mainview/store/react";
import { createAppStore } from "../src/mainview/store/store";
import { createSubmission } from "../src/mainview/store/submission";
import { Toasts } from "../src/mainview/components/Toasts";
import type { BaseRead } from "../src/shared/base-ref";
import type { NewWorktreeRequest } from "../src/shared/model";
import { type BaseEntry, baseArgument, pickedBase, rebaseBases, typedBase } from "../src/shared/rebase-command";

const TIMBER = "/work/timber";
const settle = () => Bun.sleep(0);

/** The New branch mode over the mock engine, with the base read as the dialog reads it (`useBaseRead`), and every engine call noted. */
async function opened() {
	const engine = createMockEngine();
	const calls: string[] = [];
	const { newWorktree, fetchBaseBranch } = engine;
	engine.newWorktree = (request: NewWorktreeRequest) => (calls.push(`new ${request.base}`), newWorktree(request));
	engine.fetchBaseBranch = request => (calls.push(`fetch ${request.remote}/${request.branch}`), fetchBaseBranch(request));
	const store = createAppStore(engine);
	store.start();
	await settle();
	store.openDialog({ kind: "new-worktree", repository: TIMBER });
	const repository = store.getState().repositories.find(candidate => candidate.path === TIMBER)!;
	const submission = createSubmission(toast => store.showToast(toast));
	const model = createNewBranchModel(store, TIMBER);
	let read: BaseRead | null = null;
	let pending = false;
	const type = async (base: string | BaseEntry) => {
		const entry = typeof base === "string" ? typedBase(base) : base;
		model.edit({ name: "fix-login", base: entry });
		pending = true;
		read = await store.readBase({ repository: TIMBER, base: baseArgument(entry)! });
		pending = false;
	};
	/** What a pick of a listed branch puts in the field. */
	const picked = async (selector: string) => {
		const bases = rebaseBases((await store.listBranches(TIMBER))!, repository.remotes);
		return pickedBase(bases.find(base => base.selector === selector)!);
	};
	const typeOnly = (base: string) => {
		model.edit({ name: "fix-login", base: typedBase(base) });
		read = null;
		pending = true;
	};
	const mode = () => newBranchMode(model, model.getState(), repository, submission, undefined, null, null, { read, pending, reread: () => {} });
	const controller = createWorktreeDialogController(store, TIMBER, submission);
	return { store, calls, type, typeOnly, picked, mode, submit: () => controller.submit(mode()), read: () => read };
}

const field = (store: ReturnType<typeof createAppStore>, value: string | BaseEntry, read: BaseRead | null) => renderToStaticMarkup(
	<StoreProvider store={store}><StartFromField repository={TIMBER} entry={typeof value === "string" ? typedBase(value) : value} read={read} disabled={false} onEntry={() => {}} onSynced={() => {}} /></StoreProvider>,
);

describe("Start from takes any ref", () => {
	test("a base this repository does not have shows an inline error and keeps Create off", async () => {
		const { store, type, mode, read } = await opened();
		await type("no-such-ref");
		expect(mode().canSubmit).toBe(false);
		expect(field(store, "no-such-ref", read())).toContain('<p class="field-error" role="alert">This repository has no branch, tag, or commit named no-such-ref.</p>');
	});

	test("Create waits while the base is still being read, so the typed text never reaches Timber unread", async () => {
		const { typeOnly, mode } = await opened();
		typeOnly(MOCK_TAG.name);
		expect(mode().canSubmit).toBe(false);
	});

	test("a remote branch name Git would refuse shows the inline error before anything runs", async () => {
		const { type, mode } = await opened();
		await type("origin/a b");
		expect(mode().canSubmit).toBe(false);
	});

	test("a tag starts from its commit: the command shown and the run give Timber the full hash", async () => {
		const { type, mode, submit, calls } = await opened();
		await type(MOCK_TAG.name);
		expect(mode().canSubmit).toBe(true);
		expect(mode().command).toBe(`timber new --base ${MOCK_TAG.commit} --no-setup --result-file <temporary file> --no-editor --no-agent -- fix-login`);
		await submit();
		expect(calls).toEqual([`new ${MOCK_TAG.commit}`]);
	});

	test("a remote branch is fetched first, as the footer shows, then given to Timber by its full ref", async () => {
		const { type, mode, submit, calls } = await opened();
		await type("origin/release");
		expect(mode().command.split("\n")).toEqual([
			"git fetch --no-tags origin +refs/heads/release:refs/remotes/origin/release",
			"timber new --base refs/remotes/origin/release --no-setup --result-file <temporary file> --no-editor --no-agent -- fix-login",
		]);
		await submit();
		expect(calls).toEqual(["fetch origin/release", "new refs/remotes/origin/release"]);
	});

	test("a local branch is given by its full ref, and a base Git could not read goes to Timber as typed", async () => {
		const { type, mode } = await opened();
		await type("main");
		expect(mode().command).toContain("--base refs/heads/main ");
		const unread = newBranchMode(createNewBranchModel(createAppStore(createMockEngine()), TIMBER), { fields: { name: "x", link: null, base: typedBase("odd"), workflow: null, tracker: null }, step: { kind: "form" }, trackers: undefined }, { path: TIMBER } as never, createSubmission(() => {}));
		expect(unread.command).toContain("--base odd ");
	});
});

describe("a branch picked from Start from's list (issue 1203)", () => {
	test("a local one shows by its name, Timber gets its full ref, and the hint and Sync base are as for typed text", async () => {
		const { store, type, picked, mode, submit, calls, read } = await opened();
		const main = await picked("refs/heads/main");
		expect(main).toEqual({ text: "main", local: "refs/heads/main" });
		await type(main);
		expect(mode().command).toContain("--base refs/heads/main ");
		const markup = field(store, main, read());
		expect(markup).toContain('value="main"');
		expect(markup).toContain('title="Given to Timber as refs/heads/main">local</span>');
		expect(markup).toContain("Local branch main");
		expect(markup).toContain(">Sync base</button>");
		await submit();
		expect(calls).toEqual(["new refs/heads/main"]);
	});

	test("a remote one is fetched first", async () => {
		const { type, picked, mode, submit, calls } = await opened();
		await type(await picked("origin/release/0.2"));
		expect(mode().command).toStartWith("git fetch --no-tags origin +refs/heads/release/0.2:refs/remotes/origin/release/0.2\n");
		await submit();
		expect(calls).toEqual(["fetch origin/release/0.2", "new refs/remotes/origin/release/0.2"]);
	});

	test("a name no list has, such as a short commit hash, is still read", async () => {
		const { type, mode } = await opened();
		await type(MOCK_TAG.commit.slice(0, 7));
		expect(mode().canSubmit).toBe(true);
		expect(mode().command).toContain(`--base ${MOCK_TAG.commit} `);
	});
});

describe("Sync base", () => {
	test("is offered with its commands for a local base behind its upstream, and its toast offers Undo when a backup was kept", async () => {
		const { store, type, read } = await opened();
		// The sample `main` is checked out in the primary checkout, 2 behind origin/main.
		await type("main");
		const markup = field(store, "main", read());
		expect(markup).toContain("Sync base fast-forwards main to origin/main.");
		expect(markup).toContain("git merge --ff-only --no-autostash refs/remotes/origin/main");
		expect(markup).toContain(">Sync base</button>");

		// A diverged base (the sample fix/macos-portability, 3 ahead and 3 behind) keeps its own commits first.
		const diverged = await store.readBase({ repository: TIMBER, base: "fix/macos-portability" });
		expect(field(store, "fix/macos-portability", diverged)).toMatch(/keeps the 3 commits only fix\/macos-portability has on backup\/fix\/macos-portability-\d{8}-\d{6}/);
	});

	test("a synced backup's toast has an Undo button that says what it runs", async () => {
		const { store } = await opened();
		const diverged = await store.readBase({ repository: TIMBER, base: "fix/macos-portability" });
		expect(diverged?.kind).toBe("local");
		const local = diverged as Extract<BaseRead, { kind: "local" }>;
		const result = await store.syncBase({
			repository: TIMBER, branch: local.branch, commit: local.commit, remote: "origin", upstreamRef: "refs/remotes/origin/fix/macos-portability",
			checkout: local.checkout?.path ?? null, backup: "backup/fix/macos-portability-20261220-093005",
		});
		expect(result.outcome).toBe("synced");
		const toast = store.getState().toasts.at(-1)!;
		expect(toast.text).toBe("Synced fix/macos-portability to origin/fix/macos-portability. Its own commits are on backup/fix/macos-portability-20261220-093005.");
		expect(toast.action?.label).toBe("Undo");
		expect(toast.action?.title).toContain("git update-ref -d refs/heads/backup/fix/macos-portability-20261220-093005");
		expect(renderToStaticMarkup(<StoreProvider store={store}><Toasts /></StoreProvider>)).toContain(">Undo</button>");
		toast.action!.run();
		await settle();
		await settle();
		expect(store.getState().toasts.at(-1)?.text).toMatch(/^Put fix\/macos-portability back at /);
	});
});
