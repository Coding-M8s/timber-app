import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createTimberSettings } from "../src/bun/timber-settings";
import {
	type TimberSettingsSaveRequest, type TimberValues, checkConnectionRequest, checkSaveRequest, invalidFieldPath, readConfigRecord, invalidFieldsAt, readConnectionCheck, readSettingsOutput,
	readTimberValues, settingsInput, shownApplyArguments, shownCheckArguments,
} from "../src/shared/timber-config";
import { describeTimberCommand, readTimberResult } from "../src/shared/timber-result";
import { draftsOf, groupChanged, valuesWith } from "../src/mainview/timber-settings-format";
import { valuesWithWorkflows, withHidden, withWorkflow, withoutWorkflow, workflowFieldsOf } from "../src/mainview/workflow-settings-format";
import { readWorkflows } from "../src/bun/workflows";
import { REAL_TIMBER_TIMEOUT_MS, canSaveWorkflows, fingerprint, git, privateFolder, readyAt, realTimber, recordedConfig, standInResultTimber, standInTimber } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

const SECRET = "lin_api_SuperSecretKey123";
const JIRA_SECRET = "atl_SuperSecretToken456";
const REVISION = "a".repeat(64);

describe("what Timber's settings commands print", () => {
	test("a read gives the scope's values, what applies after inheritance, the file, and only whether logins are saved", () => {
		const machine = readSettingsOutput(recordedConfig.reads.machine, "machine");
		expect(machine).toEqual({
			ok: true,
			value: {
				scope: "machine",
				path: "/work/xdg/timber/config.toml",
				exists: true,
				tracked: false,
				revision: "222f601cc704ea0c5d41d925ec0fc5d049ca1f1f58e2f54bbc3cbd1602573218",
				values: { agent: { command: "claude", args: [], enabled: true } },
				effective: { agent: { command: "claude", args: [], enabled: true } },
				credentials: { jira: { configured: false, state: "none", environmentOverride: false }, linear: { state: "none", environmentOverride: false }, bitbucket: null },
			},
		});
		const repository = readSettingsOutput(recordedConfig.reads.repository, "repository");
		if (!repository.ok) throw new Error(repository.message);
		// A script that spans lines is kept whole, and a named workflow is kept to send back unchanged.
		expect(repository.value.values.hooks).toEqual({ post_create: ["bun install", "echo 'one\ntwo'"] });
		expect(repository.value.values.workflows).toEqual({ review: { description: "Review a pull request", post_create: ["gh pr checkout"] } });
		expect(repository.value.effective.agent).toEqual({ command: "claude", args: [], enabled: true });
	});

	test("a read for another scope, of another version, or with a shape this app does not know is not used", () => {
		expect(readSettingsOutput(recordedConfig.reads.machine, "repository")).toMatchObject({ ok: false, message: expect.stringContaining("another scope") });
		expect(readSettingsOutput(recordedConfig.reads.machine.replace('"schemaVersion":1', '"schemaVersion":2'), "machine")).toMatchObject({ ok: false });
		expect(readSettingsOutput("not json", "machine")).toMatchObject({ ok: false });
		expect(readSettingsOutput(recordedConfig.reads.machine.replace('"args":[]', '"args":"--flag"'), "machine")).toMatchObject({ ok: false });
		// Keys the app does not edit may be anything: they go back as they came.
		expect(readTimberValues({ arena: { agents: { fast: false } }, future_key: [1, 2] })).toEqual({ arena: { agents: { fast: false } }, future_key: [1, 2] });
	});

	test("the sprint source and tracker scope are read in Timber's shapes", () => {
		const values = {
			jira: { site_url: "https://example.atlassian.net", board: 12, project: "TIM" },
			github: { project: "octo/2", milestone: "v0.3" },
			linear: { team: "ENG" },
		};
		expect(readTimberValues(values)).toEqual(values);
		expect(readTimberValues({ github: false, linear: false })).toEqual({ github: false, linear: false });
		expect(readTimberValues({ jira: { site_url: "https://example.atlassian.net", sprint_jql: "sprint in openSprints()" } })).not.toBeNull();
		expect(readTimberValues({ jira: { site_url: "https://example.atlassian.net", board: "12" } })).toBeNull();
		expect(readTimberValues({ github: { project: 2 } })).toBeNull();
		expect(readTimberValues({ linear: { team: ["ENG"] } })).toBeNull();
	});

	test("each result of a save is read from Timber's record", () => {
		const saved = readTimberResult("config", recordedConfig.results.saved, 0);
		expect(saved).toMatchObject({ outcome: "succeeded", record: { fields: { config: { result: "saved", revision: expect.stringMatching(/^[a-f0-9]{64}$/) } } } });
		const invalid = readTimberResult("config", recordedConfig.results.invalid, 1);
		expect(invalid).toMatchObject({ outcome: "failed", record: { fields: { config: { result: "invalid", invalidFields: ["base_branch is invalid", "hooks.post_create.1 is invalid", "editor.command is invalid", "jira.site_url is invalid"] } } } });
		expect(readTimberResult("config", recordedConfig.results.conflict, 1)).toMatchObject({ outcome: "failed", record: { fields: { config: { result: "conflict" } } } });
		expect(readTimberResult("config", recordedConfig.results.refused, 1)).toMatchObject({ outcome: "failed", record: { fields: { config: { result: "refused" } } } });
	});

	test("a check says whether the login was accepted, and is used only for the integration asked about", () => {
		expect(readConnectionCheck(recordedConfig.checks.github, "github")).toEqual({ ok: true, value: { integration: "github", ok: true, source: "github-cli", account: "sample-user", diagnostic: null } });
		expect(readConnectionCheck(recordedConfig.checks.linearRejected, "linear")).toMatchObject({ ok: true, value: { ok: false, source: "draft", diagnostic: expect.stringContaining("Linear authentication failed") } });
		expect(readConnectionCheck(recordedConfig.checks.jiraNoSite, "jira")).toMatchObject({ ok: true, value: { ok: false, source: null } });
		expect(readConnectionCheck(recordedConfig.checks.github, "jira")).toMatchObject({ ok: false });
	});

	test("the commands are shown exactly, with stand-ins for the private files and no login in them", () => {
		expect(describeTimberCommand(shownApplyArguments("repository", false))).toBe("timber __app-config apply --scope repository --input-file <settings draft> --result-file <temporary file>");
		expect(describeTimberCommand(shownApplyArguments("repository", true))).toBe("timber __app-config apply --scope repository --edit-tracked --input-file <settings draft> --result-file <temporary file>");
		expect(describeTimberCommand(shownApplyArguments("machine", false))).toBe("timber __app-config apply --scope global --input-file <settings draft> --result-file <temporary file>");
		expect(describeTimberCommand(shownCheckArguments("jira", "machine"))).toBe("timber __app-config check jira --scope global --input-file <settings draft>");
	});

	test("the input file holds the draft and the logins, and leaves out what is not given", () => {
		expect(JSON.parse(settingsInput(REVISION, { remote: "origin" }, undefined))).toEqual({ schemaVersion: 1, revision: REVISION, values: { remote: "origin" } });
		expect(JSON.parse(settingsInput(null, {}, { linear: null }))).toEqual({ schemaVersion: 1, revision: null, values: {}, credentials: { linear: null } });
		expect(JSON.parse(settingsInput(undefined, {}, {}))).toEqual({ schemaVersion: 1, values: {} });
		expect(JSON.parse(settingsInput(null, { remote: "origin", workflows: { review: false }, arena: false, future_key: 1 }, undefined)).values).toEqual({ remote: "origin", future_key: 1 });
	});

	test("named workflows go in the input file only with a save of the Workflows group, and arena presets never do", () => {
		const values = { remote: "origin", workflows: { review: false }, arena: false };
		expect(JSON.parse(settingsInput(null, values, undefined, false)).values).toEqual({ remote: "origin" });
		expect(JSON.parse(settingsInput(null, values, undefined, true)).values).toEqual({ remote: "origin", workflows: { review: false } });
		expect(JSON.parse(settingsInput(null, { workflows: false }, undefined, true)).values).toEqual({ workflows: false });
		// Timber keeps a copied-files table a draft leaves out, so null, which removes it, must reach it (issue 1628).
		expect(JSON.parse(settingsInput(null, { copy_ignored: null }, undefined)).values).toEqual({ copy_ignored: null });
	});

	test("a save of the named workflows must hold them, so it never quietly keeps the saved ones", () => {
		const good: TimberSettingsSaveRequest = { scope: "machine", repository: null, revision: null, values: { workflows: {} }, editTracked: false, saveWorkflows: true };
		expect(checkSaveRequest(good)).toBeNull();
		expect(checkSaveRequest({ ...good, values: { workflows: false } })).toBeNull();
		expect(checkSaveRequest({ ...good, values: {} })).toBe("It saves the named workflows but holds none.");
		expect(checkSaveRequest({ ...good, values: { workflows: ["review"] } })).toBe("It saves the named workflows but holds none.");
		expect(checkSaveRequest({ ...good, saveWorkflows: "yes" })).toBe("It does not say whether to save the named workflows.");
		expect(checkSaveRequest({ ...good, values: {}, saveWorkflows: false })).toBeNull();
	});

	test("a request from the window that does not fit is refused without quoting it", () => {
		const good: TimberSettingsSaveRequest = { scope: "repository", repository: "/work/sample", revision: REVISION, values: {}, editTracked: false };
		expect(checkSaveRequest(good)).toBeNull();
		expect(checkSaveRequest({ ...good, scope: "everything" })).not.toBeNull();
		expect(checkSaveRequest({ ...good, repository: null })).not.toBeNull();
		expect(checkSaveRequest({ ...good, scope: "machine" })).not.toBeNull();
		expect(checkSaveRequest({ ...good, revision: "../../etc/passwd" })).not.toBeNull();
		expect(checkSaveRequest({ ...good, credentials: { github: { token: SECRET } } })).not.toBeNull();
		const extra = checkSaveRequest({ ...good, credentials: { linear: { token: SECRET, extra: SECRET } } });
		expect(extra).not.toBeNull();
		expect(extra).not.toContain(SECRET);
		expect(checkConnectionRequest({ scope: "machine", repository: null, integration: "gitlab", values: {} })).not.toBeNull();
		expect(checkConnectionRequest({ scope: "machine", repository: null, integration: "linear", values: {}, credentials: { linear: { token: SECRET } } })).toBeNull();
	});

	test("a read says whether a Bitbucket login is saved and whether the environment replaces it, and a Timber without one says nothing", () => {
		const login = (text: string) => {
			const read = readSettingsOutput(text, "machine");
			if (!read.ok) throw new Error(read.message);
			return read.value.credentials.bitbucket;
		};
		expect(login(recordedConfig.bitbucket.reads.none)).toEqual({ state: "none", environmentOverride: false });
		expect(login(recordedConfig.bitbucket.reads.saved)).toEqual({ state: "saved", environmentOverride: false });
		expect(login(recordedConfig.bitbucket.reads.environment)).toEqual({ state: "saved", environmentOverride: true });
		// Timber 0.1.2 left it out: the app says it needs a newer Timber.
		expect(login(recordedConfig.reads.machine)).toBeNull();
		// Said in a shape this app does not know, the read is not used.
		expect(readSettingsOutput(recordedConfig.bitbucket.reads.saved.replace('"bitbucket":{"state":"saved"', '"bitbucket":{"state":"kept"'), "machine")).toMatchObject({ ok: false });
		expect(readSettingsOutput(recordedConfig.bitbucket.reads.saved.replace(/"bitbucket":\{[^}]*\}/, '"bitbucket":true'), "machine")).toMatchObject({ ok: false });
	});

	test("a save's record says what became of the Bitbucket login, and an older record that leaves it out left it alone", () => {
		const change = (text: string) => {
			const result = readTimberResult("config", text, 0);
			return result.record === null ? null : readConfigRecord(result.record.fields.config, "machine")?.credentials;
		};
		expect(change(recordedConfig.bitbucket.results.saved)).toEqual({ jira: "unchanged", linear: "unchanged", bitbucket: "saved" });
		expect(change(recordedConfig.bitbucket.results.removed)).toEqual({ jira: "unchanged", linear: "unchanged", bitbucket: "removed" });
		expect(readTimberResult("config", recordedConfig.bitbucket.results.invalid, 1)).toMatchObject({ outcome: "failed", record: { fields: { config: { result: "invalid", invalidFields: ["credentials.bitbucket is invalid"] } } } });
		const older = readTimberResult("config", recordedConfig.results.saved, 0);
		expect(older.record === null ? null : readConfigRecord(older.record.fields.config, "repository")?.credentials).toEqual({ jira: "unchanged", linear: "unchanged", bitbucket: "unchanged" });
		expect(change(recordedConfig.bitbucket.results.saved.replace('"bitbucket":"saved"', '"bitbucket":"kept"'))).toBeUndefined();
	});

	test("a Bitbucket check says whether the login was accepted, never with the login in it", () => {
		expect(readConnectionCheck(recordedConfig.bitbucket.checks.missing, "bitbucket")).toMatchObject({ ok: true, value: { integration: "bitbucket", ok: false, source: "saved", account: null, diagnostic: expect.stringContaining("Bitbucket login is missing") } });
		expect(readConnectionCheck(recordedConfig.bitbucket.checks.rejected, "bitbucket")).toMatchObject({ ok: true, value: { ok: false, source: "draft", diagnostic: expect.stringContaining("did not accept the login") } });
		expect(recordedConfig.bitbucket.checks.rejected).not.toContain("ATATT");
		expect(readConnectionCheck(recordedConfig.bitbucket.checks.missing, "jira")).toMatchObject({ ok: false });
		expect(describeTimberCommand(shownCheckArguments("bitbucket", "machine"))).toBe("timber __app-config check bitbucket --scope global --input-file <settings draft>");
	});

	test("a Bitbucket login from the window is an email and a token, or null to remove it", () => {
		const good: TimberSettingsSaveRequest = { scope: "machine", repository: null, revision: REVISION, values: {}, editTracked: false };
		expect(checkSaveRequest({ ...good, credentials: { bitbucket: { email: "sam@example.invalid", token: SECRET } } })).toBeNull();
		expect(checkSaveRequest({ ...good, credentials: { bitbucket: null } })).toBeNull();
		const wrong = checkSaveRequest({ ...good, credentials: { bitbucket: { token: SECRET } } });
		expect(wrong).toBe("Its Bitbucket login is not an email and a token.");
		expect(checkSaveRequest({ ...good, credentials: { bitbucket: { email: "sam@example.invalid", token: SECRET, extra: 1 } } })).not.toBeNull();
		expect(checkConnectionRequest({ scope: "machine", repository: null, integration: "bitbucket", values: {}, credentials: { bitbucket: { email: "sam@example.invalid", token: SECRET } } })).toBeNull();
		expect(JSON.parse(settingsInput(REVISION, {}, { bitbucket: null }))).toEqual({ schemaVersion: 1, revision: REVISION, values: {}, credentials: { bitbucket: null } });
	});

	test("Timber's messages are put at the field they name", () => {
		expect(invalidFieldPath("hooks.post_create.1 is invalid")).toBe("hooks.post_create.1");
		expect(invalidFieldPath("credentials.jira needs a configured Jira site")).toBe("credentials.jira");
		expect(invalidFieldPath("<root> is invalid")).toBeNull();
		const messages = ["hooks.post_create.1 is invalid", "editor.command is invalid", "hooks is invalid", "base_branch is invalid"];
		expect(invalidFieldsAt(messages, "hooks")).toEqual(["hooks.post_create.1 is invalid", "hooks is invalid"]);
		expect(invalidFieldsAt(messages, "hooks.post_create.1")).toEqual(["hooks.post_create.1 is invalid"]);
		expect(invalidFieldsAt(messages, "base")).toEqual([]);
	});
});

