import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CrewsGroup } from "../src/mainview/components/settings/CrewsGroup";
import { type CrewSources, addCrew, addRule, barredFromRoles, crewsDraftOf, crewsModel, editRule, moveRule, removeRule, toolsOf } from "../src/mainview/crews-format";
import { type DispatchSources, type RowChoice, dispatchCommands, dispatchRows, dispatchedIssues, plannedStart, withChoice } from "../src/mainview/dispatch-format";
import { type PhoneDispatchReads, phoneDispatchRows, phoneDispatchSources } from "../src/phone/dispatch-plan";
import { IssueChoice, agentChips } from "../src/phone/screens/DispatchScreen";
import type { AgentLocation } from "../src/shared/agent-lookup";
import { type CrewSettings, RULE_LIMIT, readCrewSettings, renameRoleAgents, ruleFor, salvageCrewSettings, sameCrewSettings, writeCrewSettings } from "../src/shared/crews";
import type { DispatchAgent, DispatchState, ImplementerRule } from "../src/shared/dispatch";
import type { SuggestedIssue } from "../src/shared/issue-search";
import { defaultPreferences, readPreferences, writePreferences } from "../src/shared/preferences";
import type { Workflow } from "../src/shared/workflows";

/** Label rules (issue 1240): what a crew keeps of them, what Settings saves, and which agent Dispatch starts for an issue's labels. */

const PHONE = { label: "area: phone", agent: "Claude Code", model: "opus", effort: "high" };
const DOCS = { label: "docs", agent: "Codex" };
const DUO: CrewSettings = { list: [{ name: "Duo", implementer: { agent: "Codex", model: "gpt-5" }, rules: [PHONE, DOCS] }], default: "Duo", repositories: {} };
const AGENTS = [{ name: "Claude Code", command: "claude" }, { name: "Codex", command: "codex" }, { name: "Cursor", command: "cursor-agent" }];
const LOCATIONS: AgentLocation[] = AGENTS.map(({ name, command }) => ({ name, command, lookup: { state: "found", path: `/bin/${command}` } }));
const rules = (saved: CrewSettings) => saved.list[0]!.rules;

describe("what a crew keeps of its rules", () => {
	test("they are written and read back in their order, with the preferences", () => {
		expect(readCrewSettings(writeCrewSettings(DUO))).toEqual(DUO);
		expect(readPreferences(writePreferences({ ...defaultPreferences(), crews: DUO })).crews).toEqual(DUO);
		expect(sameCrewSettings(DUO, writeCrewSettings(DUO))).toBe(true);
		for (const changed of [[DOCS, PHONE], [PHONE], [PHONE, { ...DOCS, model: "gpt-5" }], [PHONE, { ...DOCS, label: "Docs" }]]) {
			expect(sameCrewSettings(DUO, { ...DUO, list: [{ ...DUO.list[0]!, rules: changed }] })).toBe(false);
		}
	});

	test("one that cannot be read, or one over the limit, refuses the change, and a saved value keeps the rest", () => {
		const bad = { ...DUO, list: [{ name: "Duo", rules: [{ agent: "Codex" }, { label: " docs ", agent: "Codex" }, DOCS] }] };
		expect(readCrewSettings(bad)).toBeUndefined();
		expect(rules(salvageCrewSettings(bad))).toEqual([DOCS]);
		const many = { ...DUO, list: [{ name: "Duo", rules: Array.from({ length: RULE_LIMIT + 1 }, (_, index) => ({ label: `l${index}`, agent: "Codex" })) }] };
		expect(readCrewSettings(many)).toBeUndefined();
		expect(rules(salvageCrewSettings(many))).toHaveLength(RULE_LIMIT);
		expect(readCrewSettings({ ...DUO, list: [{ name: "Duo", rules: "docs" }] })).toBeUndefined();
	});

	test("a renamed agent is renamed in them, and a name taken over drops the removed one's rule", () => {
		expect(rules(renameRoleAgents(DUO, new Map([["Codex", "GPT"]])))).toEqual([PHONE, { label: "docs", agent: "GPT" }]);
		expect(rules(renameRoleAgents(DUO, new Map([["Claude Code", "Codex"]])))).toEqual([{ ...PHONE, agent: "Codex" }]);
	});

	test("the first whose label the issue has wins, case ignored, and unread labels match none", () => {
		expect(ruleFor([PHONE, DOCS], ["Docs", "Area: Phone"])).toBe(PHONE);
		expect(ruleFor([DOCS, PHONE], ["Docs", "Area: Phone"])).toBe(DOCS);
		expect(ruleFor([PHONE], ["area: phones"])).toBeNull();
		expect(ruleFor([PHONE], null)).toBeNull();
	});
});

