import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { RebaseDialogView, type RebaseDialogViewProps, rebaseResultCommandFor } from "../src/mainview/components/RebaseDialog";
import { createMockEngine, sampleMergedAdminRepository, sampleRepositories, sampleTimberStatuses } from "../src/mainview/engine/mock";
import { MOCK_RESOLVE_FAILURE } from "../src/mainview/engine/mock-terminals";
import {
	RESOLVE_ALREADY_RUNNING, RESOLVE_BLOCKED, RESOLVE_NOTE_LABEL, RESOLVE_WITH_AGENT_TITLE, RESOLVE_WITH_AI, HANDOFF_SETTINGS_LINK, SEND_BLOCKED, SEND_NOTE_HINT, SEND_TO_AGENT, SEND_TO_AGENT_TITLE, SEND_TO_AGENT_WHY,
	type RebaseConflicts, type ResolveChoice, type SendReason, COMMIT_BASE_STAYS, describeDirty, describeOnto, describeRewrites, ontoBases, rebasePlan, resolveChoice,
} from "../src/mainview/rebase-format";
import { sessionsOf } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { describeCommandLine } from "../src/shared/command-line";
import type { Worktree } from "../src/shared/model";
import { initialOnto, pickedBase, typedBase } from "../src/shared/rebase-command";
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
		bases: [{ selector: "refs/heads/main", name: "main", kind: "local" }, { selector: "origin/main", name: "origin/main", kind: "remote" }],
		onto: typedBase(""),
		onOnto: () => {},
		submission: { running: false, failure: null },
		onSubmit: () => {},
		onClose: () => {},
		...change,
	});
	const render = (change: Partial<RebaseDialogViewProps> = {}) => renderToStaticMarkup(<RebaseDialogView {...props(change)} />);
	const ontoValue = (markup: string) => /<input [^>]*role="combobox"[^>]*value="([^"]*)"/.exec(markup)?.[1];

	test("the footer shows the exact command for what is typed, and nothing typed passes no base", () => {
		expect(render()).toContain(`timber rebase --result-file &lt;temporary file&gt; -- ${FEATURE}`);
		expect(rebaseResultCommandFor(FEATURE, typedBase(""))).toBe(`timber rebase --result-file <temporary file> -- ${FEATURE}`);
		expect(rebaseResultCommandFor("/work/my repo", typedBase(" origin/main "))).toBe("timber rebase --base origin/main --result-file <temporary file> -- '/work/my repo'");
		expect(render({ onto: typedBase("origin/main") })).toContain(`timber rebase --base origin/main --result-file &lt;temporary file&gt; -- ${FEATURE}`);
	});

	test("the picker offers local branches by name, marked local, and remote branches by remote name", () => {
		const markup = render();
		expect(markup).toContain('<span class="branch-name">main</span><span class="branch-kind">local</span>');
		expect(markup).toContain('<span class="branch-name">origin/main</span><span class="branch-kind">saved base, remote</span>');
		expect(markup).not.toContain("refs/heads/main");
		expect(markup).toContain("Onto");
	});

	const main = { selector: "refs/heads/main", name: "main", kind: "local" } as const;
	const marker = (markup: string) => /<span id="[^"]*" class="branch-kind branch-input-kind"[^>]*>local<\/span>/.test(markup);

	test("picking local main shows main with a local marker, and the command passes refs/heads/main", () => {
		const markup = render({ onto: pickedBase(main) });
		expect(ontoValue(markup)).toBe("main");
		expect(marker(markup)).toBe(true);
		expect(markup).toContain('title="Given to Timber as refs/heads/main"');
		expect(markup).toContain(`timber rebase --base refs/heads/main --result-file &lt;temporary file&gt; -- ${FEATURE}`);
		expect(rebaseResultCommandFor(FEATURE, pickedBase(main))).toBe(`timber rebase --base refs/heads/main --result-file <temporary file> -- ${FEATURE}`);
		// The local row is the one checked.
		expect(markup).toMatch(/class="branch-option chosen"[^>]*><span class="branch-name">main<\/span>/);
	});

	test("typed text has no marker: a plain main means the remote branch, and refs/heads/main still works", () => {
		const plain = render({ onto: typedBase("main") });
		expect(marker(plain)).toBe(false);
		expect(plain).toContain(`timber rebase --base main --result-file &lt;temporary file&gt; -- ${FEATURE}`);
		expect(plain).not.toContain("branch-option chosen");
		const full = render({ onto: typedBase("refs/heads/main") });
		expect(marker(full)).toBe(false);
		expect(full).toContain(`timber rebase --base refs/heads/main --result-file &lt;temporary file&gt; -- ${FEATURE}`);
	});

	test("files the list shows get Timber's refusal named beforehand, without blocking", () => {
		const dirty: Worktree = { ...feature, changes: { kind: "known", modified: ["a.ts"], untracked: [] } };
		const clean: Worktree = { ...feature, changes: { kind: "known", modified: [], untracked: [] } };
		expect(describeDirty(dirty)).toBe("1 modified file here. Timber refuses to rebase until they are committed or moved away.");
		expect(render({ worktree: dirty })).toContain(describeDirty(dirty)!);
		// Said first, before the fields.
		expect(render({ worktree: dirty }).indexOf("rebase-warning")).toBeLessThan(render({ worktree: dirty }).indexOf("Onto"));
		expect(render({ worktree: dirty })).not.toMatch(/<button type="submit" class="button primary" disabled="">/);
		expect(describeDirty(clean)).toBeNull();
		expect(render({ worktree: clean })).not.toContain("rebase-warning");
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

	test("Onto starts as the saved base: a remote one by remote and branch, a local one by its name, marked local", async () => {
		const remote = await opened(FEATURE);
		expect(ontoValue(remote.markup)).toBe("origin/main");
		expect(remote.markup).toContain("Moves this branch&#x27;s 4 commits on top of origin/main, which has 1 commit this branch does not.");

		const local = await opened("/work/timber-worktrees/spike-new-idea");
		expect(local.worktree.base).toEqual({ kind: "assigned", ref: "refs/heads/main" });
		expect(ontoValue(local.markup)).toBe("main");
		expect(marker(local.markup)).toBe(true);
		expect(marker(remote.markup)).toBe(false);
		expect(local.markup).toContain("timber rebase --base refs/heads/main --result-file &lt;temporary file&gt; -- /work/timber-worktrees/spike-new-idea");
	});

	test("a commit base starts Onto as its full hash, which Timber takes, and is named by its first seven characters", () => {
		const worktree: Worktree = { ...feature, base: { kind: "commit", commit: "9f8e7d6c5b4a39281706f5e4d3c2b1a098765432" } };
		const markup = render({ worktree, onto: initialOnto(worktree.base) });
		expect(ontoValue(markup)).toBe("9f8e7d6c5b4a39281706f5e4d3c2b1a098765432");
		expect(markup).toContain("Commit 9f8e7d6, the base saved for this worktree, by its full hash.");
		// A commit base, saved from a commit or a tag, has no upstream to follow (issue 847).
		expect(markup).toContain("A commit base has no upstream to follow: rebasing onto it again brings in nothing new.");
		expect(describeOnto(worktree.base, typedBase(""), [])).toBe(`Left empty, Timber chooses, starting with the saved base, 9f8e7d6. ${COMMIT_BASE_STAYS}`);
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
		expect(markup).not.toContain("saved for this worktree");
		expect(markup).toContain(`timber rebase --result-file &lt;temporary file&gt; -- ${FEATURE}`);
	});
});