describe("running Timber's settings commands", () => {
	let root: string;
	let repository: string;
	let temporary: string;
	let home: string;
	let count = 0;
	const ready = readyAt("0.1.2");

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-settings-")));
		repository = join(root, "my repo zażółć");
		mkdirSync(repository);
		writeFileSync(join(repository, "tracked.txt"), "one\n");
		temporary = join(root, "temporary");
		mkdirSync(temporary);
		home = join(root, "home");
		mkdirSync(home);
	});
	afterEach(() => {
		// Whatever happened, no input file, no result file, and no folder for them is left behind, and nothing was put in the repository.
		expect(readdirSync(temporary)).toEqual([]);
		expect(readdirSync(repository)).toEqual(["tracked.txt"]);
	});
	afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

	const service = (path: string, listed = true) => createTimberSettings({
		timber: async () => ready(path),
		isListed: async candidate => listed && candidate === repository,
		temporaryRoot: temporary,
		machineFolder: home,
	});

	test("read: answers what Timber printed, run in the repository, with the exact command", async () => {
		const timber = standInTimber(root, `read-${++count}`, recordedConfig.reads.repository, 0);
		const result = await service(timber.path).read({ scope: "repository", repository });
		expect(result).toMatchObject({ outcome: "read", command: "timber __app-config read --scope repository", settings: { scope: "repository", path: "/work/sample/.timber.toml" } });
		expect(readFileSync(join(timber.folder, "arguments"), "utf8").trim()).toBe("__app-config read --scope repository");
		expect(realpathSync(readFileSync(join(timber.folder, "cwd"), "utf8").trim())).toBe(repository);
	});

	test("read: the machine scope runs outside any repository", async () => {
		const timber = standInTimber(root, `read-${++count}`, recordedConfig.reads.machine, 0);
		const result = await service(timber.path).read({ scope: "machine", repository: null });
		expect(result).toMatchObject({ outcome: "read", command: "timber __app-config read --scope global" });
		expect(realpathSync(readFileSync(join(timber.folder, "cwd"), "utf8").trim())).toBe(home);
	});

	test("read: Timber's one line on standard error is the reason it could not read", async () => {
		const timber = standInResultTimber(root, `read-${++count}`, { result: null, stderr: "error: Invalid TOML in /work/sample/.timber.toml\n", exitCode: 1 });
		const result = await service(timber.path).read({ scope: "repository", repository });
		expect(result).toEqual({ outcome: "failed", failure: { command: "timber __app-config read --scope repository", diagnostic: "Invalid TOML in /work/sample/.timber.toml", output: null } });
	});

	test("nothing runs for a repository the app does not list, a request that does not fit, or without a usable Timber", async () => {
		const timber = standInResultTimber(root, `never-${++count}`, { result: recordedConfig.results.saved });
		const unlisted = await service(timber.path, false).save({ scope: "repository", repository, revision: null, values: {}, editTracked: false });
		expect(unlisted).toMatchObject({ outcome: "failed", failure: { command: null, diagnostic: expect.stringContaining("not a repository in this app's list") } });
		const odd = await service(timber.path).save({ scope: "repository", repository, revision: "nope", values: {}, editTracked: false });
		expect(odd).toMatchObject({ outcome: "failed", failure: { command: null } });
		const missing = createTimberSettings({ timber: async () => ({ state: "not-found", source: "path", path: null }), isListed: async () => true, temporaryRoot: temporary });
		expect(await missing.read({ scope: "machine", repository: null })).toMatchObject({ outcome: "failed", failure: { command: null } });
		expect(() => timber.notes()).toThrow();
	});

	test("save: the draft and the login go in a private input file, never in the arguments, and the file is gone afterwards", async () => {
		const timber = standInResultTimber(root, `save-${++count}`, { result: recordedConfig.results.saved });
		const values = { base_branch: "develop", workflows: { review: { post_create: ["gh pr checkout"] } } };
		const result = await service(timber.path).save({
			scope: "repository", repository, revision: REVISION, values, editTracked: false,
			credentials: { linear: { token: SECRET }, jira: { email: "sam@example.invalid", token: JIRA_SECRET } },
		});
		expect(result).toEqual({
			outcome: "saved",
			command: "timber __app-config apply --scope repository --input-file <settings draft> --result-file <temporary file>",
			revision: "52441784169784f4e58405d1d51e5979b4cc3552f4e87ef5c4aa8dc5af13e679",
			// Timber 0.1.2 says nothing of Bitbucket, whose login it never changes.
			credentials: { jira: "unchanged", linear: "unchanged", bitbucket: "unchanged" },
		});
		const notes = timber.notes();
		expect(notes.arguments).toEqual(["__app-config", "apply", "--scope", "repository", "--input-file", notes.inputFile!, "--result-file", notes.resultFile!]);
		expect(notes.arguments.join(" ")).not.toContain(SECRET);
		expect(notes.arguments.join(" ")).not.toContain(JIRA_SECRET);
		// Named workflows are left for Timber to carry over from the file as it is.
		expect(JSON.parse(notes.input!)).toEqual({ schemaVersion: 1, revision: REVISION, values: { base_branch: "develop" }, credentials: { linear: { token: SECRET }, jira: { email: "sam@example.invalid", token: JIRA_SECRET } } });
		if (process.platform !== "win32") {
			expect(notes.inputMode).toBe(0o600);
			expect(notes.folderMode).toBe(0o700);
		}
		expect(dirname(dirname(notes.inputFile!))).toBe(temporary);
		expect(JSON.stringify(result)).not.toContain(SECRET);
	});

	test("save: the Workflows group's draft holds the workflows, and nothing of a workflow's arguments is logged", async () => {
		const timber = standInResultTimber(root, `save-${++count}`, { result: recordedConfig.results.saved });
		const values = { base_branch: "develop", workflows: { review: { post_create: [], agent: { command: "claude", args: ["--token", SECRET] } } } };
		const logged: string[] = [];
		const kept = { log: console.log, warn: console.warn, error: console.error, info: console.info, debug: console.debug };
		for (const name of ["log", "warn", "error", "info", "debug"] as const) console[name] = (...parts: unknown[]) => void logged.push(parts.map(String).join(" "));
		let result;
		try {
			result = await service(timber.path).save({ scope: "repository", repository, revision: REVISION, values, editTracked: false, saveWorkflows: true });
		} finally {
			Object.assign(console, kept);
		}
		expect(result).toMatchObject({ outcome: "saved" });
		const notes = timber.notes();
		expect(JSON.parse(notes.input!).values).toEqual(values);
		expect(notes.arguments.join(" ")).not.toContain(SECRET);
		expect(JSON.stringify(result)).not.toContain(SECRET);
		expect(logged.join("\n")).not.toContain(SECRET);
	});

	test("save: the tracked file is changed only when the person said so", async () => {
		const timber = standInResultTimber(root, `save-${++count}`, { result: recordedConfig.results.saved });
		const result = await service(timber.path).save({ scope: "repository", repository, revision: REVISION, values: {}, editTracked: true });
		expect(result).toMatchObject({ outcome: "saved", command: expect.stringContaining("--edit-tracked") });
		expect(timber.notes().arguments).toContain("--edit-tracked");
	});

	test("save: invalid fields, a conflict, and a refusal each come back as themselves, with Timber's diagnostic", async () => {
		const run = async (result: string) => {
			const timber = standInResultTimber(root, `save-${++count}`, { result, exitCode: 1, stderr: "error: something\n" });
			return service(timber.path).save({ scope: "repository", repository, revision: REVISION, values: {}, editTracked: false });
		};
		expect(await run(recordedConfig.results.invalid)).toMatchObject({
			outcome: "invalid",
			invalidFields: ["base_branch is invalid", "hooks.post_create.1 is invalid", "editor.command is invalid", "jira.site_url is invalid"],
			failure: { diagnostic: expect.stringContaining("Nothing was saved") },
		});
		expect(await run(recordedConfig.results.conflict)).toMatchObject({ outcome: "conflict", failure: { diagnostic: expect.stringContaining("changed since they were read") } });
		expect(await run(recordedConfig.results.refused)).toMatchObject({ outcome: "refused", failure: { diagnostic: expect.stringContaining("is tracked by Git") } });
	});

	test("save: a missing or mismatched result is a failure that says the outcome is unknown", async () => {
		const none = standInResultTimber(root, `save-${++count}`, { result: null, exitCode: 1 });
		expect(await service(none.path).save({ scope: "repository", repository, revision: null, values: {}, editTracked: false })).toMatchObject({ outcome: "failed", failure: { diagnostic: expect.stringContaining("unknown") } });
		const otherScope = standInResultTimber(root, `save-${++count}`, { result: recordedConfig.results.saved });
		expect(await service(otherScope.path).save({ scope: "machine", repository: null, revision: null, values: {}, editTracked: false })).toMatchObject({ outcome: "failed", failure: { diagnostic: expect.stringContaining("unknown") } });
	});

	test("check: the draft goes in a private input file, and a rejected login is an answer, not a failure", async () => {
		const timber = standInResultTimber(root, `check-${++count}`, { result: null, stdout: recordedConfig.checks.linearRejected, exitCode: 1 });
		const result = await service(timber.path).check({ scope: "machine", repository: null, integration: "linear", values: {}, credentials: { linear: { token: SECRET } } });
		expect(result).toEqual({
			outcome: "checked",
			command: "timber __app-config check linear --scope global --input-file <settings draft>",
			check: { integration: "linear", ok: false, source: "draft", account: null, diagnostic: "Linear authentication failed; check LINEAR_API_KEY or run timber setup." },
		});
		const notes = timber.notes();
		expect(notes.arguments).toEqual(["__app-config", "check", "linear", "--scope", "global", "--input-file", notes.inputFile!]);
		expect(JSON.parse(notes.input!)).toEqual({ schemaVersion: 1, values: {}, credentials: { linear: { token: SECRET } } });
		if (process.platform !== "win32") expect(notes.inputMode).toBe(0o600);
	});

	test("check: an answer for another integration, or none, is a failure", async () => {
		const other = standInResultTimber(root, `check-${++count}`, { result: null, stdout: recordedConfig.checks.github, exitCode: 0 });
		expect(await service(other.path).check({ scope: "machine", repository: null, integration: "jira", values: {} })).toMatchObject({ outcome: "failed" });
		const silent = standInResultTimber(root, `check-${++count}`, { result: null, stderr: "error: Check one of: github, linear, jira.\n", exitCode: 1 });
		expect(await service(silent.path).check({ scope: "machine", repository: null, integration: "jira", values: {} })).toMatchObject({ outcome: "failed", failure: { diagnostic: "Check one of: github, linear, jira." } });
	});
});