const sources = (change: Partial<CrewSources> = {}): CrewSources => ({ saved: DUO, agents: AGENTS, locations: LOCATIONS, signInKinds: {}, lists: {}, ...change });

describe("Settings, rules by label", () => {
	const draft = crewsDraftOf(DUO);
	const { key } = draft.crews[0]!;
	const [first, second] = draft.crews[0]!.rules.map(rule => rule.key) as [string, string];
	const built = (next = draft, from = sources()) => crewsModel(next, from);

	test("an untouched draft saves what is saved, and reads the lists of the rules' tools", () => {
		expect(sameCrewSettings(built().settings, DUO)).toBe(true);
		expect(built().valid).toBe(true);
		const only = { ...DUO, list: [{ name: "Duo", rules: [PHONE] }] };
		expect(toolsOf(crewsModel(crewsDraftOf(only), sources({ saved: only })))).toBe("claude");
	});

	test("a rule is moved, removed, and added, and each keeps what it had", () => {
		expect(rules(built(moveRule(draft, key, second, -1)).settings)).toEqual([DOCS, PHONE]);
		expect(rules(built(moveRule(draft, key, first, 1)).settings)).toEqual([DOCS, PHONE]);
		expect(rules(built(moveRule(draft, key, first, -1)).settings)).toEqual([PHONE, DOCS]);
		expect(rules(built(removeRule(draft, key, first)).settings)).toEqual([DOCS]);
		let added = addRule(draft, key);
		const rule = added.crews[0]!.rules[2]!.key;
		expect(built(added).valid).toBe(false);
		added = editRule(added, key, rule, { agent: "Codex" });
		expect(built(added).rows[0]!.rules[2]!.missing).toBe("Give the rule a label.");
		added = editRule(added, key, rule, { label: " bug " });
		expect(built(added).valid).toBe(true);
		expect(rules(built(added).settings)).toEqual([PHONE, DOCS, { label: "bug", agent: "Codex" }]);
		expect(built(editRule(added, key, rule, { agent: "" })).rows[0]!.rules[2]!.missing).toBe("Pick an agent for the rule.");
		// Another agent starts with its own model.
		expect(editRule(draft, key, first, { agent: "Codex" }).crews[0]!.rules[0]).toMatchObject({ agent: "Codex", model: "", effort: "", label: "area: phone" });
		expect(addCrew(draft).crews[1]!.rules).toEqual([]);
	});

	test("a saved rule's new label is saved, though its agent is untouched", () => {
		const settings = built(editRule(draft, key, first, { label: "bug" })).settings;
		expect(rules(settings)).toEqual([{ ...PHONE, label: "bug" }, DOCS]);
		expect(sameCrewSettings(settings, DUO)).toBe(false);
	});

	test("a later rule with an earlier one's label, a deleted agent, and a barred one are said", () => {
		const note = (next: CrewSettings, from: Partial<CrewSources> = {}, at = 0) => crewsModel(crewsDraftOf(next), sources({ saved: next, ...from })).rows[0]!.rules[at]!.note;
		expect(note({ ...DUO, list: [{ name: "Duo", rules: [DOCS, { label: "DOCS", agent: "Claude Code" }] }] }, {}, 1)).toBe("An earlier rule has this label, so this one is never used.");
		expect(note(DUO, { agents: [AGENTS[1]!] })).toBe('Claude Code, the agent for the label "area: phone", is not saved in Settings, Agents, so the implementer is used.');
		expect(note({ ...DUO, list: [{ name: "Duo", rules: [{ label: "docs", agent: "Cursor" }] }] })).toStartWith("Cursor cannot be the implementer.");
		const gone = LOCATIONS.map(location => ({ ...location, lookup: { state: "not-found" as const } }));
		expect(note(DUO, { locations: gone })).toBe('Claude Code, the agent for the label "area: phone", was not found.');
	});

	test("the card draws each rule's fields, and the first cannot move up nor the last down", () => {
		const markup = renderToStaticMarkup(<CrewsGroup draft={draft} model={built()} agents={AGENTS} locations={LOCATIONS} signIns={null} barred={barredFromRoles(AGENTS, {})} repositories={[]} onChange={() => {}} />);
		expect(markup).toContain('aria-label="Label for rule 1 of Duo"');
		expect(markup).toContain('aria-label="Agent for rule 2 of Duo"');
		expect(markup).toContain('aria-label="Model for rule 1 of Duo"');
		expect(markup).toContain('aria-label="Add rule to Duo"');
		expect(markup).toMatch(/aria-label="Move up, rule 1 of Duo" disabled=""/);
		expect(markup).toMatch(/aria-label="Move down, rule 2 of Duo" disabled=""/);
		expect(markup).not.toMatch(/aria-label="Move down, rule 1 of Duo" disabled=""/);
	});
});

