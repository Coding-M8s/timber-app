import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine, sampleMergedRepository, sampleRepositories, sampleTimberStatuses } from "../src/mainview/engine/mock";
import { backupNotMade, conflictsWords, describeBackupMade, describeBackupWarning, rebaseConflictsPrompt, resolveChoice, sendSettingsRequest } from "../src/mainview/rebase-format";
import type { TimberSettingsReadResult, TimberValues } from "../src/shared/timber-config";
import { sessionsOf } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { pastEnter } from "./support/enter";

/**
 * Send to agent (issue 779), offered with or without a resolve handoff (issue 1181): the app backs the
 * paused rebase up through Timber first, and only then pastes the conflicts
 * into an agent. The mock acts out Timber's backup.
 */

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
const feature = sampleRepositories[0]!.worktrees.find(worktree => worktree.path === FEATURE)!;
const SIZE = { cols: 80, rows: 24 };

/** The sample with the feature worktree clean and its rebase paused on conflicts, and Claude Code running there. */
async function paused(change: (engine: ReturnType<typeof createMockEngine>) => void = () => {}) {
	const samples = structuredClone(sampleRepositories);
	for (const worktree of samples[0]!.worktrees) if (worktree.path === FEATURE) worktree.changes = { kind: "known", modified: [], untracked: [] };
	const engine = createMockEngine(samples, sampleTimberStatuses.ready);
	change(engine);
	engine.endRebaseResults("conflicts");
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(feature.id);
	const result = await store.rebaseWorktree({ repository: TIMBER, worktree: FEATURE, onto: "origin/main" });
	if (result.outcome !== "conflicts") throw new Error(`expected conflicts, got ${result.outcome}`);
	await store.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24, agent: "Claude Code" });
	await settle();
	const agent = sessionsOf(store.getState(), feature.id).find(session => session.kind === "agent")!;
	const message = rebaseConflictsPrompt(result.conflicts, "Keep both sides of the retry change.");
	return { engine, store, agent, conflicts: result.conflicts, result, message };
}

const backupsOf = async (engine: ReturnType<typeof createMockEngine>) => {
	const list = await engine.readBackups(TIMBER);
	if (list.state !== "listed") throw new Error("expected a backup list");
	return list.backups;
};

