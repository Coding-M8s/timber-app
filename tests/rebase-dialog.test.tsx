import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { RebaseDialogView, type RebaseDialogViewProps, rebaseResultCommandFor } from "../src/mainview/components/RebaseDialog";
import { createMockEngine, sampleRepositories, sampleTimberStatuses } from "../src/mainview/engine/mock";
import {
	REBASE_DIRTY_NOTE, RESOLVE_ALREADY_RUNNING, RESOLVE_BLOCKED, RESOLVE_NOTE_LABEL, RESOLVE_WITH_AGENT_TITLE, RESOLVE_WITH_AI, SEND_NOTE_HINT, SEND_TO_AGENT, SEND_TO_AGENT_TITLE, SEND_TO_AGENT_WHY,
	type RebaseConflicts, type SendReason, resolveChoice,
} from "../src/mainview/rebase-format";
import { sessionsOf } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { describeCommandLine } from "../src/shared/command-line";
import type { Worktree } from "../src/shared/model";
import { initialOnto } from "../src/shared/rebase-command";
import type { TimberSettingsReadResult, TimberValues } from "../src/shared/timber-config";
import { RESOLVE_NOTE_LIMIT } from "../src/shared/timber-rebase";
import { diffTabOf } from "./support/doc-tabs";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
const feature = sampleRepositories[0]!.worktrees.find(worktree => worktree.path === FEATURE)!;

async function startedStore(engine = createMockEngine()) {
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(feature.id);
	return { store, engine };
}