const HERE = "example/timber";
const issue = (labels: string[] | null, key = "51"): SuggestedIssue => ({
	tracker: "github", key, url: `https://github.com/${HERE}/issues/${key}`, title: `Issue ${key}`, status: { name: "Open", category: "open" }, assignee: null,
	worktree: null, pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels, projectStatus: null, milestone: "none", generatedBranch: null,
});
const workflows: Workflow[] = [{ name: "implement", description: null, agent: { kind: "command", command: "claude", args: ["/implement"] } }] as Workflow[];
const implementer = { agent: "Codex", model: "gpt-5" };
const dispatch = (change: Partial<DispatchSources> = {}): DispatchSources => ({
	githubRepository: HERE, worktrees: [], starting: [], queue: [], free: 3, agents: AGENTS.slice(0, 2), locations: LOCATIONS.slice(0, 2), repositoryAgent: "Codex", notOffered: [],
	workflows: { ok: true, workflows }, implementer, labelRules: [PHONE], ...change,
});
const rowOf = (from: DispatchSources, labels: string[] | null = ["area: phone"], choice: Partial<RowChoice> = {}) => dispatchRows([issue(labels)], withChoice({}, "github:51", { ticked: true, ...choice }), from)[0]!;
const sent = (row: ReturnType<typeof rowOf>) => dispatchedIssues([row])[0]!;

