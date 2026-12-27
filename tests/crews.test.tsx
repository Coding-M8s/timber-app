import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CrewsGroup } from "../src/mainview/components/settings/CrewsGroup";
import { CREW_LIMIT, type CrewSettings, crewFor, crewNameProblem, forgetCrewRepository, noCrews, readCrewSettings, renameRoleAgents, roleFor, salvageCrewSettings, sameCrewSettings, writeCrewSettings } from "../src/shared/crews";
import { defaultPreferences, readPreferences, writePreferences } from "../src/shared/preferences";
import { crewsAfterRenames, renamedAgents } from "../src/mainview/components/settings/agents-section-parts";
import { type CrewSources, addCrew, barredFromRoles, crewsDraftOf, crewsModel, editFallback, editRole, pickCrew, removeCrew, renameCrew, toolsOf } from "../src/mainview/crews-format";
import type { AgentLocation } from "../src/shared/agent-lookup";

/** Roles and saved crews (issue 1231): what is kept, which crew a repository uses, and what Settings saves of a draft. */

const DUO: CrewSettings = {
	list: [
		{ name: "Duo", orchestrator: { agent: "Claude Code", model: "opus", effort: "high" }, implementer: { agent: "Codex" } },
		{ name: "Solo", reviewer: { agent: "Codex" } },
	],
	default: "Duo",
	repositories: { "/work/b": "Solo" },
};
const AGENTS = [{ name: "Claude Code", command: "claude" }, { name: "Codex", command: "codex" }, { name: "Cursor", command: "cursor-agent" }];
const LOCATIONS: AgentLocation[] = AGENTS.map(({ name, command }) => ({ name, command, lookup: { state: "found", path: `/bin/${command}` } }));
const sources = (change: Partial<CrewSources> = {}): CrewSources => ({ saved: DUO, agents: AGENTS, locations: LOCATIONS, signInKinds: {}, lists: {}, ...change });

describe("the crew a repository uses", () => {
	test("its own, else the default, else none", () => {
		expect(crewFor(DUO, "/work/a")?.name).toBe("Duo");
		expect(crewFor(DUO, "/work/b")?.name).toBe("Solo");
		expect(crewFor({ ...DUO, default: "" }, "/work/a")).toBeNull();
		expect(crewFor(noCrews(), "constructor")).toBeNull();
		expect(roleFor(DUO, "/work/a", "implementer")).toEqual({ agent: "Codex" });
		expect(roleFor(DUO, "/work/b", "implementer")).toBeNull();
	});

	test("a repository that left the app is forgotten", () => {
		expect(forgetCrewRepository(DUO, "/work/b").repositories).toEqual({});
		expect(forgetCrewRepository(DUO, "/work/a")).toEqual(DUO);
	});

	test("a name is needed, and no two crews share one", () => {
		expect(crewNameProblem("  ", [])).toBe("Give the crew a name.");
		expect(crewNameProblem("duo", ["Duo"])).toBe('Another crew is already called "duo".');
		expect(crewNameProblem("Trio", ["Duo"])).toBeNull();
	});
});

describe("what is kept", () => {
	test("crews are written and read back as they are, with the preferences", () => {
		expect(readCrewSettings(writeCrewSettings(DUO))).toEqual(DUO);
		const preferences = { ...defaultPreferences(), crews: DUO };
		expect(readPreferences(writePreferences(preferences)).crews).toEqual(DUO);
		expect(sameCrewSettings(DUO, writeCrewSettings(DUO))).toBe(true);
		expect(sameCrewSettings(DUO, { ...DUO, default: "Solo" })).toBe(false);
		expect(sameCrewSettings(DUO, { ...DUO, repositories: { "/work/b": "Duo" } })).toBe(false);
	});

	test("a change that cannot be read whole is refused, and a saved value keeps what can be", () => {
		const broken = {
			list: [{ name: "Duo", implementer: { agent: "Codex", model: "-x" }, reviewer: { agent: "Codex" } }, { name: "" }, { name: "duo" }],
			default: "Gone",
			repositories: { "/work/a": "Duo", "/work/b": "Gone" },
		};
		expect(readCrewSettings(broken)).toBeUndefined();
		expect(salvageCrewSettings(broken)).toEqual({ list: [{ name: "Duo", reviewer: { agent: "Codex" } }], default: "", repositories: { "/work/a": "Duo" } });
		expect(readPreferences({ crews: broken }).crews.list).toHaveLength(1);
		expect(salvageCrewSettings("nothing")).toEqual(noCrews());
	});
});

