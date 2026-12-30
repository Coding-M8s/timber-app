import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createEngineCore } from "../src/bun/engine-core";
import type { Attention } from "../src/shared/attention";
import type { Repository } from "../src/shared/model";
import { type Preferences, defaultPreferences } from "../src/shared/preferences";
import { BEING_REMOVED_ALREADY } from "../src/shared/removals";
import { readReviewRecord } from "../src/shared/review-artifact";
import type { SessionWakes } from "../src/shared/session-wakes";
import type { StartGate, StartPreview } from "../src/shared/sleeping-sessions";
import type { TerminalChange, TerminalSession } from "../src/shared/terminal";
import { fakeEngineParts } from "./support/engine-parts";

/*
 * The glue of the window's messages that the one built handler set took over
 * from src/bun/index.ts (issue 1036): where a terminal change goes, what
 * follows the window's attention, and what a save of the preferences tells the
 * phones. The requests themselves are checked by tests/engine-contract/ and
 * tests/engine-drift.test.ts.
 */

function listening() {
	const heard: string[] = [];
	const tell = (what: string) => () => void heard.push(what);
	const parts = fakeEngineParts({
		events: { tell: name => void heard.push(`window ${name}`), tellPhone: name => void heard.push(`phones ${name}`) },
		sessionLayout: { changed: tell("layout save"), attend: tell("layout attend"), sleepingOrchestratorWorktrees: () => [], asleep: () => [] },
		alerts: { changed: tell("alerts changed"), review: tell("alerts review") },
		phoneAlerts: { changed: change => void heard.push(`phone alerts changed ${change.session?.status?.message ?? "none"}`), review: tell("phone alerts review") },
		phoneBells: { changed: tell("bells changed") },
		orchestration: { terminalChanged: change => void heard.push(`runners changed ${change.session?.repository ?? "none"}`) },
		seeSession: id => void heard.push(`seen ${id}`),
		watching: { window: tell("watching") },
		worktreeEdits: { want: async (owner, place) => void heard.push(`edits ${owner} ${place?.worktree ?? "none"}`) },
	});
	return { heard, core: createEngineCore(parts, { by: "window" }) };
}

describe("the window's build of the one handler set (issue 1036)", () => {
	test("a terminal change reaches the window, the save of the sessions, the alerts of the desktop and the phones, and the runners of Orchestration", () => {
		const { heard, core } = listening();
		const change: TerminalChange = { id: "s1", session: null };
		core.terminalChanged(change);
		expect(heard).toEqual(["window terminalChanged", "layout save", "alerts changed", "phone alerts changed none", "bells changed", "runners changed none"]);
		heard.length = 0;
		core.terminalChanged({ id: "s1", session: { id: "s1", repository: "/r", status: null, children: [] } as unknown as TerminalSession });
		expect(heard).toContain("runners changed /r");
	});

	test("the window's attention is kept, followed by the saved sessions, the alerts, what is watched, and its edits, and a session coming forward is seen", () => {
		const { heard, core } = listening();
		const next: Attention = { visible: true, focused: true, selected: { repository: "/r", worktree: "/r-feat", id: "w1" }, session: "s1" };
		core.attend({ ...next, focused: false });
		expect(heard).toEqual(["layout attend", "alerts review", "phone alerts review", "watching", "edits window /r-feat"]);
		heard.length = 0;
		core.attend(next);
		expect(heard).toContain("seen s1");
		expect(core.attention()).toEqual(next);
		heard.length = 0;
		// The same session again is not seen again.
		core.attend(next);
		expect(heard).not.toContain("seen s1");
	});

	test("a save of the preferences tells the phones `agentsChanged` only when the agents or multiplexers changed, after the app's own steps", async () => {
		let saved: Preferences = defaultPreferences();
		const after: string[] = [];
		const told: string[] = [];
		const core = createEngineCore(fakeEngineParts({
			preferences: {
				load: async () => saved,
				save: async change => (saved = { ...saved, ...change }, { outcome: "saved", preferences: saved }),
			},
			events: { tell: () => {}, tellPhone: name => void told.push(name) },
			afterPreferencesSaved: (before, next) => void after.push(`${before.zoom} ${next.zoom}`),
		}), { by: "window" });
		await core.savePreferences({ zoom: 1.25 });
		expect([after, told]).toEqual([[`${defaultPreferences().zoom} 1.25`], []]);
		await core.savePreferences({ agents: [{ name: "Plain", command: "/bin/sh" }] });
		expect(told).toEqual(["agentsChanged"]);
		await core.savePreferences({ multiplexers: [{ name: "tmux", command: "tmux" }] });
		expect(told).toEqual(["agentsChanged", "agentsChanged"]);
	});

	test("a save that did not happen tells nobody", async () => {
		const told: string[] = [];
		const core = createEngineCore(fakeEngineParts({
			preferences: { load: async () => defaultPreferences(), save: async () => ({ outcome: "failed", message: "no" }) },
			events: { tell: () => {}, tellPhone: name => void told.push(name) },
			afterPreferencesSaved: () => void told.push("after"),
		}), { by: "window" });
		expect(await core.savePreferences({ agents: [] })).toEqual({ outcome: "failed", message: "no" });
		expect(told).toEqual([]);
	});

	test("opening a saved session tells the quit save what came of it, also when the open throws", async () => {
		const restored: unknown[] = [];
		const parts = fakeEngineParts({
			saved: { restored: (tag, outcome) => void restored.push([tag, outcome]) },
			terminals: { list: () => [], open: async () => { throw new Error("no pty"); } } as never,
		});
		const core = createEngineCore(parts, { by: "window" });
		await expect(core.openTerminal({ repository: "/r", worktree: "/r", cols: 80, rows: 24, restore: { worktree: "w1", index: 0 } })).rejects.toThrow("no pty");
		expect(restored).toEqual([[{ worktree: "w1", index: 0 }, "failed"]]);
	});
});