describe("what the Rebase dialog says about the base", () => {
	const saved = (change: Partial<Worktree> = {}): Worktree => ({ ...feature, ...change });
	const bases = [{ selector: "refs/heads/main", name: "main", kind: "local" }, { selector: "origin/main", name: "origin/main", kind: "remote" }, { selector: "origin/next", name: "origin/next", kind: "remote" }] as const;

	test("counts show only for the saved base, which is all the list counted against", () => {
		expect(rebasePlan(saved(), typedBase("origin/main"))).toEqual({
			base: "origin/main", counts: { ahead: 4, behind: 1 },
			sentence: "Moves this branch's 4 commits on top of origin/main, which has 1 commit this branch does not. This was counted at the last fetch; Timber fetches it again first.",
		});
		expect(rebasePlan(saved(), typedBase("origin/next"))).toEqual({ base: "origin/next", counts: null, sentence: "Moves this branch's commits on top of origin/next." });
		expect(rebasePlan(saved(), typedBase(" "))).toEqual({ base: null, counts: null, sentence: "Moves this branch's commits on top of the base Timber chooses." });
		expect(rebasePlan(saved({ baseCounts: { kind: "unreadable" } }), typedBase("origin/main")).counts).toBeNull();
	});

	test("a local base makes no claim about a fetch, and one with nothing new says so", () => {
		const local = saved({ base: { kind: "assigned", ref: "refs/heads/main" }, baseCounts: { kind: "counted", ahead: 1, behind: 0 } });
		const onto = initialOnto(local.base, ["origin"]);
		expect(rebasePlan(local, onto).sentence).toBe("This branch already has every commit of main.");
		expect(rebasePlan({ ...local, baseCounts: { kind: "counted", ahead: 0, behind: 2 } }, onto).sentence).toBe("Moves this branch up to main, which has 2 commits this branch does not.");
		// Typed, the full ref is the same base, said as typed.
		expect(rebasePlan(local, typedBase("refs/heads/main")).sentence).toBe("This branch already has every commit of refs/heads/main.");
	});

	test("a typed plain name is said as typed, never as the local branch of that name", () => {
		const local = saved({ base: { kind: "assigned", ref: "refs/heads/main" }, baseCounts: { kind: "counted", ahead: 1, behind: 0 } });
		expect(rebasePlan(local, typedBase("main"))).toEqual({ base: "main", counts: null, sentence: "Moves this branch's commits on top of main." });
		expect(describeOnto(local.base, typedBase("main"), bases)).toBe("Timber saves it as this worktree's base for next time.");
		expect(describeOnto(local.base, initialOnto(local.base, ["origin"]), bases)).toBeNull();
		expect(describeOnto(local.base, typedBase(""), bases, ["origin"])).toBe("Left empty, Timber chooses, starting with the saved base, main.");
	});

	test("the line under Onto follows the field, and is left out when the list names the saved base", () => {
		const { base } = saved();
		expect(describeOnto(base, typedBase("origin/main"), bases)).toBeNull();
		expect(describeOnto(base, typedBase("origin/main"), null)).toBe("The base saved for this worktree.");
		expect(describeOnto(base, typedBase("origin/next"), bases)).toBe("Timber fetches it first, and saves it as this worktree's base for next time.");
		expect(describeOnto(base, typedBase("refs/heads/main"), bases)).toBe("Timber saves it as this worktree's base for next time.");
		expect(describeOnto(base, typedBase(""), bases)).toBe("Left empty, Timber chooses, starting with the saved base, origin/main.");
		expect(describeOnto(null, typedBase(""), bases)).toBe("Left empty, Timber chooses the base.");
	});

	test("a force push is named only when commits will move and some are on the upstream", () => {
		const rewrites = (change: Partial<Worktree> = {}, onto = "origin/main") => describeRewrites(saved(change).sync, rebasePlan(saved(change), typedBase(onto)));
		expect(rewrites()).toContain("Some are already on origin/feat/github-issue-lookup");
		expect(rewrites()).toContain("use Force push in the desktop app");
		const { sync } = saved();
		if (sync?.kind !== "tracking") throw new Error("unreachable");
		for (const change of [{ sync: { ...sync, ahead: 4 } }, { sync: { kind: "unpublished" } as const }, { baseCounts: null }, { baseCounts: { kind: "counted", ahead: 4, behind: 0 } as const }]) expect(rewrites(change)).not.toContain("force push");
		// Another base, or none, was never counted against, so nothing is said about it.
		for (const onto of ["origin/next", ""]) expect(rewrites({}, onto)).not.toContain("force push");
	});

	test("the worktree's own branch is not offered, and a list not read stays so", () => {
		expect(ontoBases({ branch: "main" }, bases)!.map(branch => branch.selector)).toEqual(["origin/main", "origin/next"]);
		expect(ontoBases({ branch: "main" }, null)).toBeNull();
		expect(ontoBases({ branch: "main" }, undefined)).toBeUndefined();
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

	const offered = (label: string, handoff = "Timber hands the conflicts over as Claude.", mismatch: string | null = null): ResolveChoice => ({ resolve: { kind: "offered", label, handoff, mismatch }, sendBlocked: null });
	const SEND_TITLE = SEND_TO_AGENT_TITLE.replaceAll("'", "&#x27;");

	test("the button names Timber's [agent], by the agent its command is, or else by its executable", () => {
		expect(resolveChoice(true, read({ command: "claude", args: [], enabled: false, resolve_handoff: "claude" }))).toEqual(offered("Resolve with Claude Code"));
		expect(resolveChoice(true, read({ command: "/opt/bin/my-wrapper", args: [], resolve_handoff: "wrapper" }))).toEqual(offered("Resolve with my-wrapper", "Timber hands the conflicts over as Wrapper."));
	});

	test("both are off, each with its reason, while Timber is not ready or its settings are being read", () => {
		expect(resolveChoice(false, read({ command: "claude", resolve_handoff: "claude" }))).toEqual({ resolve: { kind: "off", blocked: RESOLVE_BLOCKED.timber }, sendBlocked: SEND_BLOCKED.timber });
		expect(resolveChoice(false, read({ command: "claude" })).sendBlocked).toBe(SEND_BLOCKED.timber);
		expect(resolveChoice(true, null)).toEqual({ resolve: { kind: "off", blocked: RESOLVE_BLOCKED.reading }, sendBlocked: RESOLVE_BLOCKED.reading });
	});

	test("settings that cannot be read turn off only Resolve, since Send needs nothing from them", () => {
		const failed: TimberSettingsReadResult = { outcome: "failed", failure: { command: null, diagnostic: "Timber did not answer.", output: null } };
		expect(resolveChoice(true, failed)).toEqual({ resolve: { kind: "off", blocked: "Timber's settings for this repository could not be read: Timber did not answer." }, sendBlocked: null });
	});

	test("with no handoff, or no [agent] at all, Resolve is not offered, with why, and Send is", () => {
		const send = (why: SendReason): ResolveChoice => ({ resolve: { kind: "missing", why }, sendBlocked: null });
		expect(resolveChoice(true, read(undefined))).toEqual(send("no-agent"));
		expect(resolveChoice(true, read(false))).toEqual(send("no-agent"));
		expect(resolveChoice(true, read({ command: "" }))).toEqual(send("no-agent"));
		expect(resolveChoice(true, read({ command: "claude" }))).toEqual(send("no-handoff"));
		expect(resolveChoice(true, read({ command: "claude", resolve_handoff: "auto" }))).toEqual(send("no-handoff"));
	});

	test("beside the button, how Timber hands the conflicts over, and why that does not match the coding assistant when it provably does not (issue 1004)", () => {
		const choice = resolveChoice(true, read({ command: "claude", args: [], enabled: true, resolve_handoff: "codex" }));
		expect(choice).toEqual(offered("Resolve with Claude Code", "Timber hands the conflicts over as Codex.", "The handoff is Codex, but the coding assistant is Claude Code. Timber hands these over the same way today, so this works; pick Claude so they match if that changes."));
		// A script that starts Claude Code under another name cannot be told apart from any wrapper: the handoff is said, with no warning.
		const unknown = resolveChoice(true, read({ command: "claude-personal", args: [], enabled: true, resolve_handoff: "codex" }));
		expect(unknown).toEqual(offered("Resolve with claude-personal", "Timber hands the conflicts over as Codex."));
	});

	const view = (change: Partial<RebaseDialogViewProps>) => renderToStaticMarkup(
		<RebaseDialogView worktree={feature} path={FEATURE} bases={[]} onto={typedBase("")} onOnto={() => {}} submission={{ running: false, failure: null }} onSubmit={() => {}} onClose={() => {}} conflicts={conflicts} {...change} />,
	);

	test("with a handoff, the conflicts view shows one note, both commands, and Send to agent right after Resolve, apart from Open a terminal here", () => {
		const markup = view({ resolve: offered("Resolve with Claude Code") });
		expect(markup).toContain(RESOLVE_NOTE_LABEL);
		expect(markup).toContain(`<textarea`);
		// Send takes a longer note, so the field does not cut it.
		expect(markup).not.toContain("maxLength=");
		expect(markup).toContain(`timber rebase --resolve -- ${FEATURE}`);
		const [yourself, agent] = [markup.indexOf("Resolve it yourself"), markup.indexOf("Let an agent resolve it")];
		const between = markup.slice(yourself, agent);
		expect(yourself).toBeGreaterThan(-1);
		expect(between).toContain('class="button primary">Open a terminal here<');
		expect(between).not.toContain("Resolve with Claude Code");
		expect(markup.match(/<textarea/g)).toHaveLength(1);
		expect(markup).toContain(`timber backup create --paused-rebase --result-file &lt;temporary file&gt; -- ${FEATURE}`);
		expect(markup.slice(agent)).toContain(`>Resolve with Claude Code</button><button type="button" class="button" aria-disabled="false" title="${SEND_TITLE}">${SEND_TO_AGENT}</button>`);
		for (const why of Object.values(SEND_TO_AGENT_WHY)) expect(markup).not.toContain(why.link);
		expect(markup).toContain(`aria-disabled="false" title="${RESOLVE_WITH_AGENT_TITLE}"`);
		expect(view({ resolve: offered("Resolve with Claude Code"), note: "Keep the tests" })).toContain(`timber rebase --resolve &#x27;--resolve-note=Keep the tests&#x27; -- ${FEATURE}`);
	});

	test("buttons that are off stay focusable, each with its reason as the tooltip and in the open, and Open a terminal here still works", () => {
		const markup = view({ resolve: resolveChoice(false, null) });
		expect(markup).toContain(`aria-disabled="true" title="${RESOLVE_BLOCKED.timber}">${RESOLVE_WITH_AI}</button>`);
		expect(markup).toContain(`aria-disabled="true" title="${SEND_BLOCKED.timber}">${SEND_TO_AGENT}</button>`);
		expect(markup).toContain('<button type="button" class="button primary">Open a terminal here</button>');
		for (const reason of [RESOLVE_BLOCKED.timber, SEND_BLOCKED.timber]) expect(markup).toContain(`role="note">${reason}</p>`);
		// Before the dialog has read Timber's settings, both are off too, and a moment's wait is only a tooltip.
		const reading = RESOLVE_BLOCKED.reading.replaceAll("'", "&#x27;");
		for (const label of [RESOLVE_WITH_AI, SEND_TO_AGENT]) expect(view({})).toContain(`aria-disabled="true" title="${reading}">${label}</button>`);
		expect(view({})).not.toContain(`${reading}</p>`);
	});

	test("a note over Timber's limit blocks only Resolve, with its reason, and Send stays on", () => {
		const markup = view({ resolve: offered("Resolve with Claude Code"), note: "x".repeat(RESOLVE_NOTE_LIMIT + 1) });
		expect(markup).toContain(`aria-disabled="true" title="${RESOLVE_BLOCKED.note}">Resolve with Claude Code</button>`);
		expect(markup).toContain(`role="note">${RESOLVE_BLOCKED.note}</p>`);
		expect(markup).toContain(`aria-disabled="false" title="${SEND_TITLE}">${SEND_TO_AGENT}</button>`);
	});

	test("with no handoff the view shows only Send to agent, Timber's backup command, why, and the link, with no note limit", () => {
		const missing = (why: SendReason): ResolveChoice => ({ resolve: { kind: "missing", why }, sendBlocked: null });
		const markup = view({ resolve: missing("no-handoff"), note: "x".repeat(RESOLVE_NOTE_LIMIT + 1) });
		expect(markup).toContain(`timber backup create --paused-rebase --result-file &lt;temporary file&gt; -- ${FEATURE}`);
		expect(markup).not.toContain("timber rebase --resolve");
		expect(markup).not.toContain("Resolve with");
		expect(markup).not.toContain("maxLength=");
		expect(markup).not.toContain(RESOLVE_BLOCKED.note);
		expect(markup).toContain(SEND_NOTE_HINT);
		expect(markup).toContain(SEND_TO_AGENT_WHY["no-handoff"].link);
		expect(markup).toContain(`aria-disabled="false" title="${SEND_TITLE}">${SEND_TO_AGENT}</button>`);
		expect(view({ resolve: missing("no-agent") })).toContain(SEND_TO_AGENT_WHY["no-agent"].link);
	});

	test("the conflicts view says the handoff under the button, and a mismatch with a link to the handoff in Settings (issue 1004)", () => {
		const mismatch = "The handoff is Codex, but the coding assistant is Claude Code. Timber hands these over the same way today, so this works; pick Claude so they match if that changes.";
		const markup = view({ resolve: offered("Resolve with Claude Code", "Timber hands the conflicts over as Codex.", mismatch) });
		expect(markup).toContain(">Timber hands the conflicts over as Codex.</p>");
		expect(markup).toContain(`role="note">${mismatch} <button type="button" class="text-button">${HANDOFF_SETTINGS_LINK}</button></p>`);
		// The button still starts Timber: the handoff may still work, so only the words warn.
		expect(markup).toContain(`aria-disabled="false" title="${RESOLVE_WITH_AGENT_TITLE}">Resolve with Claude Code</button>`);
		const matching = view({ resolve: offered("Resolve with Claude Code") });
		expect(matching).toContain("Timber hands the conflicts over as Claude.");
		expect(matching).not.toContain(HANDOFF_SETTINGS_LINK);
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
		expect(resolveChoice(true, await store.readTimberSettings({ scope: "repository", repository: TIMBER }))).toEqual(offered("Resolve with Claude Code"));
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

	test("the pane shows Timber backing up first, and a Resolve that ends early keeps Timber's message, its exit code below it, and stays ended (issue 1004)", async () => {
		const { store, engine } = await pausedStore();
		engine.endRebaseResolves(1);
		await store.resolveRebaseConflicts(TIMBER, FEATURE, "");
		await settle();
		const [session] = sessionsOf(store.getState(), feature.id);
		expect(session).toMatchObject({ kind: "timber", name: "Resolve", state: { kind: "exited", exitCode: 1 } });
		const text = (await engine.readTerminal(session!.id))!.data;
		expect(text).toContain(`Backing up ${FEATURE}, tracked and untracked files (ignored files are not included)...`);
		expect(text.indexOf("Backing up")).toBeLessThan(text.indexOf(MOCK_RESOLVE_FAILURE));
		expect(text.indexOf(MOCK_RESOLVE_FAILURE)).toBeLessThan(text.indexOf("Timber exited with code 1. Its message is above."));
	});

	test("the sample repository with Claude Code and Codex's handoff says they do not match (issue 1004)", async () => {
		const { store } = await startedStore(createMockEngine([...structuredClone(sampleRepositories), structuredClone(sampleMergedAdminRepository)], sampleTimberStatuses.ready));
		const choice = resolveChoice(true, await store.readTimberSettings({ scope: "repository", repository: sampleMergedAdminRepository.path }));
		expect(choice).toEqual(offered("Resolve with Claude Code", "Timber hands the conflicts over as Codex.", expect.stringContaining("but the coding assistant is Claude Code") as never));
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