describe("an agent renamed in Settings, Agents", () => {
	test("its roles follow, two agents swapping names too", () => {
		const swapped = renameRoleAgents(DUO, new Map([["Claude Code", "Codex"], ["Codex", "Claude Code"]]));
		expect(swapped.list[0]).toEqual({ name: "Duo", orchestrator: { agent: "Codex", model: "opus", effort: "high" }, implementer: { agent: "Claude Code" } });
	});

	test("a role on a removed agent keeps its name, unless another agent takes it in the same save", () => {
		expect(renameRoleAgents(DUO, new Map()).list[0]!.implementer).toEqual({ agent: "Codex" });
		expect(renameRoleAgents(DUO, new Map([["Claude Code", "Codex"]])).list[0]!.implementer).toBeUndefined();
	});

	test("the Agents section saves the crews only when a rename changes them", () => {
		const fromSaved = AGENTS.map((agent, index) => ({ key: `${index}`, name: agent.name })) as unknown as Parameters<typeof renamedAgents>[0];
		const renamed = AGENTS.map(agent => agent.name === "Codex" ? { ...agent, name: "GPT" } : agent);
		expect(crewsAfterRenames(DUO, renamedAgents(fromSaved, fromSaved, renamed)).crews?.list[0]!.implementer).toEqual({ agent: "GPT" });
		expect(crewsAfterRenames(DUO, renamedAgents(fromSaved, fromSaved, AGENTS))).toEqual({});
	});
});

describe("Settings, Crews", () => {
	test("an untouched draft saves what is saved", () => {
		const model = crewsModel(crewsDraftOf(DUO), sources());
		expect(model.valid).toBe(true);
		expect(sameCrewSettings(model.settings, DUO)).toBe(true);
		expect(toolsOf(model)).toContain("claude");
	});

	test("a crew is added, named, given roles, renamed, and deleted, and what points at it follows", () => {
		let draft = addCrew(crewsDraftOf(DUO));
		const { key } = draft.crews[2]!;
		expect(crewsModel(draft, sources()).valid).toBe(false);
		draft = editRole(renameCrew(draft, key, "Trio"), key, "implementer", { agent: "Claude Code" });
		draft = editRole(draft, key, "implementer", { model: "sonnet", effort: "low" });
		draft = pickCrew({ ...draft, default: key }, "/work/a", key);
		const saved = crewsModel(draft, sources());
		expect(saved.settings.list[2]).toEqual({ name: "Trio", implementer: { agent: "Claude Code", model: "sonnet", effort: "low" } });
		expect(saved.settings.default).toBe("Trio");
		expect(saved.settings.repositories).toEqual({ "/work/b": "Solo", "/work/a": "Trio" });
		expect(crewsModel(renameCrew(draft, key, "Three"), sources()).settings.default).toBe("Three");
		const without = crewsModel(removeCrew(draft, key), sources()).settings;
		expect(without).toEqual({ ...DUO, default: "" });
		expect(pickCrew(draft, "/work/a", "").repositories["/work/a"]).toBeUndefined();
	});

	test("another agent starts with its own model, and a name that cannot be a model keeps Save off", () => {
		const draft = crewsDraftOf(DUO);
		const { key } = draft.crews[0]!;
		expect(editRole(draft, key, "orchestrator", { agent: "Codex" }).crews[0]!.roles.orchestrator).toEqual({ agent: "Codex", model: "", effort: "" });
		const bad = crewsModel(editRole(draft, key, "orchestrator", { model: "-rm" }), sources());
		expect(bad.valid).toBe(false);
		expect(bad.rows[0]!.roles.orchestrator.problem).toContain("A model name");
	});

	test("a level that is part of the model's name is not said to be left out", () => {
		const antigravity = [{ name: "Antigravity", command: "agy" }];
		const saved: CrewSettings = { list: [{ name: "Duo", implementer: { agent: "Antigravity", model: "helium", effort: "high" } }], default: "Duo", repositories: {} };
		const lists = { antigravity: { state: "listed", models: [{ value: "helium-high", label: "Helium (High)", efforts: ["high"] }], warning: null } } as CrewSources["lists"];
		const model = crewsModel(crewsDraftOf({ ...saved, list: [{ name: "Duo" }] }), sources({ saved: noCrews(), agents: antigravity, locations: null, lists }));
		const { key } = model.rows[0]!;
		const draft = editRole(editRole(crewsDraftOf({ ...saved, list: [{ name: "Duo" }] }), key, "implementer", { agent: "Antigravity" }), key, "implementer", { model: "helium", effort: "high" });
		const built = crewsModel(draft, sources({ saved: noCrews(), agents: antigravity, locations: null, lists }));
		expect(built.settings.list[0]!.implementer).toEqual({ agent: "Antigravity", model: "helium-high" });
		expect(built.rows[0]!.roles.implementer.note).toBeNull();
	});

	test("over the limit of crews cannot be saved, and at it none is added", () => {
		let draft = crewsDraftOf(noCrews());
		for (let index = 0; index < CREW_LIMIT; index++) draft = renameCrew(addCrew(draft), `new ${index + 1}`, `Crew ${index}`);
		expect(crewsModel(draft, sources()).valid).toBe(true);
		const markup = renderToStaticMarkup(<CrewsGroup draft={draft} model={crewsModel(draft, sources())} agents={AGENTS} locations={LOCATIONS} signIns={null} barred={[]} repositories={[]} onChange={() => {}} />);
		expect(markup).toMatch(/disabled=""[^>]*>Add crew</);
		expect(markup).toContain(`There can be ${CREW_LIMIT} crews.`);
		expect(crewsModel(renameCrew(addCrew(draft), `new ${CREW_LIMIT + 1}`, "One more"), sources()).valid).toBe(false);
	});

	test("a role says when its agent was deleted, is barred, is not found, or cannot take the choice", () => {
		const row = (change: Partial<CrewSources>, role: "orchestrator" | "implementer" = "implementer", saved = DUO) => crewsModel(crewsDraftOf(saved), sources({ saved, ...change })).rows[0]!.roles[role];
		expect(row({ agents: AGENTS.filter(agent => agent.name !== "Codex") }).note).toBe("The crew's implementer, Codex, is not saved in Settings, Agents, so the default agent is used.");
		const cursor: CrewSettings = { list: [{ name: "Duo", implementer: { agent: "Cursor" } }], default: "Duo", repositories: {} };
		expect(row({}, "implementer", cursor).note).toStartWith("Cursor cannot be the implementer.");
		expect(barredFromRoles(AGENTS, {}).map(agent => agent.name)).toEqual(["Cursor"]);
		const gone = LOCATIONS.map(location => location.name === "Codex" ? { ...location, lookup: { state: "not-found" as const } } : location);
		expect(row({ locations: gone }).note).toBe("Codex, the crew's implementer, was not found.");
		const fixed = AGENTS.map(agent => agent.name === "Claude Code" ? { ...agent, command: "claude --model haiku" } : agent);
		expect(row({ agents: fixed, locations: null }, "orchestrator").note).toContain("already sets the model haiku");
		expect(row({}).note).toBeNull();
	});
});