describe("Dispatch", () => {
	test("starts a labelled issue with the rule's agent, model and effort, and says which label chose it", () => {
		for (const workflow of [null, "implement"]) {
			const row = rowOf(dispatch(), ["bug", "Area: Phone"], { workflow });
			expect(sent(row)).toEqual({ tracker: "github", key: "51", workflow, agent: "Claude Code", model: "opus", effort: "high" });
			expect(row.crewNote).toBe('Label "area: phone" chose Claude Code.');
			expect(row.problem).toBeNull();
		}
		expect(rowOf(dispatch()).command).toContain("opus");
		expect(dispatchCommands("/work/timber", [sent(rowOf(dispatch()))])).toHaveLength(1);
	});

	test("with no match uses the implementer, and says nothing of labels", () => {
		const row = rowOf(dispatch(), ["bug"]);
		expect(sent(row)).toMatchObject(implementer);
		expect(row.crewNote).toBeNull();
		expect(row.ruleAgent).toBeNull();
	});

	test("a quick fix has no labels, so it starts on the implementer and says nothing of them", () => {
		const start = plannedStart({ workflow: null, agent: undefined }, true, dispatch());
		expect(start.plan).toMatchObject({ source: "pick", agent: { name: "Codex" } });
		expect(start.choice).toEqual({ model: "gpt-5" });
		expect(start.crewNote).toBeNull();
	});

	test("an agent picked for one issue wins and leaves the rule alone", () => {
		const rows = dispatchRows([issue(["area: phone"]), issue(["area: phone"], "52")], withChoice(withChoice({}, "github:51", { ticked: true, agent: "Codex" }), "github:52", { ticked: true }), dispatch());
		expect(dispatchedIssues(rows).map(one => one.agent)).toEqual(["Codex", "Claude Code"]);
		expect(rows[0]!.crewNote).toBeNull();
		expect(rows[0]!.ruleAgent).toBe("Claude Code");
		expect(sent(rowOf(dispatch(), ["area: phone"], { workflow: "implement", agent: null })).agent).toBeNull();
		// Picked by name it still starts at the rule's model, over the implementer's for the same agent.
		const same = dispatch({ labelRules: [{ label: "area: phone", agent: "Codex", model: "o4" }] });
		expect(sent(rowOf(same, ["area: phone"], { agent: "Codex" })).model).toBe("o4");
		expect(sent(rowOf(same, ["bug"], { agent: "Codex" })).model).toBe("gpt-5");
	});

	test("the rule still speaks once the workflow's own agent was asked for and the workflow then sets none", () => {
		expect(rowOf(dispatch(), ["area: phone"], { agent: null }).crewNote).toBe('Label "area: phone" chose Claude Code.');
		expect(rowOf(dispatch({ labelRules: [{ ...PHONE, why: "No." }] }), ["area: phone"], { agent: null }).crewNote).toBe('Label "area: phone" asks for Claude Code. No. The crew\'s implementer is used.');
		expect(rowOf(dispatch(), ["area: phone"], { workflow: "implement", agent: null }).crewNote).toBeNull();
	});

	test("a rule whose agent cannot be used says so and falls back to the implementer, never to a later rule", () => {
		const cases: [Partial<ImplementerRule>, Partial<DispatchSources>, string][] = [
			[{ why: "Claude Code cannot be the implementer. No." }, {}, "Claude Code cannot be the implementer. No."],
			[{ agent: "Helium", deleted: true }, {}, "Helium is not saved in Settings, Agents."],
			[{ agent: "Helium" }, {}, "Helium is not an agent the desktop can start."],
			[{}, { locations: [{ ...LOCATIONS[0]!, lookup: { state: "not-found" } }, LOCATIONS[1]!] }, "Claude Code was not found."],
		];
		for (const [rule, change, why] of cases) {
			const bad = { ...PHONE, ...rule };
			const row = rowOf(dispatch({ labelRules: [bad, { label: "area: phone", agent: "Codex" }], ...change }));
			expect(sent(row)).toEqual({ tracker: "github", key: "51", workflow: null, agent: "Codex", model: "gpt-5" });
			expect(row.crewNote).toBe(`Label "area: phone" asks for ${bad.agent}. ${why} The crew's implementer is used.`);
			expect(row.problem).toBeNull();
		}
	});

	test("with no implementer the fallback is what starts without a rule, and a deleted one is said too", () => {
		const labelRules = [{ ...PHONE, why: "No." }];
		const none = dispatch({ labelRules, implementer: undefined });
		expect(rowOf(none).crewNote).toBe('Label "area: phone" asks for Claude Code. No. The default agent is used.');
		expect(rowOf(none, ["area: phone"], { workflow: "implement" }).crewNote).toEndWith("The workflow's choice stands.");
		const deleted = rowOf(dispatch({ labelRules, implementer: { agent: "Helium", deleted: true } }));
		expect(deleted.crewNote).toContain("The default agent is used. The crew's implementer, Helium, is not saved");
	});

	test("an implementer that cannot start either blocks the row with its own reason", () => {
		const row = rowOf(dispatch({ labelRules: [{ ...PHONE, why: "No." }], implementer: { ...implementer, why: "Codex is barred." } }));
		expect(row.problem).toBe("Codex is barred. Pick another agent.");
	});

	test("a rule waits while the agents are not looked for", () => {
		expect(rowOf(dispatch({ locations: null })).problem).toBe('The app has not found out yet whether Claude Code, the agent for the label "area: phone", is installed. Pick another agent.');
	});

	test("labels that could not be read are said, and a model the command fixes is left out", () => {
		expect(rowOf(dispatch(), null).crewNote).toBe("The issue's labels could not be read, so no label rule applies.");
		expect(rowOf(dispatch({ labelRules: [] }), null).crewNote).toBeNull();
		const fixed = [{ name: "Claude Code", command: "claude --model haiku" }, AGENTS[1]!];
		const locations = fixed.map(({ name, command }) => ({ name, command, lookup: { state: "found" as const, path: "/bin/x" } }));
		const row = rowOf(dispatch({ agents: fixed, locations }));
		expect(row.crewNote).toStartWith('Label "area: phone" chose Claude Code. The label rule\'s model or effort is left out for Claude Code:');
	});
});