describe.skipIf(realTimber === null)("with the real Timber", () => {
	let root: string;
	let repository: string;
	let xdg: string;
	let environment: Record<string, string | undefined>;
	let temporary: string;

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-real-settings-")));
		xdg = join(root, "config");
		// Timber refuses a credential store in a folder others can write to, so the folders are private whatever the umask.
		mkdirSync(xdg, { recursive: true, mode: 0o700 });
		privateFolder(join(xdg, "timber"));
		writeFileSync(join(xdg, "timber", "config.toml"), "[agent]\ncommand = \"claude\"\nenabled = true\n");
		temporary = join(root, "temporary");
		mkdirSync(temporary);
		mkdirSync(join(root, "home"));
		repository = join(root, "sample");
		mkdirSync(repository);
		git(repository, "init", "-q", "-b", "main");
		writeFileSync(join(repository, "README.md"), "sample\n");
		git(repository, "add", "README.md");
		git(repository, "commit", "-q", "-m", "init");
		writeFileSync(join(repository, ".timber.toml"), [
			'base_branch = "main"',
			"[hooks]",
			'post_create = ["bun install", "echo \'one\\ntwo\'"]',
			"[workflows.review]",
			'description = "Review a pull request"',
			'post_create = ["gh pr checkout"]',
			"",
		].join("\n"));
		const { JIRA_EMAIL: _email, JIRA_API_TOKEN: _token, LINEAR_API_KEY: _key, ...rest } = process.env;
		environment = { ...rest, XDG_CONFIG_HOME: xdg, CI: "1", TIMBER_KEYRING: "off" };
	});
	afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

	const service = () => createTimberSettings({
		timber: async () => ({ state: "ready", source: "path", path: realTimber!, version: "0.1.2" }),
		isListed: async candidate => candidate === repository,
		environment,
		temporaryRoot: temporary,
		machineFolder: join(root, "home"),
	});
	const readRepository = async () => {
		const result = await service().read({ scope: "repository", repository });
		if (result.outcome !== "read") throw new Error(result.failure.diagnostic);
		return result.settings;
	};

	test("reading leaves every file, ref, and the index as they were", async () => {
		const before = fingerprint(repository);
		const settings = await readRepository();
		expect(settings.values.base_branch).toBe("main");
		expect(settings.effective.agent).toEqual({ command: "claude", args: [], enabled: true });
		expect(fingerprint(repository)).toBe(before);
	});

	test("saving one group writes what Timber's setup writes and keeps named workflows and the other settings", async () => {
		const settings = await readRepository();
		const result = await service().save({ scope: "repository", repository, revision: settings.revision, values: { ...settings.values, remote: "upstream" }, editTracked: false });
		expect(result).toMatchObject({ outcome: "saved" });
		const file = readFileSync(join(repository, ".timber.toml"), "utf8");
		// Setup's renderer writes this header, so the file is the one setup would write.
		expect(file).toStartWith("# Timber settings. Keep credentials in the private user store or environment, never this file.\n");
		const after = await readRepository();
		expect(after.values).toEqual({ ...settings.values, remote: "upstream" });
		expect(after.values.workflows).toEqual({ review: { description: "Review a pull request", post_create: ["gh pr checkout"] } });
		expect(after.revision).toBe(result.outcome === "saved" ? result.revision : "");
		// Timber hid the file from Git status with its local exclusion, as setup does.
		expect(git(repository, "status", "--porcelain")).toBe("");
	});

	test("an invalid value is refused at the field it names, and nothing is written", async () => {
		const settings = await readRepository();
		const before = readFileSync(join(repository, ".timber.toml"), "utf8");
		const result = await service().save({ scope: "repository", repository, revision: settings.revision, values: { ...settings.values, editor: { command: " ", args: [], enabled: false } }, editTracked: false });
		expect(result).toMatchObject({ outcome: "invalid", invalidFields: ["editor.command is invalid"] });
		expect(readFileSync(join(repository, ".timber.toml"), "utf8")).toBe(before);
	});

	test("the sprint source and tracker scope drafted here are what Timber saves, and Timber refuses a bad board or both sources at the field", async () => {
		const settings = await readRepository();
		const path = join(repository, ".timber.toml");
		const before = readFileSync(path, "utf8");
		const draft = {
			...draftsOf(settings.values).tracking,
			jiraMode: "set" as const, siteUrl: "https://example.atlassian.net", sprintSource: "board" as const, board: "12", jiraProject: "tim",
			githubProject: "octo/2", githubMilestone: "v0.3", linearTeam: "eng",
		};
		const save = (values: TimberValues) => service().save({ scope: "repository", repository, revision: settings.revision, values, editTracked: false });
		expect(await save(valuesWith("tracking", { ...draft, board: "twelve" }, settings.values))).toMatchObject({ outcome: "invalid", invalidFields: ["jira.board is invalid"] });
		const both = valuesWith("tracking", draft, settings.values);
		expect(await save({ ...both, jira: { ...(both.jira as object), sprint_jql: "project = TIM" } as never })).toMatchObject({ outcome: "invalid", invalidFields: ["jira.sprint_jql is invalid"] });
		expect(await save(valuesWith("tracking", { ...draft, linearTeam: "engineering" }, settings.values))).toMatchObject({ outcome: "invalid", invalidFields: ["linear.team is invalid"] });
		expect(readFileSync(path, "utf8")).toBe(before);
		expect(await save(both)).toMatchObject({ outcome: "saved" });
		const after = await readRepository();
		// Timber keeps project and team keys in capitals.
		expect(after.values).toMatchObject({
			jira: { site_url: "https://example.atlassian.net", board: 12, project: "TIM" },
			github: { project: "octo/2", milestone: "v0.3" },
			linear: { team: "ENG" },
		});
		// Read back, the fields are as saved, so there is nothing left to save.
		expect(groupChanged("tracking", draftsOf(after.values).tracking, after.values)).toBe(false);
		// Switching to JQL replaces the board, and clearing GitHub and Linear removes their tables.
		const jql = valuesWith("tracking", { ...draftsOf(after.values).tracking, sprintSource: "jql", sprintJql: "project = TIM", githubProject: "", githubMilestone: "", linearTeam: "" }, after.values);
		expect(await service().save({ scope: "repository", repository, revision: after.revision, values: jql, editTracked: false })).toMatchObject({ outcome: "saved" });
		const cleared = await readRepository();
		expect(cleared.values.jira).toEqual({ site_url: "https://example.atlassian.net", sprint_jql: "project = TIM", project: "TIM" });
		expect("github" in cleared.values || "linear" in cleared.values).toBe(false);
	});

	test("a change made outside the app between read and save is refused, and the outside change stays", async () => {
		const settings = await readRepository();
		// At the top, so the key is not inside a table.
		const outside = `worktree_dir = "../elsewhere"\n${readFileSync(join(repository, ".timber.toml"), "utf8")}`;
		writeFileSync(join(repository, ".timber.toml"), outside);
		const result = await service().save({ scope: "repository", repository, revision: settings.revision, values: { ...settings.values, remote: "origin" }, editTracked: false });
		expect(result).toMatchObject({ outcome: "conflict" });
		expect(readFileSync(join(repository, ".timber.toml"), "utf8")).toBe(outside);
	});

	test("a change to named workflows made outside the app is a conflict, not a refused field", async () => {
		const settings = await readRepository();
		const path = join(repository, ".timber.toml");
		const outside = readFileSync(path, "utf8").replace("Review a pull request", "Review a change");
		writeFileSync(path, outside);
		const result = await service().save({ scope: "repository", repository, revision: settings.revision, values: { ...settings.values, remote: "elsewhere" }, editTracked: false });
		expect(result).toMatchObject({ outcome: "conflict" });
		expect(readFileSync(path, "utf8")).toBe(outside);
	});

	test("a login is saved only in Timber's private store, and never comes back in a result, a read, or the settings file", async () => {
		const read = await service().read({ scope: "machine", repository: null });
		if (read.outcome !== "read") throw new Error(read.failure.diagnostic);
		const result = await service().save({ scope: "machine", repository: null, revision: read.settings.revision, values: read.settings.values, credentials: { linear: { token: SECRET } }, editTracked: false });
		expect(result).toMatchObject({ outcome: "saved", credentials: { linear: "saved", jira: "unchanged" } });
		expect(JSON.stringify(result)).not.toContain(SECRET);
		const again = await service().read({ scope: "machine", repository: null });
		expect(again).toMatchObject({ outcome: "read", settings: { credentials: { linear: { state: "saved" } } } });
		expect(JSON.stringify(again)).not.toContain(SECRET);
		expect(readFileSync(join(xdg, "timber", "config.toml"), "utf8")).not.toContain(SECRET);
	});

	test("a check reports a safe failure and saves nothing", async () => {
		const before = fingerprint(xdg);
		const result = await service().check({ scope: "machine", repository: null, integration: "jira", values: {} });
		expect(result).toMatchObject({ outcome: "checked", check: { integration: "jira", ok: false, diagnostic: expect.any(String) } });
		expect(fingerprint(xdg)).toBe(before);
	});
});

