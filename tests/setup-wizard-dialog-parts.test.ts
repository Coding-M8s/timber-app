import { describe, expect, test } from "bun:test";
import { type WizardInput, describeWizard, wizardBodyKind, wizardFoot, wizardSubmit } from "../src/mainview/components/setup-wizard-dialog-parts";
import { IDLE_OUTCOME, draftsOf } from "../src/mainview/timber-settings-format";
import type { TimberFailure } from "../src/shared/model";
import type { TimberSettingsReadResult, TimberSettingsSnapshot, TimberValues } from "../src/shared/timber-config";

const values: TimberValues = { base_branch: "main" };
const snapshot = (change: Partial<TimberSettingsSnapshot> = {}): TimberSettingsSnapshot => ({
	scope: "repository", path: "/work/docs/.timber.toml", exists: true, tracked: false, revision: "r1",
	values, effective: values, credentials: {} as TimberSettingsSnapshot["credentials"], ...change,
});
const readOf = (settings: TimberSettingsSnapshot): TimberSettingsReadResult => ({ outcome: "read", command: "timber config show", settings });
const failure = { command: "timber config show", diagnostic: "unreadable", output: null } as TimberFailure;
const failed: TimberSettingsReadResult = { outcome: "failed", failure };
const machineValues: TimberValues = { base_branch: "develop" };

const input = (change: Partial<WizardInput> = {}): WizardInput => ({
	scope: "repository", step: "scope", result: readOf(snapshot()), machineResult: readOf(snapshot({ scope: "machine", values: machineValues })),
	edited: {}, outcome: IDLE_OUTCOME, editTracked: false, ...change,
});

describe("what the setup wizard shows", () => {
	test("before the settings are read there is nothing to draft", () => {
		const look = describeWizard(input({ result: null }));
		expect(look.settings).toBeNull();
		expect(look.drafts).toBeNull();
		expect(look.needsTracked).toBe(false);
		expect(look.tokenRefused).toBe(false);
	});

	test("the drafts are the settings read, with what was typed on top", () => {
		const tracking = { ...draftsOf(values).tracking, jiraToken: "typed" };
		const look = describeWizard(input({ edited: { tracking } }));
		expect(look.drafts?.tracking.jiraToken).toBe("typed");
		expect(look.drafts?.git).toEqual(draftsOf(values).git);
	});

	test("the machine defaults count only while the repository's own settings show", () => {
		expect(describeWizard(input()).machine).toEqual(machineValues);
		expect(describeWizard(input({ scope: "machine" })).machine).toBeNull();
		expect(describeWizard(input({ machineResult: failed })).machine).toBeNull();
		expect(describeWizard(input({ result: failed })).settings).toBeNull();
	});

	test("a tracked file needs the person's say-so", () => {
		const tracked = readOf(snapshot({ tracked: true }));
		expect(describeWizard(input({ result: tracked })).needsTracked).toBe(true);
		expect(describeWizard(input({ result: tracked, editTracked: true })).needsTracked).toBe(false);
	});

	test("a Jira token that looks like an address is refused", () => {
		const tracking = { ...draftsOf(values).tracking, jiraToken: "https://example.atlassian.net" };
		expect(describeWizard(input({ edited: { tracking } })).tokenRefused).toBe(true);
	});

	test("the step's place, whether it saves, and the fields Timber named", () => {
		expect(describeWizard(input({ step: "git" })).index).toBe(3);
		expect(describeWizard(input({ outcome: { state: "saving" } })).busy).toBe(true);
		expect(describeWizard(input({ outcome: { state: "invalid", fields: ["editor.command is invalid"], failure } })).messages).toEqual(["editor.command is invalid"]);
		expect(describeWizard(input()).messages).toEqual([]);
	});
});

describe("the body of the shown step", () => {
	test("reading, a failed read, the first step, the review, or the step's own fields", () => {
		const read = readOf(snapshot());
		expect(wizardBodyKind(null, "git")).toBe("reading");
		expect(wizardBodyKind(failed, "review")).toBe("failed");
		expect(wizardBodyKind(read, "scope")).toBe("intro");
		expect(wizardBodyKind(read, "review")).toBe("review");
		expect(wizardBodyKind(read, "tracking")).toBe("fields");
	});
});

describe("the foot of the wizard", () => {
	test("Back is off on the first step and while it saves", () => {
		expect(wizardFoot(describeWizard(input()), "scope", false).backDisabled).toBe(true);
		expect(wizardFoot(describeWizard(input({ step: "git" })), "git", false).backDisabled).toBe(false);
		expect(wizardFoot(describeWizard(input({ step: "git", outcome: { state: "saving" } })), "git", false).backDisabled).toBe(true);
	});

	test("the last button reads Next, then Save, then Saving", () => {
		expect(wizardFoot(describeWizard(input()), "scope", false).nextLabel).toBe("Next");
		expect(wizardFoot(describeWizard(input({ step: "review" })), "review", false).nextLabel).toBe("Save");
		expect(wizardFoot(describeWizard(input({ step: "review", outcome: { state: "saving" } })), "review", false).nextLabel).toBe("Saving");
	});

	test("Save waits for the settings, the say-so for a tracked file, and a token that is not an address", () => {
		expect(wizardFoot(describeWizard(input({ result: null })), "scope", false).nextDisabled).toBe(true);
		expect(wizardFoot(describeWizard(input({ step: "review" })), "review", false).nextDisabled).toBe(false);
		const tracked = describeWizard(input({ step: "review", result: readOf(snapshot({ tracked: true })) }));
		expect(wizardFoot(tracked, "review", false)).toMatchObject({ nextDisabled: true, trackedNote: true, tokenNote: false, editsTracked: false });
		// The same file on an earlier step holds nothing back.
		expect(wizardFoot(tracked, "git", false)).toMatchObject({ nextDisabled: false, trackedNote: false });
		const tracking = { ...draftsOf(values).tracking, jiraToken: "https://example.atlassian.net" };
		const refused = describeWizard(input({ step: "review", edited: { tracking } }));
		expect(wizardFoot(refused, "review", false)).toMatchObject({ nextDisabled: true, tokenNote: true });
	});

	test("the command passes --edit-tracked only for a tracked file the person said to change", () => {
		const tracked = describeWizard(input({ step: "review", result: readOf(snapshot({ tracked: true })), editTracked: true }));
		expect(wizardFoot(tracked, "review", true).editsTracked).toBe(true);
		expect(wizardFoot(describeWizard(input({ step: "review", editTracked: true })), "review", true).editsTracked).toBe(false);
	});
});

describe("Enter or the last button", () => {
	test("moves on, saves once the last step has shown long enough, or does nothing", () => {
		expect(wizardSubmit(describeWizard(input()), "scope", 0, 500)).toBe("next");
		expect(wizardSubmit(describeWizard(input({ step: "review" })), "review", 600, 500)).toBe("save");
		expect(wizardSubmit(describeWizard(input({ step: "review" })), "review", 100, 500)).toBeNull();
		expect(wizardSubmit(describeWizard(input({ result: null })), "scope", 600, 500)).toBeNull();
		expect(wizardSubmit(describeWizard(input({ outcome: { state: "saving" } })), "scope", 600, 500)).toBeNull();
	});
});