const saved = (...names: string[]): DispatchAgent[] => AGENTS.filter(({ name }) => names.includes(name)).map(agent => ({ ...agent, lookup: { state: "found", path: "" } }));
const state: DispatchState = { repository: "/work/timber", starting: [], failures: [], workers: [], queue: [], limit: 3, taken: 0, notOffered: [], crews: [{ name: "Duo", implementer, labelRules: [PHONE] }], crew: "Duo" };
const reads = (change: Partial<PhoneDispatchReads> = {}): PhoneDispatchReads => ({
	repository: { path: "/work/timber", worktrees: [] },
	trackers: { ok: true, defaultTracker: "github", available: ["github"], githubRepository: HERE, githubProject: null },
	dispatches: state,
	agents: { saved: saved("Claude Code", "Codex"), read: true },
	workflows: { result: { list: { ok: true, workflows }, fallback: { name: "Codex" } }, problem: null },
	...change,
});
const phoneRow = (from = reads(), choice: Partial<RowChoice> = {}) => phoneDispatchRows([issue(["area: phone"])], withChoice({}, "github:51", { ticked: true, ...choice }), from, phoneDispatchSources(from, 3))[0]!;

describe("the phone", () => {
	const chips = (choice: Partial<RowChoice> = {}) => {
		const from = reads();
		const { agents, locations } = phoneDispatchSources(from, 3);
		const markup = renderToStaticMarkup(<IssueChoice row={phoneRow(from, { workflow: "implement", ...choice })} workflows={workflows} agents={agentChips(agents, locations)} disabled={false} onChange={() => undefined} onWorkflow={() => undefined} />);
		return [...markup.matchAll(/data-agent="([^"]*)" aria-pressed="(true|false)"/g)].map(([, name, pressed]) => `${name}${pressed === "true" ? "*" : ""}`);
	};

	test("starts the rule's agent, over a workflow's own too, with every agent and the workflow's own to pick", () => {
		expect(dispatchedIssues([phoneRow()])).toEqual([{ tracker: "github", key: "51", workflow: null, agent: "Claude Code", model: "opus", effort: "high" }]);
		expect(chips()).toEqual(["", "Claude Code*", "Codex"]);
		expect(chips({ agent: "Codex" })).toEqual(["", "Claude Code", "Codex*"]);
	});

	test("the rules are those of the crew picked for this Dispatch (issue 1237)", () => {
		const from = reads({ dispatches: { ...state, crews: [...state.crews!, { name: "Plain" }] } });
		const agentOf = (crew: string | undefined) => phoneDispatchRows([issue(["area: phone"])], withChoice({}, "github:51", { ticked: true }), from, phoneDispatchSources(from, 3, crew))[0]!.ruleAgent;
		expect([agentOf(undefined), agentOf("Plain"), agentOf("")]).toEqual(["Claude Code", null, null]);
	});

	test("waits for the agents to be read, over a workflow's own agent too, and never sends it without the rule", () => {
		const unread = reads({ agents: { saved: [], read: false }, dispatches: { ...state, crews: [{ name: "Duo", labelRules: [PHONE] }] } });
		expect(phoneRow(unread, { workflow: "implement" }).problem).toBe("The desktop's agents are not read yet.");
		expect(phoneRow(unread).problem).toBe("The desktop's agents are not read yet.");
	});
});
