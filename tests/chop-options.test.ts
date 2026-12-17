import { describe, expect, test } from "bun:test";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { chopOptionsDiffer, chopOptionsOf } from "../src/shared/chop-options";
import { defaultPreferences } from "../src/shared/preferences";
import type { Settings } from "../src/shared/settings";

const claude = { name: "Claude Code", command: "claude" };
const codex = { name: "Codex", command: "codex" };

describe("what the settings say about a repository's chops (issue 916)", () => {
	test("has Use chops, this repository's own order, and the default agent by name", () => {
		const preferences = { ...defaultPreferences(), useChops: false, chopOrder: { "/r": { favorites: ["B"], rest: ["A"] }, "/other": { favorites: [], rest: ["Z"] } } };
		const found = [claude, codex].map(agent => ({ ...agent, lookup: { state: "found" as const, path: `/bin/${agent.command}` } }));
		expect(chopOptionsOf(preferences, "/r", [claude, codex], found, "Codex")).toEqual({ use: false, arrangement: { favorites: ["B"], rest: ["A"] }, newAgent: { name: "Codex", reason: null } });
		expect(chopOptionsOf(preferences, "/new", [], [], null)).toEqual({ use: false, arrangement: { favorites: [], rest: [] }, newAgent: { name: null, reason: "No agent is saved in Settings, Agents." } });
	});

	test("phones are told of a save that changes the chops, their order, Use chops, or a repository's agent, and of no other", () => {
		const saved = (change: object = {}, agent?: string): Settings => ({ repositories: [{ path: "/r", commonDir: "/r/.git", ...(agent === undefined ? {} : { agent }) }], preferences: { ...defaultPreferences(), ...change } });
		expect(chopOptionsDiffer(saved(), saved())).toBe(false);
		expect(chopOptionsDiffer({ repositories: [] }, { repositories: [], preferences: defaultPreferences() })).toBe(false);
		expect(chopOptionsDiffer(saved(), saved({ zoom: 1.5 }))).toBe(false);
		expect(chopOptionsDiffer(saved(), saved({ useChops: false }))).toBe(true);
		expect(chopOptionsDiffer(saved(), saved({ chopOrder: { "/r": { favorites: ["A"], rest: [] } } }))).toBe(true);
		expect(chopOptionsDiffer(saved(), saved({ chops: [{ name: "A", kind: "command", text: "a", description: "", agent: null, repository: null, sound: null }] }))).toBe(true);
		expect(chopOptionsDiffer(saved(), saved({}, "Codex"))).toBe(true);
	});

	test("the mock answers it for a listed repository, and holds a run to what was shown, as the main process does", async () => {
		const engine = createMockEngine(sampleRepositories);
		const repository = sampleRepositories.find(each => each.name === "timber")!;
		expect(await engine.readChopOptions("/elsewhere")).toBeNull();
		expect(await engine.readChopOptions(repository.path)).toMatchObject({ use: true, arrangement: { favorites: [], rest: [] }, newAgent: { reason: null } });
		const request = { repository: repository.path, worktree: repository.worktrees[0]!.path, chop: "Test", cols: 80, rows: 24 };
		expect(await engine.runChop({ ...request, shown: { kind: "command", text: "old", agent: null } })).toMatchObject({ outcome: "changed", chop: { text: "bun test" } });
		expect(await engine.runChop({ ...request, shown: { kind: "command", text: "bun test", agent: null } })).toMatchObject({ outcome: "opened", session: { name: "Test" } });
	});
});