describe("the Rebase dialog", () => {
	const props = (change: Partial<RebaseDialogViewProps> = {}): RebaseDialogViewProps => ({
		worktree: feature,
		path: FEATURE,
		bases: [{ selector: "refs/heads/main", kind: "local" }, { selector: "origin/main", kind: "remote" }],
		onto: "",
		onOnto: () => {},
		submission: { running: false, failure: null },
		onSubmit: () => {},
		onClose: () => {},
		...change,
	});
	const render = (change: Partial<RebaseDialogViewProps> = {}) => renderToStaticMarkup(<RebaseDialogView {...props(change)} />);

	test("the footer shows the exact command for what is typed, and nothing typed passes no base", () => {
		expect(render()).toContain(`timber rebase --result-file &lt;temporary file&gt; -- ${FEATURE}`);
		expect(rebaseResultCommandFor(FEATURE, "")).toBe(`timber rebase --result-file <temporary file> -- ${FEATURE}`);
		expect(rebaseResultCommandFor("/work/my repo", " origin/main ")).toBe("timber rebase --base origin/main --result-file <temporary file> -- '/work/my repo'");
		expect(render({ onto: "origin/main" })).toContain(`timber rebase --base origin/main --result-file &lt;temporary file&gt; -- ${FEATURE}`);
	});

	test("the picker offers local branches by full ref and remote branches by remote name", () => {
		const markup = render();
		expect(markup).toContain("refs/heads/main");
		expect(markup).toContain("origin/main");
		expect(markup).toContain("Onto");
	});

	test("files the list shows get Timber's refusal named beforehand, without blocking", () => {
		const dirty: Worktree = { ...feature, changes: { kind: "known", modified: ["a.ts"], untracked: [] } };
		const clean: Worktree = { ...feature, changes: { kind: "known", modified: [], untracked: [] } };
		expect(render({ worktree: dirty })).toContain(REBASE_DIRTY_NOTE.slice(0, 40));
		expect(render({ worktree: dirty })).not.toMatch(/<button type="submit" class="button primary" disabled="">/);
		expect(render({ worktree: clean })).not.toContain(REBASE_DIRTY_NOTE.slice(0, 40));
	});

	test("before it runs, nothing in it says how a rebase went", () => {
		const markup = render().toLowerCase();
		for (const claim of ["succeeded", "success", "completed", "rebased onto"]) expect(markup).not.toContain(claim);
	});

	test("a worktree that left the list leaves only Close", () => {
		const markup = render({ worktree: null });
		expect(markup).toContain("no longer in the list");
		expect(markup).toContain(">Close<");
	});

	test("the workspace header opens it for the selected worktree", async () => {
		const { store } = await startedStore();
		// Rebase is in the header's More menu, which opens this dialog (tests/workspace-actions.test.ts).
		expect(renderToStaticMarkup(<App store={store} />)).toContain('aria-haspopup="menu" aria-expanded="false"');
		store.openDialog({ kind: "rebase-worktree", repository: TIMBER, worktree: feature.id });
		await settle();
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain("Rebase</button>");
		expect(markup).toContain(`timber rebase --base origin/main --result-file &lt;temporary file&gt; -- ${FEATURE}`);
	});

	test("while Timber is not ready, no Rebase dialog shows, only the window's Timber notice", async () => {
		const { store } = await startedStore(createMockEngine(sampleRepositories, { state: "too-old", source: "path", path: "/usr/bin/timber", found: "0.1.1", required: "0.1.3" }));
		store.openDialog({ kind: "rebase-worktree", repository: TIMBER, worktree: feature.id });
		await settle();
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain("0.1.1");
		expect(markup).not.toContain("timber rebase");
		expect(markup).not.toContain("Rebase</button>");
	});

	/** The dialog as the store opens it for one worktree of the sample repositories. */
	async function opened(path: string, repository = TIMBER) {
		const { store } = await startedStore();
		const worktree = store.getState().repositories.find(candidate => candidate.path === repository)!.worktrees.find(candidate => candidate.path === path)!;
		store.select(worktree.id);
		store.openDialog({ kind: "rebase-worktree", repository, worktree: worktree.id });
		await settle();
		return { worktree, markup: renderToStaticMarkup(<App store={store} />) };
	}
	const ontoValue = (markup: string) => /<input [^>]*role="combobox"[^>]*value="([^"]*)"/.exec(markup)?.[1];

	test("Onto starts as the saved base: a remote one by remote and branch, a local one by its full ref", async () => {
		const remote = await opened(FEATURE);
		expect(ontoValue(remote.markup)).toBe("origin/main");
		expect(remote.markup).toContain("Timber saved origin/main as the base of this worktree");

		const local = await opened("/work/timber-worktrees/spike-new-idea");
		expect(local.worktree.base).toEqual({ kind: "assigned", ref: "refs/heads/main" });
		expect(ontoValue(local.markup)).toBe("refs/heads/main");
		expect(local.markup).toContain("timber rebase --base refs/heads/main --result-file &lt;temporary file&gt; -- /work/timber-worktrees/spike-new-idea");
	});

	test("a commit base starts Onto as its full hash, which Timber takes, and is named by its first seven characters", () => {
		const worktree: Worktree = { ...feature, base: { kind: "commit", commit: "9f8e7d6c5b4a39281706f5e4d3c2b1a098765432" } };
		const markup = render({ worktree, onto: initialOnto(worktree.base) });
		expect(ontoValue(markup)).toBe("9f8e7d6c5b4a39281706f5e4d3c2b1a098765432");
		expect(markup).toContain("Timber saved commit 9f8e7d6 as the base of this worktree, so Onto starts from its full hash.");
		expect(markup).toContain(`timber rebase --base 9f8e7d6c5b4a39281706f5e4d3c2b1a098765432 --result-file &lt;temporary file&gt; -- ${FEATURE}`);
	});

	test("a worktree with no saved base says so, starts empty, and passes no base", async () => {
		const { worktree, markup } = await opened("/work/timber");
		expect(worktree.base).toEqual({ kind: "unassigned" });
		expect(ontoValue(markup)).toBe("");
		expect(markup).toContain("No saved base");
		expect(markup).toContain("timber rebase --result-file &lt;temporary file&gt; -- /work/timber<");
	});

	test("invalid metadata is a warning, and no base is filled in or guessed", () => {
		const markup = render({ worktree: { ...feature, base: { kind: "invalid", reason: "stale" } } });
		expect(markup).toMatch(/<p class="dialog-note saved-base-warning" role="note">Timber found a saved base for this worktree but cannot use it/);
		expect(markup).toContain(`timber rebase --result-file &lt;temporary file&gt; -- ${FEATURE}`);
	});

	test("on a Timber that reports no base, the dialog says nothing about one and starts empty", () => {
		const markup = render({ worktree: { ...feature, base: null } });
		expect(markup).not.toContain("saved-base-warning");
		expect(markup).not.toContain("No saved base");
		expect(markup).not.toContain("as the base of this worktree");
		expect(markup).toContain(`timber rebase --result-file &lt;temporary file&gt; -- ${FEATURE}`);
	});
});

