import { describe, expect, test } from "bun:test";
import {
	connectionCheck, connectionSource, credentialAfter, credentialChange, credentialProblems, draftProblems, hookFields, invalidFields, jiraSiteFields, jiraSprintFields,
	launcherFields, normalizedValues, oneWorkflowFields, pathFields, preservedFields, saveRefusal, trackerFields, workflowFields,
} from "../src/mainview/engine/mock-timber-config";

const SITE = "https://example.atlassian.net";

describe("the mock Timber settings' checks", () => {
	test("plain settings must not be blank, and the default tracker must be known", () => {
		expect(pathFields({ base_branch: " ", remote: "origin", worktree_dir: 3, default_tracker: "trello" })).toEqual(["base_branch is invalid", "worktree_dir is invalid", "default_tracker is invalid"]);
		expect(pathFields({ default_tracker: "jira" })).toEqual([]);
	});

	test("a launcher needs a command and text arguments", () => {
		expect(launcherFields({ editor: { command: "", args: ["a", 2] }, agent: false })).toEqual(["editor.command is invalid", "editor.args.1 is invalid"]);
		expect(launcherFields({ agent: { command: "claude" } })).toEqual([]);
	});

	test("no hook step is blank", () => {
		expect(hookFields({ hooks: { post_create: ["ok", " "], pre_delete: [""] } })).toEqual(["hooks.post_create.1 is invalid", "hooks.pre_delete.0 is invalid"]);
		expect(hookFields({ hooks: "no" })).toEqual([]);
	});

	test("Jira's site and cloud id", () => {
		expect(jiraSiteFields({ jira: { site_url: "http://x.com", cloud_id: "nope" } })).toEqual(["jira.site_url is invalid", "jira.cloud_id is invalid"]);
		expect(jiraSiteFields({ jira: { site_url: SITE, cloud_id: "0123456789abcdef0123456789abcdef0123" } })).toEqual([]);
		expect(jiraSiteFields({})).toEqual([]);
	});

	test("Jira's board or query, never both, and its project", () => {
		expect(jiraSprintFields({ jira: { board: 0, sprint_jql: " ", project: "1x" } })).toEqual(["jira.board is invalid", "jira.sprint_jql is invalid", "jira.sprint_jql is invalid", "jira.project is invalid"]);
		expect(jiraSprintFields({ jira: { board: 4, sprint_jql: "sprint in openSprints()" } })).toEqual(["jira.sprint_jql is invalid"]);
		expect(jiraSprintFields({ jira: { sprint_jql: "x".repeat(2001) } })).toEqual(["jira.sprint_jql is invalid"]);
		expect(jiraSprintFields({ jira: { board: 4, project: "TIM" } })).toEqual([]);
		expect(jiraSprintFields({ jira: false })).toEqual([]);
	});

	test("a workflow is a table with no blank text and strict launchers", () => {
		expect(oneWorkflowFields("w", "x")).toEqual(["workflows.w is invalid"]);
		expect(oneWorkflowFields("w", { description: "", post_create: ["a", ""], editor: { command: " " }, agent: { command: "c", enabled: true } })).toEqual([
			"workflows.w.description is invalid", "workflows.w.post_create.1 is invalid", "workflows.w.editor.command is invalid", "workflows.w.agent.enabled is invalid",
		]);
		expect(oneWorkflowFields("w", { agent: false })).toEqual([]);
	});

	test("the workflows are off, or a table of named workflows", () => {
		expect(workflowFields({ workflows: [] })).toEqual(["workflows is invalid"]);
		expect(workflowFields({ workflows: false })).toEqual([]);
		expect(workflowFields({})).toEqual([]);
		expect(workflowFields({ workflows: { "Bad Name": 1, off: false, good: 2 } })).toEqual(["workflows.<name> is invalid", "workflows.good is invalid"]);
	});

	test("GitHub's project and milestone, and Linear's team", () => {
		expect(trackerFields({ github: { project: "acme", milestone: "" }, linear: { team: "toolongteam" } })).toEqual(["github.project is invalid", "github.milestone is invalid", "linear.team is invalid"]);
		expect(trackerFields({ github: { project: "acme/3", milestone: "x".repeat(256) } })).toEqual(["github.milestone is invalid"]);
		expect(trackerFields({ github: { project: "acme/3", milestone: "v1" }, linear: { team: "API" } })).toEqual([]);
	});

	test("every section in order, each field named once", () => {
		expect(invalidFields({ github: { milestone: "" }, workflows: 1, jira: { board: 2, sprint_jql: "" }, hooks: { pre_delete: [""] }, agent: { command: "" }, remote: "" })).toEqual([
			"remote is invalid", "agent.command is invalid", "hooks.pre_delete.0 is invalid", "jira.site_url is invalid", "jira.sprint_jql is invalid", "workflows is invalid", "github.milestone is invalid",
		]);
	});
});

