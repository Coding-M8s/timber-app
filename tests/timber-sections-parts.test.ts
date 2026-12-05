import { describe, expect, test } from "bun:test";
import {
	groupBlocked, groupRest, loginsToSave, scopeWorkflows, textFieldLook, workflowsBlocked,
} from "../src/mainview/components/settings/timber-sections-parts";
import { type GroupOutcome, draftsOf } from "../src/mainview/timber-settings-format";
import type { TimberFailure } from "../src/shared/model";
import type { TimberSettingsSnapshot } from "../src/shared/timber-config";

const failure: TimberFailure = { command: "timber __app-config apply", diagnostic: "Refused.", output: null };
const invalid = (fields: string[]): GroupOutcome => ({ state: "invalid", fields, failure });
const idle = { needsTracked: false, anySaving: false, saving: false };

const snapshot = (values: TimberSettingsSnapshot["values"], effective: TimberSettingsSnapshot["values"] = values): TimberSettingsSnapshot => ({
	scope: "repository",
	path: "/work/timber/.timber.toml",
	exists: true,
	tracked: false,
	revision: "r1",
	values,
	effective,
	credentials: { jira: { configured: false, state: "none", environmentOverride: false }, linear: { state: "none", environmentOverride: false }, bitbucket: null },
});

describe("textFieldLook", () => {
	test("a plain field with no hint or messages is described by nothing", () => {
		expect(textFieldLook({ hint: undefined, problem: null, messages: [], mono: true, kind: "text" }, "h", "e")).toEqual({
			invalid: false, described: undefined, className: "field-input mono", type: "text", autoComplete: "off",
		});
	});

	test("a hint and Timber's messages describe it, and it is marked invalid", () => {
		const look = textFieldLook({ hint: "Why", problem: null, messages: ["remote is invalid"], mono: false, kind: "email" }, "h", "e");
		expect(look).toEqual({ invalid: true, described: "h e", className: "field-input", type: "email", autoComplete: "off" });
	});

	test("a secret hides what is typed and is never filled in, and the app's own problem marks it", () => {
		const look = textFieldLook({ hint: undefined, problem: "Not a token.", messages: [], mono: true, kind: "secret" }, "h", "e");
		expect(look).toEqual({ invalid: true, described: "e", className: "field-input mono", type: "password", autoComplete: "new-password" });
	});
});

describe("groupRest", () => {
	test("only a refused save leaves messages", () => {
		expect(groupRest("git", { state: "saved" }, ["anything"])).toEqual([]);
	});

	test("messages the group works out itself are taken as given", () => {
		expect(groupRest("workflows", invalid(["workflows.x is invalid"]), ["given"])).toEqual(["given"]);
	});

	test("the Workflows group keeps every message, another group those about paths it does not draw", () => {
		expect(groupRest("workflows", invalid(["workflows.x is invalid"]), undefined)).toEqual(["workflows.x is invalid"]);
		expect(groupRest("git", invalid(["remote is invalid", "editor.command is invalid"]), undefined)).toEqual(["editor.command is invalid"]);
	});
});

describe("workflowsBlocked", () => {
	test("an open workflow form holds Save back first", () => {
		expect(workflowsBlocked(true, false, idle)).toBe("Add or cancel the workflow above to save.");
	});

	test("no changes hold nothing back", () => {
		expect(workflowsBlocked(false, false, { ...idle, needsTracked: true })).toBeNull();
	});

	test("a change waits for the tracked file's say-so, then for another group's save", () => {
		expect(workflowsBlocked(false, true, { ...idle, needsTracked: true, anySaving: true })).toBe("Tick \"Change the tracked file\" above to save.");
		expect(workflowsBlocked(false, true, { ...idle, anySaving: true })).toBe("Another group is saving.");
		expect(workflowsBlocked(false, true, { ...idle, anySaving: true, saving: true })).toBeNull();
		expect(workflowsBlocked(false, true, idle)).toBeNull();
	});
});

describe("groupBlocked", () => {
	test("no changes hold nothing back, whatever else is true", () => {
		expect(groupBlocked(false, true, { needsTracked: true, anySaving: true, saving: false })).toBeNull();
	});

	test("a wrong Jira token comes first, then the tracked file, then another group's save", () => {
		expect(groupBlocked(true, true, { ...idle, needsTracked: true })).toBe("Correct the Jira API token above to save.");
		expect(groupBlocked(true, false, { ...idle, needsTracked: true })).toBe("Tick \"Change the tracked file\" above to save.");
		expect(groupBlocked(true, false, { ...idle, anySaving: true })).toBe("Another group is saving.");
		expect(groupBlocked(true, false, idle)).toBeNull();
	});
});

describe("loginsToSave", () => {
	const tracking = draftsOf({}).tracking;

	test("only the tracking group sends logins", () => {
		expect(loginsToSave("git", draftsOf({}).git, null)).toEqual({});
		expect(loginsToSave("tracking", tracking, null)).toEqual({});
	});

	test("a Jira token that is a web address is refused before anything is sent", () => {
		expect("refused" in loginsToSave("tracking", { ...tracking, jiraToken: "https://example.atlassian.net" }, null)).toBe(true);
	});
});

describe("scopeWorkflows", () => {
	const own = { review: { description: "Review" } };

	test("the machine has no machine defaults and inherits nothing", () => {
		const machineRead = { outcome: "read" as const, command: "timber", settings: snapshot({ workflows: { other: {} } }) };
		expect(scopeWorkflows("machine", snapshot({ workflows: own }), machineRead, null)).toEqual({ machine: null, readWorkflows: own, workflowsDraft: own, inheritedWorkflows: {} });
	});

	test("a repository takes the machine's values, and inherits its workflows", () => {
		const machine = { workflows: { other: { description: "Other" }, gone: false } };
		const machineRead = { outcome: "read" as const, command: "timber", settings: snapshot(machine) };
		const workflows = scopeWorkflows("repository", snapshot({ workflows: own }), machineRead, null);
		expect(workflows.machine).toBe(machine);
		expect(workflows.inheritedWorkflows).toEqual({ other: { description: "Other" } });
	});

	test("a machine read that failed gives no machine values", () => {
		expect(scopeWorkflows("repository", snapshot({}), { outcome: "failed", failure }, null).machine).toBeNull();
		expect(scopeWorkflows("repository", snapshot({}), null, null).machine).toBeNull();
	});

	test("edits are put onto the read they started from", () => {
		const edited = { value: { ...own, added: { description: "New" } }, base: own };
		expect(scopeWorkflows("machine", snapshot({ workflows: own }), null, edited).workflowsDraft).toEqual(edited.value);
	});
});