describe("resolving a paused rebase with timber rebase --resolve", () => {
	const conflicts: RebaseConflicts = {
		outcome: "conflicts", base: "refs/remotes/origin/main", baseCommit: null, originalTip: null, conflicts: ["src/a.ts", "docs/read me.md"],
		failure: { command: "timber rebase", diagnostic: "Rebase paused with conflicts.", output: null },
	} as RebaseConflicts;
	const read = (agent: unknown): TimberSettingsReadResult => ({
		outcome: "read", command: "timber __app-config read",
		settings: { scope: "repository", path: "/r/.timber.toml", exists: true, tracked: false, revision: null, values: {}, effective: { agent } as TimberValues, credentials: {} as never },
	});

	test("the button names Timber's [agent], by the agent its command is, or else by its executable", () => {
		expect(resolveChoice(true, read({ command: "claude", args: [], enabled: false, resolve_handoff: "claude" }))).toEqual({ label: "Resolve with Claude Code", blocked: null, send: null });
		expect(resolveChoice(true, read({ command: "/opt/bin/my-wrapper", args: [], resolve_handoff: "wrapper" }))).toEqual({ label: "Resolve with my-wrapper", blocked: null, send: null });
	});

	test("the button is off, with the reason, when Timber cannot resolve", () => {
		const off = (blocked: string) => ({ label: RESOLVE_WITH_AI, blocked, send: null });
		expect(resolveChoice(false, read({ command: "claude", resolve_handoff: "claude" }))).toEqual(off(RESOLVE_BLOCKED.timber));
		expect(resolveChoice(true, null)).toEqual(off(RESOLVE_BLOCKED.reading));
		const failed: TimberSettingsReadResult = { outcome: "failed", failure: { command: null, diagnostic: "Timber did not answer.", output: null } };
		expect(resolveChoice(true, failed).blocked).toBe("Timber's settings for this repository could not be read: Timber did not answer.");
	});

	test("with no handoff, or no [agent] at all, the button is Send to agent, with why", () => {
		const send = (reason: SendReason) => ({ label: SEND_TO_AGENT, blocked: null, send: reason });
		expect(resolveChoice(true, read(undefined))).toEqual(send("no-agent"));
		expect(resolveChoice(true, read(false))).toEqual(send("no-agent"));
		expect(resolveChoice(true, read({ command: "" }))).toEqual(send("no-agent"));
		expect(resolveChoice(true, read({ command: "claude" }))).toEqual(send("no-handoff"));
		expect(resolveChoice(true, read({ command: "claude", resolve_handoff: "auto" }))).toEqual(send("no-handoff"));
	});

	const view = (change: Partial<RebaseDialogViewProps>) => renderToStaticMarkup(
		<RebaseDialogView worktree={feature} path={FEATURE} bases={[]} onto="" onOnto={() => {}} submission={{ running: false, failure: null }} onSubmit={() => {}} onClose={() => {}} conflicts={conflicts} {...change} />,
	);

	test("the conflicts view shows the optional note, the command it runs, and the agent button beside Open a terminal here", () => {
		const markup = view({ resolve: { label: "Resolve with Claude Code", blocked: null, send: null } });
		expect(markup).toContain(RESOLVE_NOTE_LABEL);
		expect(markup).toContain(`<textarea`);
		expect(markup).toContain(`maxLength="${RESOLVE_NOTE_LIMIT}"`);
		expect(markup).toContain(`timber rebase --resolve -- ${FEATURE}`);
		expect(markup).toMatch(/>Resolve with Claude Code<\/button><button type="button" class="button primary">Open a terminal here</);
		expect(markup).toContain(`aria-disabled="false" title="${RESOLVE_WITH_AGENT_TITLE}"`);
		expect(view({ resolve: { label: "Resolve with Claude Code", blocked: null, send: null }, note: "Keep the tests" })).toContain(`timber rebase --resolve &#x27;--resolve-note=Keep the tests&#x27; -- ${FEATURE}`);
	});

	test("an agent button that is off stays focusable, with its reason as the tooltip, and Open a terminal here still works", () => {
		const markup = view({ resolve: { label: RESOLVE_WITH_AI, blocked: RESOLVE_BLOCKED.timber, send: null } });
		expect(markup).toContain(`aria-disabled="true" title="${RESOLVE_BLOCKED.timber}">Resolve with AI</button>`);
		expect(markup).toContain('<button type="button" class="button primary">Open a terminal here</button>');
		// Before the dialog has read Timber's settings, it is off too.
		expect(view({})).toContain(`aria-disabled="true" title="${RESOLVE_BLOCKED.reading.replaceAll("'", "&#x27;")}">Resolve with AI</button>`);
		// A note Timber would refuse keeps it off.
		expect(view({ resolve: { label: "Resolve with Claude Code", blocked: null, send: null }, note: "x".repeat(RESOLVE_NOTE_LIMIT + 1) })).toContain(`aria-disabled="true" title="${RESOLVE_BLOCKED.note}"`);
	});

	test("in send mode the view shows Timber's backup command instead of the resolve, why, and the link, with no note limit", () => {
		const markup = view({ resolve: { label: SEND_TO_AGENT, blocked: null, send: "no-handoff" }, note: "x".repeat(RESOLVE_NOTE_LIMIT + 1) });
		expect(markup).toContain(`timber backup create --paused-rebase --result-file &lt;temporary file&gt; -- ${FEATURE}`);
		expect(markup).not.toContain("timber rebase --resolve");
		expect(markup).not.toContain("maxLength=");
		expect(markup).toContain(SEND_NOTE_HINT);
		expect(markup).toContain(SEND_TO_AGENT_WHY["no-handoff"].link);
		expect(markup).toContain(`aria-disabled="false" title="${SEND_TO_AGENT_TITLE.replaceAll("'", "&#x27;")}">${SEND_TO_AGENT}</button>`);
		expect(view({ resolve: { label: SEND_TO_AGENT, blocked: null, send: "no-agent" } })).toContain(SEND_TO_AGENT_WHY["no-agent"].link);
	});

	/** The sample repositories, with the feature worktree clean, so the pretend rebase runs and stops on conflicts. */
	async function pausedStore() {
		const samples = structuredClone(sampleRepositories);
		for (const worktree of samples[0]!.worktrees) if (worktree.path === FEATURE) worktree.changes = { kind: "known", modified: [], untracked: [] };
		const engine = createMockEngine(samples, sampleTimberStatuses.ready);
		engine.endRebaseResults("conflicts");
		const { store } = await startedStore(engine);
		const result = await store.rebaseWorktree({ repository: TIMBER, worktree: FEATURE, onto: "origin/main" });
		if (result.outcome !== "conflicts") throw new Error(`expected conflicts, got ${result.outcome}`);
		return { store, engine };
	}

	test("the sample repository's [agent] can resolve, so the button names it", async () => {
		const { store } = await pausedStore();
		expect(resolveChoice(true, await store.readTimberSettings({ scope: "repository", repository: TIMBER }))).toEqual({ label: "Resolve with Claude Code", blocked: null, send: null });
	});

	test("Resolve opens a terminal running timber rebase --resolve in the worktree, and Timber's backup is listed after", async () => {
		const { store, engine } = await pausedStore();
		const before = await engine.readBackups(TIMBER);
		store.showSession(diffTabOf(store.getState(), store.getState().selection!.worktree)?.id ?? "");
		await store.resolveRebaseConflicts(TIMBER, FEATURE, "");
		await settle();
		const [session] = sessionsOf(store.getState(), feature.id);
		expect(session).toMatchObject({ kind: "timber", name: "Resolve", command: `${sampleTimberStatuses.ready.path} rebase --resolve -- ${FEATURE}` });
		expect(store.getState().tab).toBe("workspace");
		expect(store.getState().shownSessions[feature.id]).toBe(session!.id);
		const after = await engine.readBackups(TIMBER);
		if (before.state !== "listed" || after.state !== "listed") throw new Error("expected backup lists");
		expect(after.backups.length).toBe(before.backups.length + 1);
		expect(after.backups.at(-1)).toMatchObject({ worktreePath: FEATURE, protection: { protected: true } });
	});

	test("a filled note goes to Timber as --resolve-note, as typed, and a blank one is left out", async () => {
		const hostile = "Don't touch $(rm -rf ~) or `ls`;\nkeep \"both\" sides";
		const resolved = async (note: string) => {
			const { store } = await pausedStore();
			await store.resolveRebaseConflicts(TIMBER, FEATURE, note);
			await settle();
			return sessionsOf(store.getState(), feature.id)[0];
		};
		const noted = await resolved(hostile);
		const blank = await resolved(" \n\t ");
		expect(noted!.command).toBe(describeCommandLine([sampleTimberStatuses.ready.path, "rebase", "--resolve", `--resolve-note=${hostile}`, "--", FEATURE]));
		expect(blank!.command).toBe(`${sampleTimberStatuses.ready.path} rebase --resolve -- ${FEATURE}`);
	});

	test("a second Resolve while Timber still resolves there shows that session, and starts no second backup or agent", async () => {
		const { store, engine } = await pausedStore();
		await store.resolveRebaseConflicts(TIMBER, FEATURE, "");
		await settle();
		const backups = await engine.readBackups(TIMBER);
		await store.resolveRebaseConflicts(TIMBER, FEATURE, "again");
		await settle();
		const sessions = sessionsOf(store.getState(), feature.id);
		expect(sessions).toHaveLength(1);
		expect(store.getState().shownSessions[feature.id]).toBe(sessions[0]!.id);
		expect(store.getState().toasts.map(toast => toast.text)).toContain(RESOLVE_ALREADY_RUNNING);
		expect(await engine.readBackups(TIMBER)).toEqual(backups);
	});

	test("with no rebase paused there, Timber is not started, so it cannot start a new rebase, and the pane says why", async () => {
		const { store, engine } = await pausedStore();
		engine.endRebaseResults("rebased");
		await store.rebaseWorktree({ repository: TIMBER, worktree: FEATURE, onto: "origin/main" });
		await store.resolveRebaseConflicts(TIMBER, FEATURE, "");
		await settle();
		expect(sessionsOf(store.getState(), feature.id)).toEqual([]);
		expect(store.getState().terminalProblem?.message).toContain(`No rebase is paused in ${FEATURE} now`);
	});

	test("a worktree no longer in the list starts nothing, and a toast says so", async () => {
		const { store } = await pausedStore();
		await store.resolveRebaseConflicts(TIMBER, "/work/elsewhere", "");
		await settle();
		expect(store.getState().terminals).toEqual([]);
		expect(store.getState().toasts.map(toast => toast.text)).toContain("/work/elsewhere is no longer in the list, so Timber was not asked to resolve its rebase.");
	});
});