describe("the mock Timber settings' save", () => {
	test("a key left out may not change", () => {
		expect(preservedFields({ workflows: { a: 1 }, arena: 1 }, { workflows: { a: 2 }, arena: 1 } as never, ["workflows", "arena"])).toEqual(["workflows cannot be changed here"]);
		expect(preservedFields({ workflows: { a: 1 } }, {}, ["arena"])).toEqual([]);
	});

	test("logins need a Jira site and no blank parts", () => {
		expect(credentialProblems({ jira: { email: " ", token: "t" } }, null)).toEqual(["credentials.jira needs a configured Jira site", "credentials.jira is invalid"]);
		expect(credentialProblems({ jira: { email: "a@b", token: "" } }, SITE)).toEqual(["credentials.jira is invalid"]);
		expect(credentialProblems({ linear: { token: " " }, jira: null }, null)).toEqual(["credentials.linear is invalid"]);
		expect(credentialProblems(undefined, null)).toEqual([]);
	});

	test("a draft that cannot be read is named whole only when nothing else is", () => {
		expect(draftProblems({}, {}, [], null, null, undefined)).toEqual(["<root> is invalid"]);
		expect(draftProblems({ remote: "" }, {}, [], null, null, { linear: { token: "" } })).toEqual(["remote is invalid", "credentials.linear is invalid"]);
		expect(draftProblems({}, {}, [], {}, null, undefined)).toEqual([]);
	});

	test("a stale read is a conflict before a tracked file is refused", () => {
		expect(saveRefusal("timber", "/r/.timber.toml", true, true)).toMatchObject({ outcome: "conflict", failure: { command: "timber" } });
		expect(saveRefusal("timber", "/r/.timber.toml", false, true)).toMatchObject({ outcome: "refused" });
		expect(saveRefusal("timber", "/r/.timber.toml", false, false)).toBeNull();
	});

	test("a login left out is kept, null removes it, and one typed is saved", () => {
		expect(credentialChange(undefined)).toBe("unchanged");
		expect(credentialChange(null)).toBe("removed");
		expect(credentialChange({ token: "t" })).toBe("saved");
		expect(credentialAfter("unchanged", "saved")).toBe("saved");
		expect(credentialAfter("removed", "saved")).toBe("none");
		expect(credentialAfter("saved", "none")).toBe("saved");
	});

	test("keys are written in capitals, text trimmed, and keys left out kept as saved", () => {
		const draft = { jira: { site_url: SITE, project: "tim", sprint_jql: " q " }, github: { milestone: " v1 " }, linear: { team: "api" }, workflows: { mine: {} } };
		const saved = { workflows: { theirs: {} }, arena: undefined };
		expect(normalizedValues(draft as never, saved as never, ["workflows", "arena"])).toEqual({
			jira: { site_url: SITE, project: "TIM", sprint_jql: "q" }, github: { milestone: "v1" }, linear: { team: "API" }, workflows: { theirs: {} },
		} as never);
		expect(draft.jira.project).toBe("tim");
		expect(normalizedValues({ jira: false } as never, {}, [])).toEqual({ jira: false } as never);
	});
});

describe("the mock Timber login check", () => {
	test("the login comes from the GitHub CLI, a typed one, or the saved one", () => {
		expect(connectionSource("github", { jira: { email: "a", token: "b" } })).toBe("github-cli");
		expect(connectionSource("jira", { jira: { email: "a", token: "b" } })).toBe("draft");
		expect(connectionSource("jira", { linear: { token: "b" } })).toBe("saved");
		expect(connectionSource("linear", { linear: { token: "b" } })).toBe("draft");
		expect(connectionSource("linear", undefined)).toBe("saved");
	});

	test("a check that works names GitHub's account, and one that fails says whose login failed", () => {
		expect(connectionCheck("github", true, "github-cli")).toEqual({ integration: "github", ok: true, source: "github-cli", account: "sam", diagnostic: null });
		expect(connectionCheck("linear", true, "saved")).toEqual({ integration: "linear", ok: true, source: "saved", account: null, diagnostic: null });
		expect(connectionCheck("jira", false, "draft").diagnostic).toBe("Jira authentication failed; check the login.");
		expect(connectionCheck("linear", false, "saved").diagnostic).toBe("Linear authentication failed; check the login.");
		expect(connectionCheck("github", false, "github-cli")).toEqual({ integration: "github", ok: false, source: "github-cli", account: null, diagnostic: "GitHub authentication failed; check the login." });
	});
});