describe("Send to agent", () => {
	test("the prompt quotes each conflicted file on its own line, says not to continue or abort, and holds the note as typed", () => {
		const prompt = rebaseConflictsPrompt(["src/a.ts", "docs/read me.md", "we\"ird\nname.ts"], "Keep $(this) `as is`;\r\nand this");
		expect(prompt).toContain('- "src/a.ts"\n- "docs/read me.md"\n- "we\\"ird\\nname.ts"');
		expect(prompt).toContain("Do not run git rebase --continue, git rebase --abort, or git rebase --skip, and do not commit.");
		expect(prompt.endsWith("Note: Keep $(this) `as is`;\nand this")).toBe(true);
		expect(prompt).not.toContain("\r");
		expect(rebaseConflictsPrompt(["a"], "  ")).not.toContain("Note:");
	});

	test("the sample repository with its own [agent] and no handoff offers only Send to agent", async () => {
		const engine = createMockEngine([...structuredClone(sampleRepositories), structuredClone(sampleMergedRepository)], sampleTimberStatuses.ready);
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		expect(resolveChoice(true, await store.readTimberSettings({ scope: "repository", repository: "/work/storefront" }))).toEqual({ resolve: { kind: "missing", why: "no-handoff" }, sendBlocked: null });
	});

	test("Timber backs the worktree up first, then the prompt is pasted with no Enter, and the backup is listed", async () => {
		const { engine, store, agent, message } = await paused();
		const before = (await backupsOf(engine)).length;
		store.openDialog({ kind: "send-rebase-conflicts", repository: TIMBER, worktree: feature.id, path: FEATURE, conflicts: [], note: "" });
		const sent = await store.sendRebaseConflicts({ worktree: feature.id, session: agent.id, message, backup: null, size: SIZE });
		expect(sent).toMatchObject({ problem: null, failure: null });
		expect(sent.backup).not.toBeNull();
		expect(engine.pausedRebaseBackups()).toBe(1);
		expect(engine.pastedInto(agent.id)).toEqual([message]);
		await pastEnter();
		expect(engine.promptsSentTo(agent.id)).toEqual([]);
		expect(store.getState().dialog).toBeNull();
		expect(store.getState().toasts.map(toast => toast.text)).toContain(conflictsWords(sent.backup!).sent("Claude Code"));
		const after = await backupsOf(engine);
		expect(after.length).toBe(before + 1);
		expect(after.at(-1)).toMatchObject({ id: sent.backup, worktreePath: FEATURE });
	});

	test("when the backup is refused, nothing is sent", async () => {
		const { engine, store, agent, message } = await paused();
		engine.endPausedRebaseBackups("refused");
		const sent = await store.sendRebaseConflicts({ worktree: feature.id, session: agent.id, message, backup: null, size: SIZE });
		expect(sent.backup).toBeNull();
		expect(sent.failure).not.toBeNull();
		expect(sent.problem).toBe(backupNotMade({ outcome: "refused", failure: sent.failure! }));
		expect(engine.pastedInto(agent.id)).toEqual([]);
	});

	test("sending again after the backup was made reuses it rather than backing up twice", async () => {
		const { engine, store, agent, message } = await paused();
		const first = await store.sendRebaseConflicts({ worktree: feature.id, session: "not-a-session", message, backup: null, size: SIZE });
		// A wrong target is caught before the backup runs.
		expect(first).toEqual({ problem: "That session is not an agent of this worktree.", failure: null, backup: null });
		expect(engine.pausedRebaseBackups()).toBe(0);
		const made = await store.sendRebaseConflicts({ worktree: feature.id, session: agent.id, message, backup: "20261211-000000-kept", size: SIZE });
		expect(made).toEqual({ problem: null, failure: null, backup: "20261211-000000-kept" });
		expect(engine.pausedRebaseBackups()).toBe(0);
		expect(engine.pastedInto(agent.id)).toEqual([message]);
	});

	test("a prompt that cannot be pasted is refused before any backup", async () => {
		const { engine, store, agent } = await paused();
		const sent = await store.sendRebaseConflicts({ worktree: feature.id, session: agent.id, message: "bad\u0007bell", backup: null, size: SIZE });
		expect(sent.problem).toContain("control or invisible character");
		expect(engine.pausedRebaseBackups()).toBe(0);
	});

	test("the Send dialog shows the prompt and Timber's backup command, with no Copy", async () => {
		const { store, conflicts } = await paused();
		store.openDialog({ kind: "send-rebase-conflicts", repository: TIMBER, worktree: feature.id, path: FEATURE, conflicts, note: "Keep it" });
		await settle();
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain("Send rebase conflicts");
		expect(markup).toContain(`timber backup create --paused-rebase --result-file &lt;temporary file&gt; -- ${FEATURE}`);
		expect(markup).toContain("Note: Keep it");
		expect(markup).not.toContain("Copy review");
	});

	test("the backup runs before anything is pasted", async () => {
		const order: string[] = [];
		const { store, agent, message } = await paused(engine => {
			const backUp = engine.backupPausedRebase.bind(engine);
			const paste = engine.pasteTerminal.bind(engine);
			engine.backupPausedRebase = async request => {
				order.push("backup");
				return backUp(request);
			};
			engine.pasteTerminal = async (id, text) => {
				order.push("paste");
				return paste(id, text);
			};
		});
		await store.sendRebaseConflicts({ worktree: feature.id, session: agent.id, message, backup: null, size: SIZE });
		expect(order).toEqual(["backup", "paste"]);
	});

	test("with no agent picked, the default agent starts once the backup is made and gets the prompt once ready, with no Enter", async () => {
		const { engine, store, message } = await paused();
		engine.holdNewAgents(true);
		store.openDialog({ kind: "send-rebase-conflicts", repository: TIMBER, worktree: feature.id, path: FEATURE, conflicts: [], note: "" });
		const sent = await store.sendRebaseConflicts({ worktree: feature.id, session: null, message, backup: null, size: SIZE });
		expect(sent).toMatchObject({ problem: null, failure: null });
		await settle();
		expect(store.getState().dialog).toBeNull();
		const started = sessionsOf(store.getState(), feature.id).filter(session => session.kind === "agent").at(-1)!;
		expect(store.getState().toasts.map(toast => toast.text)).toContain(conflictsWords(sent.backup!).started(started.name));
		expect(engine.pastedInto(started.id)).toEqual([]);
		engine.agentReady(started.id);
		await settle();
		await settle();
		expect(engine.pastedInto(started.id)).toEqual([message]);
		await pastEnter();
		expect(engine.promptsSentTo(started.id)).toEqual([]);
		expect(store.getState().toasts.map(toast => toast.text)).toContain(conflictsWords(sent.backup!).sent(started.name));
	});

	test("a backup made with expired backups left over still sends, with a warning", async () => {
		const { engine, store, agent, message } = await paused();
		engine.endPausedRebaseBackups("cleanup-partial");
		const sent = await store.sendRebaseConflicts({ worktree: feature.id, session: agent.id, message, backup: null, size: SIZE });
		expect(sent).toMatchObject({ problem: null, failure: null });
		expect(store.getState().toasts.map(toast => toast.text)).toContain(describeBackupWarning(sent.backup!));
		expect(engine.pastedInto(agent.id)).toEqual([message]);
	});

	test("a paste that fails after the backup says the backup was made and hands it back for the next Send", async () => {
		const { engine, store, agent, message } = await paused(engine => {
			engine.pasteTerminal = async () => ({ outcome: "not-pasted", message: "The session ended." }) as never;
		});
		const sent = await store.sendRebaseConflicts({ worktree: feature.id, session: agent.id, message, backup: null, size: SIZE });
		expect(sent.backup).not.toBeNull();
		expect(sent.problem).toBe(`The session ended. ${describeBackupMade(sent.backup!)}`);
		expect(engine.pausedRebaseBackups()).toBe(1);
	});

	test("a session that starts while the backup is made refuses the new agent, and the next Send reuses the backup", async () => {
		const { engine, store, message } = await paused();
		const backUp = engine.backupPausedRebase.bind(engine);
		const open = engine.openTerminal.bind(engine);
		let release = () => {};
		const held = new Promise<void>(resolve => {
			release = resolve;
		});
		engine.openTerminal = async request => {
			if (request.review === undefined) await held;
			return open(request);
		};
		let other: Promise<void> | undefined;
		engine.backupPausedRebase = async request => {
			const made = await backUp(request);
			other = store.openTerminal({ repository: TIMBER, worktree: FEATURE, ...SIZE });
			return made;
		};
		const before = (await backupsOf(engine)).map(backup => backup.id);
		const sent = await store.sendRebaseConflicts({ worktree: feature.id, session: null, message, backup: null, size: SIZE });
		const made = (await backupsOf(engine)).map(backup => backup.id).filter(id => !before.includes(id));
		expect(sent.problem).toContain("Another session is starting there.");
		expect(made).toEqual([sent.backup!]);
		release();
		await other;
		expect((await store.sendRebaseConflicts({ worktree: feature.id, session: null, message, backup: sent.backup, size: SIZE })).problem).toBeNull();
		expect(await backupsOf(engine)).toHaveLength(before.length + 1);
	});

	test("an engine that does not answer about the backup sends nothing", async () => {
		const { engine, store, agent, message } = await paused(engine => {
			engine.backupPausedRebase = async () => {
				throw new Error("gone");
			};
		});
		const sent = await store.sendRebaseConflicts({ worktree: feature.id, session: agent.id, message, backup: null, size: SIZE });
		expect(sent.backup).toBeNull();
		expect(sent.failure?.diagnostic).toContain("Settings, Backups");
		expect(engine.pastedInto(agent.id)).toEqual([]);
	});

	test("Cancel in the Send dialog gives the paused Rebase dialog back, with its files and note", async () => {
		const { store, conflicts, result } = await paused();
		const back = { kind: "rebase-worktree" as const, repository: TIMBER, worktree: feature.id, paused: { conflicts: result, label: "feature", note: "Keep it" } };
		store.openDialog({ kind: "send-rebase-conflicts", repository: TIMBER, worktree: feature.id, path: FEATURE, conflicts, note: "Keep it", back });
		store.closeDialog();
		expect(store.getState().dialog).toEqual(back);
		await settle();
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain(">Keep it</textarea>");
		expect(markup).toContain(`<li>${conflicts[0]}</li>`);
		// Settings opened from its link gives it back too.
		store.openDialog({ kind: "settings", section: "agents", repository: TIMBER, group: "rebase-conflicts", back });
		store.closeDialog();
		expect(store.getState().dialog).toEqual(back);
		store.closeDialog();
		expect(store.getState().dialog).toBeNull();
	});

	test("the link opens Settings at the scope whose [agent] is in effect", () => {
		const back = { kind: "rebase-worktree" as const, repository: "/r", worktree: "w" };
		const read = (values: TimberValues): TimberSettingsReadResult => ({
			outcome: "read", command: "timber __app-config read",
			settings: { scope: "repository", path: "/r/.timber.toml", exists: true, tracked: false, revision: null, values, effective: values, credentials: {} as never },
		});
		const own = read({ agent: { command: "claude", args: [], enabled: false } });
		expect(sendSettingsRequest("no-handoff", own, "/r", back)).toEqual({ kind: "settings", section: "agents", repository: "/r", group: "rebase-conflicts-repository", back });
		expect(sendSettingsRequest("no-handoff", read({}), "/r", back)).toEqual({ kind: "settings", section: "agents", repository: "/r", group: "rebase-conflicts", back });
		expect(sendSettingsRequest("no-agent", read({ agent: false }), "/r", back)).toEqual({ kind: "settings", section: "repository", repository: "/r", group: "agent", back });
		expect(sendSettingsRequest("no-agent", read({}), "/r", back)).toEqual({ kind: "settings", section: "machine", group: "agent", back });
	});
});