describe("the Crews group", () => {
	const draw = (saved: CrewSettings, change: Partial<CrewSources> = {}) => {
		const from = sources({ saved, ...change });
		const draft = crewsDraftOf(saved);
		return renderToStaticMarkup(<CrewsGroup draft={draft} model={crewsModel(draft, from)} agents={from.agents} locations={from.locations} signIns={null}
			barred={barredFromRoles(from.agents, {})} repositories={[{ path: "/work/a", name: "timber" }, { path: "/work/b", name: "api" }]} onChange={() => {}} />);
	};

	test("with no crew has Add crew alone, and says who can hold no role", () => {
		const markup = draw(noCrews());
		expect(markup).toContain(">Add crew</button>");
		expect(markup).not.toContain("Default crew");
		expect(markup).toContain("Cursor can hold no role.");
		expect(markup).not.toContain("<select");
	});

	test("shows each crew's roles, the default, and each repository's crew", () => {
		const markup = draw(DUO);
		expect(markup).toContain('aria-label="Orchestrator agent of Duo"');
		expect(markup).toContain('aria-label="Model for orchestrator of Duo"');
		expect(markup).toContain('aria-label="Effort for orchestrator of Duo"');
		expect(markup).toContain('<option value="Cursor" disabled="">Cursor (not allowed)</option>');
		expect(markup).toContain("Default crew");
		expect(markup).toContain("Use the default (Duo)");
		expect(markup).toContain("Reviews the pull request of each task of an approved plan.");
		expect(markup).toContain('aria-label="Delete Solo"');
	});

	test("keeps a deleted agent chosen, and says so", () => {
		const markup = draw(DUO, { agents: AGENTS.filter(agent => agent.name !== "Codex") });
		expect(markup).toContain("Codex (not saved)");
		expect(markup).toContain("so the default agent is used.");
	});
});

describe("Settings, Crews, who takes over at a limit (issue 1247)", () => {
	const implementer = (model: ReturnType<typeof crewsModel>) => model.rows[0]!.roles.implementer.fallback!;

	test("a role that names an agent gets a fallback, which is saved with it and kept through an untouched save", () => {
		const draft = crewsDraftOf(DUO);
		const key = draft.crews[0]!.key;
		const saved = crewsModel(editFallback(draft, key, "implementer", { agent: "Claude Code" }), sources());
		expect(saved.valid).toBe(true);
		expect(saved.settings.list[0]!.implementer).toEqual({ agent: "Codex", fallback: { agent: "Claude Code" } });
		const again = crewsModel(crewsDraftOf(saved.settings), sources({ saved: saved.settings }));
		expect(sameCrewSettings(again.settings, saved.settings)).toBe(true);
		const cleared = crewsModel(editFallback(crewsDraftOf(saved.settings), key, "implementer", { agent: "" }), sources({ saved: saved.settings }));
		expect(cleared.settings.list[0]!.implementer).toEqual({ agent: "Codex" });
	});

	test("the role's own provider cannot be picked, a saved one that is says so, and the default agent has no fallback", () => {
		const draft = crewsDraftOf(DUO);
		const key = draft.crews[0]!.key;
		expect(implementer(crewsModel(draft, sources())).barred).toContain("Codex");
		expect(implementer(crewsModel(draft, sources())).barred).not.toContain("Claude Code");
		expect(implementer(crewsModel(editFallback(draft, key, "implementer", { agent: "Codex" }), sources())).note).toContain("same provider");
		expect(crewsModel(draft, sources()).rows[0]!.roles.reviewer.fallback).toBeNull();
	});
});