describe("what starting an orchestrator would start (issue 1243)", () => {
	const worktree = { id: "w-main", path: "/r", pathExists: true };
	const offered = (sleeping: string[]) => createEngineCore(fakeEngineParts({
		repositories: { includes: async path => path === "/r", agentOf: async () => null },
		find: { known: async () => ({ available: true, worktrees: [worktree] }) as never },
		preferences: { load: async () => defaultPreferences() },
		terminals: { locateAgents: async () => [] },
		sessionLayout: { changed: () => undefined, attend: () => undefined, sleepingOrchestratorWorktrees: () => sleeping, asleep: () => [] },
	}), { by: "window" });

	test("says the orchestrator is asleep only when the main checkout's saved session is one", async () => {
		expect(await offered(["w-main"]).readOrchestrator("/r")).toMatchObject({ asleep: true });
		expect(await offered(["w-other"]).readOrchestrator("/r")).toMatchObject({ asleep: false });
		expect(await offered(["w-main"]).readOrchestrator("/not-listed")).toBeNull();
	});
});

describe("a send of a review's decisions through the core (issue 1603)", () => {
	test("its new agent's start asks, right before the program, whether the worktree is being removed", async () => {
		const answer = readReviewRecord(readFileSync(join(import.meta.dir, "fixtures", "timber-app-review", "app-review-read.json"), "utf8"), "", 0, "/home/me/code/machine a", "read");
		if (!answer.ok) throw new Error(answer.message);
		const record = { ...answer.record, me: { login: "bob", name: null } };
		// A folder that is there, as the listed worktree's must be.
		const request = { repository: "/r", worktree: import.meta.dir };
		const listed = async () => ({ path: "/r", available: true, failure: null, worktrees: [{ id: "w1", path: request.worktree }] }) as unknown as Repository;
		let removing = false;
		const core = createEngineCore(fakeEngineParts({
			find: { known: listed, fresh: listed },
			reviews: { read: async () => ({ ok: true, record }) },
			preferences: { load: async () => ({ ...defaultPreferences(), agents: [{ name: "Plain", command: "/bin/sh" }] }) },
			repositories: { agentOf: async () => null },
			terminals: { list: () => [], locateAgents: async () => [{ name: "Plain", command: "/bin/sh", lookup: { state: "found", path: "/bin/sh" } }] },
			removals: { run: (_request, _by, work) => work(), holds: () => removing },
			wakes: {
				open: async (_: unknown, gate?: StartGate) => {
					removing = true;
					return { outcome: "failed", message: gate?.({} as StartPreview) ?? "No gate was passed on." };
				},
			} as unknown as SessionWakes,
		}), { by: "window" });
		const offer = await core.readReviewSend(request);
		if (!offer.ok || offer.newAgent.name === null) throw new Error(JSON.stringify(offer));
		const { name, command } = offer.newAgent;
		expect(await core.sendReviewDecisions({ ...request, session: null, digest: offer.digest, agent: { name, command } })).toEqual({ outcome: "refused", message: `${BEING_REMOVED_ALREADY} Nothing was sent.` });
	});
});