/**
 * Named workflows saved through a Timber that can save them (Timber's issue
 * 251, on its main branch after 0.2.0), round trip through
 * `timber __app-config read`. Skipped with a Timber that cannot, such as
 * the released 0.2.0 the app bundles: run with TIMBER_APP_TIMBER_PATH naming
 * a Timber built from Timber's main branch.
 */
describe.skipIf(!canSaveWorkflows(realTimber))("named workflows with a real Timber that saves them", () => {
	let root: string;
	let repository: string;
	let environment: Record<string, string | undefined>;

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-real-workflows-")));
		const xdg = join(root, "config");
		mkdirSync(xdg, { recursive: true, mode: 0o700 });
		privateFolder(join(xdg, "timber"));
		writeFileSync(join(xdg, "timber", "config.toml"), "[workflows.shared]\ndescription = \"From the machine\"\npost_create = [\"make\"]\n");
		mkdirSync(join(root, "temporary"));
		mkdirSync(join(root, "home"));
		repository = join(root, "sample");
		mkdirSync(repository);
		git(repository, "init", "-q", "-b", "main");
		writeFileSync(join(repository, "README.md"), "sample\n");
		git(repository, "add", "README.md");
		git(repository, "commit", "-q", "-m", "init");
		writeFileSync(join(repository, ".timber.toml"), 'base_branch = "main"\n[hooks]\npost_create = ["bun install"]\n[arena.agents.fast]\ntool = "codex"\ncommand = "codex"\n');
		const { JIRA_EMAIL: _email, JIRA_API_TOKEN: _token, LINEAR_API_KEY: _key, ...rest } = process.env;
		environment = { ...rest, XDG_CONFIG_HOME: xdg, CI: "1", TIMBER_KEYRING: "off" };
	});
	afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

	const service = () => createTimberSettings({
		timber: async () => ({ state: "ready", source: "path", path: realTimber!, version: "0.2.0" }),
		isListed: async candidate => candidate === repository,
		environment,
		temporaryRoot: join(root, "temporary"),
		machineFolder: join(root, "home"),
	});
	const read = async (scope: "machine" | "repository") => {
		const result = await service().read({ scope, repository: scope === "machine" ? null : repository });
		if (result.outcome !== "read") throw new Error(result.failure.diagnostic);
		return result.settings;
	};
	const saveWorkflows = async (scope: "machine" | "repository", change: (draft: Record<string, unknown> | false | undefined) => unknown) => {
		const settings = await read(scope);
		const draft = change(settings.values.workflows as Record<string, unknown> | false | undefined);
		return service().save({ scope, repository: scope === "machine" ? null : repository, revision: settings.revision, values: valuesWithWorkflows(draft as never, settings.values), editTracked: false, saveWorkflows: true });
	};
	const names = async () => {
		const list = await readWorkflows(realTimber!, repository, environment);
		if (!list.ok) throw new Error(list.message);
		return list.workflows.map(workflow => workflow.name);
	};
	const fields = { name: "ship", description: "Ship it", setup: ["touch shipped"], editor: { mode: "inherit" as const, command: "", args: [], enabled: false, orca: false, waitForSetup: null }, agent: { mode: "set" as const, command: "claude", args: ["--permission-mode", "plan"], enabled: false, orca: false, waitForSetup: null } };

	test("a workflow made in the repository is read back as saved and offered, beside the machine's", async () => {
		const before = await read("repository");
		expect(await saveWorkflows("repository", draft => withWorkflow(draft, null, fields))).toMatchObject({ outcome: "saved" });
		const after = await read("repository");
		expect(after.values.workflows).toEqual({ ship: { description: "Ship it", post_create: ["touch shipped"], agent: { command: "claude", args: ["--permission-mode", "plan"] } } });
		// Every other key, the arena presets included, is as read.
		const { workflows: _w, ...rest } = after.values;
		expect(rest).toEqual(before.values);
		expect(await names()).toEqual(["shared", "ship"]);
	});

	test("editing and renaming a workflow, then removing it, round-trips through the read", async () => {
		expect(await saveWorkflows("repository", draft => withWorkflow(draft, "ship", { ...workflowFieldsOf("ship", (draft as Record<string, unknown>).ship), name: "deliver", setup: [] }))).toMatchObject({ outcome: "saved" });
		expect((await read("repository")).values.workflows).toEqual({ deliver: { description: "Ship it", post_create: [], agent: { command: "claude", args: ["--permission-mode", "plan"] } } });
		expect(await saveWorkflows("repository", draft => withoutWorkflow(draft, "deliver"))).toMatchObject({ outcome: "saved" });
		expect((await read("repository")).values.workflows).toEqual({});
		expect(await names()).toEqual(["shared"]);
	});

	test("hiding the machine's workflow leaves it out of this repository only, and showing it again brings it back", async () => {
		expect(await saveWorkflows("repository", draft => withHidden(draft, "shared"))).toMatchObject({ outcome: "saved" });
		expect((await read("repository")).values.workflows).toEqual({ shared: false });
		expect(await names()).toEqual([]);
		expect((await read("machine")).values.workflows).toEqual({ shared: { description: "From the machine", post_create: ["make"] } });
		expect(await saveWorkflows("repository", draft => withoutWorkflow(draft, "shared"))).toMatchObject({ outcome: "saved" });
		expect(await names()).toEqual(["shared"]);
	});

	test("a workflow made on the machine is offered in the repository", async () => {
		expect(await saveWorkflows("machine", draft => withWorkflow(draft, null, { ...fields, name: "everywhere" }))).toMatchObject({ outcome: "saved" });
		expect(await names()).toEqual(["shared", "everywhere"]);
	});

	test("saving another group leaves the workflows as read", async () => {
		const settings = await read("repository");
		await saveWorkflows("repository", draft => withWorkflow(draft, null, fields));
		const withShip = await read("repository");
		expect(await service().save({ scope: "repository", repository, revision: withShip.revision, values: { ...withShip.values, remote: "upstream" }, editTracked: false })).toMatchObject({ outcome: "saved" });
		expect((await read("repository")).values.workflows).toEqual(withShip.values.workflows);
		expect(settings.values.remote).toBeUndefined();
	});

	test("a field Timber refuses is named by its path, and nothing is written", async () => {
		const path = join(repository, ".timber.toml");
		const before = readFileSync(path, "utf8");
		const blank = await saveWorkflows("repository", draft => ({ ...(draft as object), bad: { post_create: [" "], agent: { command: " ", args: [] } } }));
		expect(blank).toMatchObject({ outcome: "invalid" });
		if (blank.outcome !== "invalid") throw new Error("not refused");
		expect([...blank.invalidFields].sort()).toEqual(["workflows.bad.agent.command is invalid", "workflows.bad.post_create.0 is invalid"]);
		const enabled = await saveWorkflows("repository", draft => ({ ...(draft as object), bad: { post_create: [], agent: { command: "claude", args: [], enabled: true } } }));
		expect(enabled).toMatchObject({ outcome: "invalid" });
		expect(readFileSync(path, "utf8")).toBe(before);
	});
});
