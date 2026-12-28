import { defaultTerminalAppearance } from "../src/shared/terminal-appearance";
import { DEFAULT_AGENTS } from "../src/shared/agent";
import { AGENTS } from "../src/shared/agent-registry";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { createSavedLayout } from "../src/bun/layout";
import { createSavedPreferences } from "../src/bun/preferences";
import { createRepositoryList } from "../src/bun/repository-list";
import type { RepositoryReader } from "../src/bun/repository-reader";
import { createSettingsHolder } from "../src/bun/settings";
import { PREFERENCE_PARTS, applyPreferenceChange, readAlertStates, defaultPreferences, readPreferences, samePreferences, writePreferences } from "../src/shared/preferences";
import { parseSettings, serializeSettings } from "../src/shared/settings";
import { git, makeRepository } from "./support/timber";
import { defaultFetchSetting } from "../src/shared/fetch-setting";
import { defaultPullConfirmSetting } from "../src/shared/pull-confirm-setting";
import { defaultAgentReviewSetting } from "../src/shared/agent-review-setting";
import { defaultReviewDeleteSetting } from "../src/shared/review-delete-setting";
import { defaultStateSounds } from "../src/shared/sound-setting";
import { defaultThemeChoice } from "../src/shared/theme";
import { DEFAULT_LIGHT_THEME } from "../src/shared/builtin-themes";
import { DEFAULT_TAGS, writeTags } from "../src/shared/worktree-tags";
import { MULTIPLEXER_PRESETS } from "../src/shared/multiplexer";

const one = { path: "/work/timber", commonDir: "/work/timber/.git" };

describe("readPreferences", () => {
	test("puts the sidebar on the left by default", () => {
		expect(defaultPreferences()).toEqual({ sidebarSide: "left", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } });
		expect(readPreferences(undefined)).toEqual({ sidebarSide: "left", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } });
	});

	test("keeps a side it can read", () => {
		expect(readPreferences({ sidebarSide: "right" })).toEqual({ sidebarSide: "right", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } });
		expect(readPreferences({ sidebarSide: "left", later: "ignored" })).toEqual({ sidebarSide: "left", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } });
	});

	test("falls back to the default for anything it cannot read, and never fails", () => {
		for (const value of [null, "right", 7, [], { sidebarSide: "top" }, { sidebarSide: "Right" }, { sidebarSide: 1 }]) {
			expect(readPreferences(value)).toEqual(defaultPreferences());
		}
	});
});

describe("where the agent status shows (issues 783 and 887)", () => {
	test("is the right when missing or not a place, and either place is read", () => {
		expect(defaultPreferences().agentChipsPlace).toBe("right");
		expect(readPreferences({ sidebarSide: "left" }).agentChipsPlace).toBe("right");
		for (const value of ["top", "Left", "After-name", 1, null, ["left"], ["after-name"]]) expect(readPreferences({ agentChipsPlace: value }).agentChipsPlace).toBe("right");
		expect(readPreferences({ agentChipsPlace: "after-name" }).agentChipsPlace).toBe("after-name");
		expect(readPreferences({ agentChipsPlace: "right" }).agentChipsPlace).toBe("right");
	});

	test("a saved Top left loads as After the name, and is written back as it", () => {
		const preferences = readPreferences({ agentChipsPlace: "left", sidebarSide: "right" });
		expect(preferences.agentChipsPlace).toBe("after-name");
		// Nothing else in the file is lost.
		expect(preferences.sidebarSide).toBe("right");
		expect(writePreferences(preferences).agentChipsPlace).toBe("after-name");
	});

	test("saves and loads like the sidebar's side, and a change it cannot read is refused", () => {
		const { preferences, unreadable } = applyPreferenceChange(defaultPreferences(), { agentChipsPlace: "after-name" });
		expect(unreadable).toEqual([]);
		expect(preferences.agentChipsPlace).toBe("after-name");
		expect(readPreferences(writePreferences(preferences)).agentChipsPlace).toBe("after-name");
		expect(applyPreferenceChange(preferences, { agentChipsPlace: "middle" })).toEqual({ preferences, unreadable: ["agentChipsPlace"] });
		// The old word is only read from the settings file: a change that says it is refused.
		expect(applyPreferenceChange(defaultPreferences(), { agentChipsPlace: "left" })).toEqual({ preferences: defaultPreferences(), unreadable: ["agentChipsPlace"] });
	});
});

describe("the Use chops preference", () => {
	test("is on by default, and only a true or false is read", () => {
		expect(defaultPreferences().useChops).toBe(true);
		expect(readPreferences({ useChops: false }).useChops).toBe(false);
		expect(readPreferences({ useChops: "no" }).useChops).toBe(true);
		expect(applyPreferenceChange(defaultPreferences(), { useChops: "off" }).unreadable).toEqual(["useChops"]);
	});

	test("turning it off leaves the saved chops alone", () => {
		const chop = { name: "Test", kind: "command" as const, text: "bun test", description: "", agent: null, repository: null, sound: null };
		const { preferences } = applyPreferenceChange({ ...defaultPreferences(), chops: [chop] }, { useChops: false });
		expect(preferences.useChops).toBe(false);
		expect(preferences.chops).toEqual([chop]);
	});
});

describe("the copy on select preference (issue 415)", () => {
	test("is on by default and for a file saved before it, and a saved off is remembered", () => {
		expect(defaultPreferences().copyOnSelect).toBe(true);
		expect(readPreferences({ sidebarSide: "right" }).copyOnSelect).toBe(true);
		expect(readPreferences({ copyOnSelect: false }).copyOnSelect).toBe(false);
		expect(readPreferences(writePreferences({ ...defaultPreferences(), copyOnSelect: false })).copyOnSelect).toBe(false);
		expect(readPreferences({ copyOnSelect: "no" }).copyOnSelect).toBe(true);
		expect(applyPreferenceChange(defaultPreferences(), { copyOnSelect: "off" }).unreadable).toEqual(["copyOnSelect"]);
	});

	test("in file tabs it is off by default and for a file saved before it, and a saved on is remembered (issue 997)", () => {
		expect(defaultPreferences().copyOnSelectInFiles).toBe(false);
		expect(readPreferences({ sidebarSide: "right", copyOnSelect: true }).copyOnSelectInFiles).toBe(false);
		expect(readPreferences({ copyOnSelectInFiles: true }).copyOnSelectInFiles).toBe(true);
		expect(readPreferences(writePreferences({ ...defaultPreferences(), copyOnSelectInFiles: true })).copyOnSelectInFiles).toBe(true);
		expect(readPreferences(writePreferences({ ...defaultPreferences(), copyOnSelectInFiles: false })).copyOnSelectInFiles).toBe(false);
		expect(readPreferences({ copyOnSelectInFiles: "yes" }).copyOnSelectInFiles).toBe(false);
		expect(applyPreferenceChange(defaultPreferences(), { copyOnSelectInFiles: "on" }).unreadable).toEqual(["copyOnSelectInFiles"]);
	});

	test("recording terminals is off by default and for a file saved before it, and a saved on is remembered (issue 900)", () => {
		expect(defaultPreferences().recordTerminals).toBe(false);
		expect(readPreferences({ sidebarSide: "right" }).recordTerminals).toBe(false);
		expect(readPreferences(writePreferences({ ...defaultPreferences(), recordTerminals: true })).recordTerminals).toBe(true);
		expect(applyPreferenceChange(defaultPreferences(), { recordTerminals: "on" }).unreadable).toEqual(["recordTerminals"]);
	});

	test("Ctrl+C and Ctrl+V in a terminal are on by default and for a file saved before them, and a saved off is remembered (issues 901 and 1223)", () => {
		expect(defaultPreferences().terminalCtrlCopyPaste).toBe(true);
		expect(readPreferences({ sidebarSide: "right" }).terminalCtrlCopyPaste).toBe(true);
		expect(readPreferences(writePreferences({ ...defaultPreferences(), terminalCtrlCopyPaste: false })).terminalCtrlCopyPaste).toBe(false);
		expect(applyPreferenceChange(defaultPreferences(), { terminalCtrlCopyPaste: "on" }).unreadable).toEqual(["terminalCtrlCopyPaste"]);
	});

	test("a program's copy is off by default and for a file saved before it, and a saved on is remembered (issue 1125)", () => {
		expect(defaultPreferences().terminalProgramCopy).toBe(false);
		expect(readPreferences({ sidebarSide: "right" }).terminalProgramCopy).toBe(false);
		expect(readPreferences(writePreferences({ ...defaultPreferences(), terminalProgramCopy: true })).terminalProgramCopy).toBe(true);
		expect(applyPreferenceChange(defaultPreferences(), { terminalProgramCopy: "on" }).unreadable).toEqual(["terminalProgramCopy"]);
	});

	test("finding text in a terminal is on until turned off, and kept (issues 1126 and 1223)", () => {
		expect(defaultPreferences().terminalFind).toBe(true);
		expect(readPreferences({ sidebarSide: "right" }).terminalFind).toBe(true);
		expect(readPreferences(writePreferences({ ...defaultPreferences(), terminalFind: false })).terminalFind).toBe(false);
		expect(applyPreferenceChange(defaultPreferences(), { terminalFind: "on" }).unreadable).toEqual(["terminalFind"]);
	});

	test("counting emoji as agents do is on until turned off, and kept (issues 1124 and 1223)", () => {
		expect(defaultPreferences().terminalGraphemes).toBe(true);
		expect(readPreferences({ sidebarSide: "right" }).terminalGraphemes).toBe(true);
		expect(readPreferences(writePreferences({ ...defaultPreferences(), terminalGraphemes: false })).terminalGraphemes).toBe(false);
		expect(applyPreferenceChange(defaultPreferences(), { terminalGraphemes: "on" }).unreadable).toEqual(["terminalGraphemes"]);
	});

	test("the Changes view's trial sections are off by default and for a file saved before them, and a saved on is remembered (issue 836)", () => {
		expect(defaultPreferences().changesTrialSections).toBe(false);
		expect(readPreferences({ sidebarSide: "right" }).changesTrialSections).toBe(false);
		expect(readPreferences(writePreferences({ ...defaultPreferences(), changesTrialSections: true })).changesTrialSections).toBe(true);
		expect(applyPreferenceChange(defaultPreferences(), { changesTrialSections: "on" }).unreadable).toEqual(["changesTrialSections"]);
	});

	test("the Changes view shows Graph and Review by default and for a file saved before the choice, and a hidden one is remembered (issue 1110)", () => {
		for (const section of ["changesGraph", "changesReview"] as const) {
			expect(defaultPreferences()[section]).toBe(true);
			expect(readPreferences({ sidebarSide: "right", changesTrialSections: true })[section]).toBe(true);
			expect(readPreferences(writePreferences({ ...defaultPreferences(), [section]: false }))[section]).toBe(false);
			expect(readPreferences({ [section]: "no" })[section]).toBe(true);
			expect(applyPreferenceChange(defaultPreferences(), { [section]: "off" }).unreadable).toEqual([section]);
		}
	});

	test("commit details show on hover by default and for a file saved before the choice, and off is remembered (issue 1214)", () => {
		expect(defaultPreferences().commitDetailsOnHover).toBe(true);
		expect(readPreferences({ sidebarSide: "right" }).commitDetailsOnHover).toBe(true);
		expect(readPreferences(writePreferences({ ...defaultPreferences(), commitDetailsOnHover: false })).commitDetailsOnHover).toBe(false);
		expect(readPreferences({ commitDetailsOnHover: "no" }).commitDetailsOnHover).toBe(true);
		expect(applyPreferenceChange(defaultPreferences(), { commitDetailsOnHover: "off" }).unreadable).toEqual(["commitDetailsOnHover"]);
	});

	test("who last changed the cursor's line shows unless turned off, also in a file saved before it", () => {
		expect(defaultPreferences().showLineBlame).toBe(true);
		expect(readPreferences({ sidebarSide: "right" }).showLineBlame).toBe(true);
		expect(readPreferences(writePreferences({ ...defaultPreferences(), showLineBlame: false })).showLineBlame).toBe(false);
		expect(readPreferences({ showLineBlame: "no" }).showLineBlame).toBe(true);
		expect(applyPreferenceChange(defaultPreferences(), { showLineBlame: "off" }).unreadable).toEqual(["showLineBlame"]);
		expect(defaultPreferences().fileOpensIn).toBe("preview");
		expect(readPreferences({ fileOpensIn: "tab" }).fileOpensIn).toBe("tab");
		expect(readPreferences({ fileOpensIn: "window" }).fileOpensIn).toBe("preview");
		expect(applyPreferenceChange(defaultPreferences(), { fileOpensIn: "window" }).unreadable).toEqual(["fileOpensIn"]);
	});

	test("the Orchestration row is off on a new install and after an update, and holds once turned on (issue 1090)", () => {
		expect(defaultPreferences().showOrchestration).toBe(false);
		expect(readPreferences({ sidebarSide: "right" }).showOrchestration).toBe(false);
		expect(readPreferences(writePreferences({ ...defaultPreferences(), showOrchestration: true })).showOrchestration).toBe(true);
		expect(readPreferences({ showOrchestration: "yes" }).showOrchestration).toBe(false);
		expect(applyPreferenceChange(defaultPreferences(), { showOrchestration: "on" }).unreadable).toEqual(["showOrchestration"]);
	});

	test("the Orchestration row sits under Issues until set beside it (issue 1090)", () => {
		expect(defaultPreferences().orchestrationPlace).toBe("below");
		expect(readPreferences({ sidebarSide: "right" }).orchestrationPlace).toBe("below");
		expect(readPreferences(writePreferences({ ...defaultPreferences(), orchestrationPlace: "beside" })).orchestrationPlace).toBe("beside");
		expect(applyPreferenceChange(defaultPreferences(), { orchestrationPlace: "left" }).unreadable).toEqual(["orchestrationPlace"]);
	});
});

describe("the provider rule preferences (issue 1227)", () => {
	test("no agent's follow-ups are off and no sign-in is said, also in a file saved before them", () => {
		expect(defaultPreferences().agentFollowUpsOff).toEqual([]);
		expect(defaultPreferences().agentSignInKinds).toEqual({});
		const older = readPreferences({ sidebarSide: "right" });
		expect(older.agentFollowUpsOff).toEqual([]);
		expect(older.agentSignInKinds).toEqual({});
	});

	test("what was saved is read back, each agent once", () => {
		const written = writePreferences({ ...defaultPreferences(), agentFollowUpsOff: ["codex", "claude"], agentSignInKinds: { opencode: "chatgpt" } });
		expect(readPreferences(written).agentFollowUpsOff).toEqual(["codex", "claude"]);
		expect(readPreferences(written).agentSignInKinds).toEqual({ opencode: "chatgpt" });
		expect(readPreferences({ agentFollowUpsOff: ["claude", "claude"] }).agentFollowUpsOff).toEqual(["claude"]);
	});

	test("a list with an id the app does not know keeps the ones it knows", () => {
		expect(applyPreferenceChange(defaultPreferences(), { agentFollowUpsOff: ["codex", "gemini"] }).unreadable).toEqual(["agentFollowUpsOff"]);
		expect(readPreferences({ agentFollowUpsOff: ["codex", "gemini", 4] }).agentFollowUpsOff).toEqual(["codex"]);
	});

	test("what is no list turns every agent off, never on", () => {
		for (const value of ["codex", null, { codex: true }, false]) {
			expect(readPreferences({ agentFollowUpsOff: value }).agentFollowUpsOff).toEqual(AGENTS.map(agent => agent.id));
		}
	});

	test("a sign-in that is not one of its agent's is not said, which is by hand", () => {
		for (const value of [{ opencode: "max" }, { claude: "own" }, { gemini: "own" }, ["own"], "own", null]) {
			expect(readPreferences({ agentSignInKinds: value }).agentSignInKinds).toEqual({});
			expect(applyPreferenceChange(defaultPreferences(), { agentSignInKinds: value }).unreadable).toEqual(["agentSignInKinds"]);
		}
	});

	test("the order of the list is not a change", () => {
		const one = { ...defaultPreferences(), agentFollowUpsOff: ["codex" as const, "claude" as const] };
		expect(samePreferences(one, { ...one, agentFollowUpsOff: ["claude", "codex"] })).toBe(true);
		expect(samePreferences(one, { ...one, agentFollowUpsOff: ["claude"] })).toBe(false);
	});
});

describe("the Show the new worktree after Start work preference (issue 701)", () => {
	test("is on by default, also in a file saved before it, and only a true or false is read", () => {
		expect(defaultPreferences().focusAfterStartWork).toBe(true);
		expect(readPreferences({ sidebarSide: "right", showIgnoredFiles: false }).focusAfterStartWork).toBe(true);
		expect(readPreferences({ focusAfterStartWork: false }).focusAfterStartWork).toBe(false);
		expect(readPreferences({ focusAfterStartWork: "no" }).focusAfterStartWork).toBe(true);
		expect(applyPreferenceChange(defaultPreferences(), { focusAfterStartWork: "off" }).unreadable).toEqual(["focusAfterStartWork"]);
		expect(writePreferences({ ...defaultPreferences(), focusAfterStartWork: false }).focusAfterStartWork).toBe(false);
	});
});

describe("the Show ignored files preference", () => {
	test("is on by default, and only a true or false is read", () => {
		expect(defaultPreferences().showIgnoredFiles).toBe(true);
		expect(readPreferences({ showIgnoredFiles: false }).showIgnoredFiles).toBe(false);
		expect(readPreferences({ showIgnoredFiles: "no" }).showIgnoredFiles).toBe(true);
		expect(applyPreferenceChange(defaultPreferences(), { showIgnoredFiles: "off" }).unreadable).toEqual(["showIgnoredFiles"]);
	});
});

describe("applyPreferenceChange", () => {
	test("replaces only what the change names", () => {
		const saved = { sidebarSide: "right" as const, sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } };
		expect(applyPreferenceChange(saved, {})).toEqual({ preferences: saved, unreadable: [] });
		expect(applyPreferenceChange(saved, { sidebarSide: undefined })).toEqual({ preferences: saved, unreadable: [] });
		expect(applyPreferenceChange(saved, { sidebarSide: "left" })).toEqual({ preferences: { sidebarSide: "left", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } }, unreadable: [] });
	});

	test("keeps a part of the change it cannot read as it was, and names it", () => {
		const saved = { sidebarSide: "right" as const, sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } };
		expect(applyPreferenceChange(saved, { sidebarSide: "middle" })).toEqual({ preferences: saved, unreadable: ["sidebarSide"] });
		expect(applyPreferenceChange(saved, { sidebarSide: null })).toEqual({ preferences: saved, unreadable: ["sidebarSide"] });
		// Something that is not a change at all names nothing.
		expect(applyPreferenceChange(saved, null)).toEqual({ preferences: saved, unreadable: [] });
		expect(applyPreferenceChange(saved, "left")).toEqual({ preferences: saved, unreadable: [] });
	});

	test("the statuses that notify or play a sound are read in Settings order, and anything else is refused", () => {
		expect(readAlertStates(["crashed", "needs-you", "crashed"])).toEqual(["needs-you", "crashed"]);
		expect(readAlertStates([])).toEqual([]);
		expect(readAlertStates(["working"])).toBeUndefined();
		expect(readAlertStates("done")).toBeUndefined();
		expect(applyPreferenceChange(defaultPreferences(), { sounds: { ...defaultStateSounds(), done: { kind: "custom", path: "relative.wav" } } }).unreadable).toEqual(["sounds"]);
		// A change must name every state, so one that names only some cannot silence the rest.
		expect(applyPreferenceChange(defaultPreferences(), { sounds: { done: { kind: "system" } } }).unreadable).toEqual(["sounds"]);
	});

	test("every preference in the table is read, compared, and written", () => {
		const changed = { crews: { list: [{ name: "Duo", implementer: { agent: "Codex", effort: "high" } }], default: "Duo", repositories: { "/work/a": "Duo" } }, sidebarSide: "right" as const, sidePanelSide: "left" as const, sidePanelOrder: ["bots", "files"] as const, planLimitsPlace: "sidebar" as const, agentChipsPlace: "after-name" as const, planLimitsColors: { low: "#257744", high: "#ae7620" }, rememberDialogs: false, dialogFrames: { settings: { left: 40, top: 30, width: 900, height: null } }, showIgnoredFiles: false, focusAfterStartWork: false, copyOnSelect: false, copyOnSelectInFiles: true, recordTerminals: true, terminalCtrlCopyPaste: false, terminalProgramCopy: true, terminalFind: false, terminalGraphemes: false, changesTrialSections: true, changesGraph: false, changesReview: false, commitDetailsOnHover: false, showLineBlame: false, fileOpensIn: "tab" as const, showOrchestration: true, orchestrationPlace: "beside" as const, agentFollowUpsOff: ["codex" as const], crewAnswerers: "person" as const, agentSignInKinds: { opencode: "own" }, planHoldPercent: 15, orchestratorReservePercent: 20, reviewRounds: 2, speechToText: true, tags: [{ id: "work", name: "Mine", color: 3 as const }, { id: "tag-1", name: "Bots", color: 5 as const }], mergedName: "green" as const, worktreeColors: "edge" as const, editor: { command: "code", terminal: false }, agents: [{ name: "Aider", command: "aider --no-auto-commits" }], multiplexers: [{ name: "Byobu", command: "byobu new-session -A -s {session}" }], generateWith: "Aider", idleSleep: 30 as const, chops: [{ name: "Test", kind: "command" as const, text: "bun test", description: "", agent: null, repository: "/work/app", sound: null }], useChops: false, chopOrder: { "/work/app": { favorites: ["Test"], rest: ["Lint"] } }, fileChopSounds: { "/work/app": [{ name: "Lint", sound: { kind: "bundled" as const, name: "ping" as const } }] }, playChopSounds: false, shortcuts: { "run-chop": "Ctrl+Shift+Y" }, fetch: { background: false, intervalMinutes: 30 }, pull: { ask: false, skip: ["/work/app"] }, reviewDelete: { always: ["/work/app"] }, agentReviews: { timberReviews: false, publishWithoutAsking: true }, zoom: 1.6, reviewTextSize: 1.25, theme: { mode: "system" as const, light: "timber-light", dark: "nord" }, customThemes: [{ ...DEFAULT_LIGHT_THEME, id: "custom-mine", name: "Mine" }], terminal: { fontFamily: "JetBrainsMono Nerd Font", fontSize: 15, cursor: "bar" as const }, sessionNames: "issue" as const, statusNotifications: false, notifyStates: ["needs-you" as const], sounds: { "needs-you": { kind: "bundled" as const, name: "knock" as const }, done: { kind: "custom" as const, path: "/home/me/sounds/bell.ogg" }, error: null, crashed: { kind: "system" as const } }, dmabuf: "off" as const, compositing: false, keepSessions: false, timber: { kind: "file" as const, path: "/opt/timber/bin/timber" } };
		for (const key of Object.keys(PREFERENCE_PARTS) as (keyof typeof PREFERENCE_PARTS)[]) {
			expect(key in defaultPreferences()).toBe(true);
			expect(samePreferences(defaultPreferences(), { ...defaultPreferences(), [key]: changed[key] })).toBe(false);
			expect(readPreferences(writePreferences(changed))[key]).toEqual(changed[key]);
		}
	});

	test("never changes what it was given", () => {
		const saved = { sidebarSide: "left" as const, sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } };
		applyPreferenceChange(saved, { sidebarSide: "right" });
		expect(saved).toEqual({ sidebarSide: "left", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } });
	});

	test("samePreferences compares every preference", () => {
		expect(samePreferences({ sidebarSide: "left", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } }, { sidebarSide: "left", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } })).toBe(true);
		expect(samePreferences({ sidebarSide: "left", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } }, { sidebarSide: "right", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } })).toBe(false);
	});
});

describe("the switches turned on (issue 1223)", () => {
	const KEYS = ["terminalFind", "terminalCtrlCopyPaste", "terminalGraphemes", "rememberDialogs", "keepSessions"] as const;
	const off = Object.fromEntries(KEYS.map(key => [key, false]));
	const values = (preferences: ReturnType<typeof defaultPreferences> | undefined) => KEYS.map(key => preferences?.[key]);
	const file = (preferences: object) => JSON.stringify({ version: 1, repositories: [], preferences });

	test("are on in a new install", () => {
		expect(values(defaultPreferences())).toEqual(KEYS.map(() => true));
		expect(values(readPreferences(undefined))).toEqual(KEYS.map(() => true));
	});

	test("are on once for a settings file from before, which saved each as off, and the rest of it is kept", () => {
		const read = readPreferences({ ...off, sidebarSide: "right", copyOnSelect: false });
		expect(values(read)).toEqual(KEYS.map(() => true));
		expect([read.sidebarSide, read.copyOnSelect]).toEqual(["right", false]);
	});

	test("stay off once turned off, through the file", () => {
		const settings = parseSettings(file(off))!;
		for (const key of KEYS) {
			const saved = parseSettings(serializeSettings({ ...settings, preferences: { ...settings.preferences!, [key]: false } }))!;
			expect(values(saved.preferences)).toEqual(KEYS.map(each => each !== key));
		}
	});

	test("are written on, with the mark, by a save of anything else", () => {
		const written = JSON.parse(serializeSettings(parseSettings(file(off))!)) as { preferences: Record<string, unknown> };
		expect(written.preferences.turnedOn).toBe(1);
		expect(KEYS.map(key => written.preferences[key])).toEqual(KEYS.map(() => true));
	});

	test("are not turned on again by a mark that holds something odd", () => {
		for (const turnedOn of [0, false, null, "yes"]) expect(values(readPreferences({ ...off, turnedOn }))).toEqual(KEYS.map(() => false));
	});

	test("can be turned off by a change, which has no mark", () => {
		expect(values(applyPreferenceChange(defaultPreferences(), off).preferences)).toEqual(KEYS.map(() => false));
	});
});

describe("the preferences part of the settings file", () => {
	test("round-trips beside the repositories and the layout", () => {
		const settings = { repositories: [one], layout: { sidebarWidth: 300, collapsed: [], setupDismissed: [], baseChanges: [], issueLists: {}, issueMilestones: { "/work/x": { tracker: "github" as const, id: "16", name: "16 Notifications" } }, savedIssueFilters: { "/work/x": [{ id: "10174", name: "Needs My attention" }] }, issueFilters: { "/work/x": [{ id: "101", name: "To Do" }, { id: "104", name: "Needs my attention" }] }, issueViews: { "/work/x": "list" as const }, quickFilters: { "/work/x": { text: "header", label: null, blocked: true, people: [] } }, collapsedGroups: ["g-work"], openAgentLists: ["/work/one-worktrees/feature"], pinnedWorktrees: { "/work/one": ["/work/one-worktrees/feature"] }, sidebarFilters: { hideSnoozed: false, hidePrimary: true, onlyFromTimber: false, onlyDetached: true }, chopsOpen: true, chopsWidth: 400, sidePanel: "files" as const, diffLayout: "split" as const, foldedSections: { graph: true, stashes: false }, reviewLogins: { "/work/x": "octo-sam" }, recentFiles: [["/work/x", ["src/app.ts"]] as [string, string[]]] }, preferences: { sidebarSide: "right" as const, sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } } };
		const text = serializeSettings(settings);
		expect(JSON.parse(text)).toEqual({ version: 1, ...settings, preferences: { turnedOn: 1, ...settings.preferences } });
		expect(parseSettings(text)).toEqual(settings);
	});

	test("an older file without it stays valid, and stays without it when written again", () => {
		const settings = parseSettings(JSON.stringify({ version: 1, repositories: [one] }));
		expect(settings).toEqual({ repositories: [one] });
		expect(settings && "preferences" in settings).toBe(false);
		expect(JSON.parse(serializeSettings(settings!))).toEqual({ version: 1, repositories: [one] });
	});

	test("a damaged preferences part falls back to the defaults and never costs the repository list", () => {
		for (const preferences of [null, "right", 7, [], { sidebarSide: "top" }]) {
			expect(parseSettings(JSON.stringify({ version: 1, repositories: [one], preferences }))).toEqual({ repositories: [one], preferences: defaultPreferences() });
		}
	});
});

describe("the saved preferences in the main process", () => {
	let root: string;
	let primary: string;
	let settingsFile: string;
	let cases = 0;

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-preferences-")));
		primary = join(root, "sample");
		makeRepository(root, "sample");
	});

	beforeEach(() => {
		settingsFile = join(root, `config-${cases++}`, "timber-app", "settings.json");
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	const onDisk = () => JSON.parse(readFileSync(settingsFile, "utf8"));

	/** Stands in for Timber's list: every folder is its own primary checkout. Git still says, for real, what a folder is. */
	const reader: RepositoryReader = {
		find: async folder => ({ outcome: "read", repository: { path: folder, name: basename(folder), available: true, failure: null, setup: "unknown", fallbackBase: null, worktrees: [] } }),
		reload: async path => ({ path, name: basename(path), available: true, failure: null, setup: "unknown", fallbackBase: null, worktrees: [] }),
	};

	/** What the main process sets up: one holder of the file, shared by everything that saves a part of it. */
	function appOn(file = settingsFile) {
		const settings = createSettingsHolder(file, () => {});
		return {
			preferences: createSavedPreferences(settings),
			layout: createSavedLayout(settings),
			repositories: createRepositoryList({ settingsFile: file, settings, pickFolder: async () => null, reader, environment: {}, warn: () => {} }),
		};
	}

	test("are the defaults when nothing was saved, and reading them writes nothing", async () => {
		expect(await appOn().preferences.load()).toEqual(defaultPreferences());
		expect(() => readFileSync(settingsFile)).toThrow();
	});

	test("are still there after a restart", async () => {
		const first = appOn();
		expect(await first.preferences.save({ sidebarSide: "right" })).toEqual({ outcome: "saved", preferences: { sidebarSide: "right", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } } });
		expect(onDisk()).toEqual({ version: 1, repositories: [], preferences: { turnedOn: 1, sidebarSide: "right", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } } });
		// A new holder on the same file is what a restarted app has.
		expect(await appOn().preferences.load()).toEqual({ sidebarSide: "right", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } });
	});

	test("show ignored files from a file saved before the setting, and keep it off across a restart", async () => {
		mkdirSync(dirname(settingsFile), { recursive: true });
		// What an app from before issue 390 saved: preferences, without showIgnoredFiles.
		writeFileSync(settingsFile, JSON.stringify({ version: 1, repositories: [], preferences: { sidebarSide: "right", zoom: 1 } }));
		expect((await appOn().preferences.load()).showIgnoredFiles).toBe(true);
		expect(await appOn().preferences.save({ showIgnoredFiles: false })).toMatchObject({ outcome: "saved", preferences: { showIgnoredFiles: false, sidebarSide: "right" } });
		expect(onDisk().preferences.showIgnoredFiles).toBe(false);
		// A new holder on the same file is what a restarted app has.
		expect((await appOn().preferences.load()).showIgnoredFiles).toBe(false);
	});

	test("keep every shortcut as set across a restart, and refuse one that clashes without saving any of it", async () => {
		const moved = { palette: "Ctrl+Shift+Q", "next-waiting": "Ctrl+Shift+P", "session-chips": "Ctrl+Shift+A", "files-panel": "Ctrl+Shift+X" };
		expect(await appOn().preferences.save({ shortcuts: moved })).toMatchObject({ outcome: "saved", preferences: { shortcuts: moved } });
		expect(onDisk().preferences.shortcuts).toEqual(moved);
		// A new holder on the same file is what a restarted app has.
		expect((await appOn().preferences.load()).shortcuts).toEqual(moved);
		const before = readFileSync(settingsFile, "utf8");
		// The changes' key on the palette's as set, then on the terminal's copy: both refused, the file untouched.
		expect(await appOn().preferences.save({ shortcuts: { ...moved, "changes-panel": "Ctrl+Shift+Q" } })).toEqual({ outcome: "failed", message: "Nothing was saved, because these settings could not be read: shortcuts." });
		expect(await appOn().preferences.save({ shortcuts: { "changes-panel": "Ctrl+Shift+C" } })).toMatchObject({ outcome: "failed" });
		expect(readFileSync(settingsFile, "utf8")).toBe(before);
		// Reset to the defaults, a default saved as nothing.
		expect(await appOn().preferences.save({ shortcuts: { palette: "Ctrl+Shift+P" } })).toMatchObject({ outcome: "saved", preferences: { shortcuts: {} } });
		expect((await appOn().preferences.load()).shortcuts).toEqual({});
	});

	test("keep Ctrl and a letter or a digit as set across a restart, refuse a kept one, and read a file saved before as it was", async () => {
		const moved = { palette: "Ctrl+R", "files-panel": "Ctrl+5", "run-chop": "Ctrl+Shift+2" };
		expect(await appOn().preferences.save({ shortcuts: moved })).toMatchObject({ outcome: "saved", preferences: { shortcuts: moved } });
		expect(onDisk().preferences.shortcuts).toEqual(moved);
		expect((await appOn().preferences.load()).shortcuts).toEqual(moved);
		const before = readFileSync(settingsFile, "utf8");
		for (const refused of ["Ctrl+C", "Ctrl+Z", "Ctrl+S", "Ctrl+0", "Ctrl+Alt+T", "Ctrl+/"]) {
			expect(await appOn().preferences.save({ shortcuts: { ...moved, "changes-panel": refused } })).toMatchObject({ outcome: "failed" });
		}
		expect(readFileSync(settingsFile, "utf8")).toBe(before);
		// A file written before chords without Shift, with Ctrl+Shift and a letter, reads the same.
		const old = { palette: "Ctrl+Shift+Q", "chops-panel": "Ctrl+Shift+L" };
		writeFileSync(settingsFile, JSON.stringify({ ...JSON.parse(before), preferences: { ...JSON.parse(before).preferences, shortcuts: old } }));
		expect((await appOn().preferences.load()).shortcuts).toEqual(old);
	});

	test("check what the interface sent, and refuse a change they cannot read without saving any of it", async () => {
		const { preferences } = appOn();
		await preferences.save({ sidebarSide: "right" });
		const before = readFileSync(settingsFile, "utf8");
		const result = await preferences.save({ sidebarSide: "top" as "left" });
		expect(result).toEqual({ outcome: "failed", message: "Nothing was saved, because these settings could not be read: sidebarSide." });
		expect(readFileSync(settingsFile, "utf8")).toBe(before);
		expect(await preferences.load()).toEqual({ sidebarSide: "right", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } });
	});

	test("saving them and changing the layout and the repository list never lose each other's part", async () => {
		const { preferences, layout, repositories } = appOn();
		// All asked for at once, as a person who saves a setting while a repository is being added.
		const results = await Promise.all([
			repositories.addFolder(primary),
			preferences.save({ sidebarSide: "right" }),
			layout.save({ sidebarWidth: 330, collapsed: [primary], setupDismissed: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false }, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [] }),
		]);
		expect(results.map(result => result.outcome)).toEqual(["added", "saved", "saved"]);
		expect(onDisk()).toEqual({
			version: 1,
			repositories: [{ path: primary, commonDir: join(primary, ".git") }],
			layout: { sidebarWidth: 330, collapsed: [primary], setupDismissed: [], baseChanges: [], issueLists: {} },
			preferences: { turnedOn: 1, sidebarSide: "right", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } },
		});
		expect(readdirSync(join(settingsFile, ".."))).toEqual(["settings.json"]);
		// Saving the preferences changed nothing in the repository.
		expect(git(primary, "status", "--porcelain")).toBe("");
	});

	test("a save that cannot be written is an answer, and the next start reads what was saved before", async () => {
		const first = appOn();
		await first.preferences.save({ sidebarSide: "left" });
		const folder = join(settingsFile, "..");
		chmodSync(folder, 0o500);
		try {
			const result = await first.preferences.save({ sidebarSide: "right" });
			// A user who can write anywhere, such as root, gets a save that works.
			if (result.outcome === "failed") {
				expect(result.message).toContain(settingsFile);
				expect(await first.preferences.load()).toEqual({ sidebarSide: "left", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } });
				expect(await appOn().preferences.load()).toEqual({ sidebarSide: "left", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } });
			}
		} finally {
			chmodSync(folder, 0o700);
		}
	});

	test("an older settings file keeps its repositories when the preferences are first saved", async () => {
		mkdirSync(join(settingsFile, ".."), { recursive: true });
		const saved = { path: primary, commonDir: join(primary, ".git") };
		writeFileSync(settingsFile, JSON.stringify({ version: 1, repositories: [saved] }));
		const { preferences } = appOn();
		expect(await preferences.load()).toEqual(defaultPreferences());
		await preferences.save({ sidebarSide: "right" });
		expect(onDisk()).toEqual({ version: 1, repositories: [saved], preferences: { turnedOn: 1, sidebarSide: "right", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: null, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } } });
	});

	test("turning chops off keeps the saved chops, and turning them on again brings them back after a restart", async () => {
		const chop = { name: "Test", kind: "command" as const, text: "bun test", description: "", agent: null, repository: null, sound: null };
		const first = appOn();
		await first.preferences.save({ chops: [chop] });
		const off = await first.preferences.save({ useChops: false });
		expect(off.outcome === "saved" && off.preferences.useChops).toBe(false);
		expect(onDisk().preferences.chops).toEqual([{ name: "Test", kind: "command", text: "bun test" }]);
		expect(onDisk().preferences.useChops).toBe(false);
		const restarted = appOn();
		expect(await restarted.preferences.load()).toMatchObject({ useChops: false, chops: [chop] });
		await restarted.preferences.save({ useChops: true });
		expect(await appOn().preferences.load()).toMatchObject({ useChops: true, chops: [chop] });
	});
});

describe("a sound for each state", () => {
	const bell = { kind: "custom" as const, path: "/home/me/sounds/bell.ogg" };
	const chime = { kind: "bundled" as const, name: "chime" as const };

	test("settings from before each state had its own sound carry over and sound the same", () => {
		// The ticked states play the one sound they all played; the rest stay quiet.
		expect(readPreferences({ soundStates: ["done", "crashed"], sound: bell }).sounds).toEqual({ "needs-you": null, done: bell, error: null, crashed: bell });
		expect(readPreferences({ soundStates: ["needs-you"], sound: { kind: "system" } }).sounds).toEqual({ "needs-you": { kind: "system" }, done: null, error: null, crashed: null });
		// No sound was saved: the chime, as it was read then.
		expect(readPreferences({ soundStates: ["error"] }).sounds).toEqual({ "needs-you": null, done: null, error: chime, crashed: null });
		// A sound that could not be read was the chime too.
		expect(readPreferences({ soundStates: ["error"], sound: { kind: "custom", path: "relative.wav" } }).sounds.error).toEqual(chime);
		// A sound with no states ticked, or a list that could not be read, played nothing.
		expect(readPreferences({ sound: bell }).sounds).toEqual(defaultStateSounds());
		expect(readPreferences({ soundStates: ["done", "later"], sound: bell }).sounds).toEqual(defaultStateSounds());
		expect(readPreferences({ soundStates: [], sound: bell }).sounds).toEqual(defaultStateSounds());
	});

	test("the old parts are not written again, and saved sounds win over them", () => {
		const carried = readPreferences({ soundStates: ["done"], sound: bell });
		const written = writePreferences(carried);
		expect(Object.hasOwn(written, "soundStates")).toBe(false);
		expect(Object.hasOwn(written, "sound")).toBe(false);
		expect(readPreferences(written).sounds).toEqual(carried.sounds);
		const sounds = { "needs-you": chime, done: null, error: null, crashed: null };
		expect(readPreferences({ sounds, soundStates: ["done"], sound: bell }).sounds).toEqual(sounds);
		// Saved sounds that cannot be read whole are salvaged, never taken from the old parts.
		expect(readPreferences({ sounds: { done: bell }, soundStates: ["crashed"], sound: bell }).sounds).toEqual({ "needs-you": null, done: bell, error: null, crashed: null });
		// Saved sounds that cannot be read or salvaged at all leave the old parts to say what played.
		expect(readPreferences({ sounds: "loud", soundStates: ["done"], sound: bell }).sounds).toEqual({ "needs-you": null, done: bell, error: null, crashed: null });
		expect(readPreferences({ sounds: null, soundStates: ["done"], sound: bell }).sounds.done).toEqual(bell);
		// Only the file is carried over: a change from the window naming the old parts changes nothing.
		expect(applyPreferenceChange(defaultPreferences(), { soundStates: ["done"], sound: bell })).toEqual({ preferences: defaultPreferences(), unreadable: [] });
	});

	test("a saved entry that cannot be read plays the chime, and a missing one plays nothing", () => {
		expect(readPreferences({ sounds: { "needs-you": { kind: "bundled", name: "gong" }, done: bell, error: null } }).sounds).toEqual({ "needs-you": chime, done: bell, error: null, crashed: null });
		expect(readPreferences({ sounds: "loud" }).sounds).toEqual(defaultStateSounds());
		expect(readPreferences({ sounds: { ...defaultStateSounds(), done: bell, later: chime } }).sounds).toEqual({ "needs-you": null, done: bell, error: null, crashed: null });
	});
});

describe("the Keep sessions running preference", () => {
	test("is on by default, and only a true or false is read", () => {
		expect(defaultPreferences().keepSessions).toBe(true);
		expect(readPreferences({ turnedOn: 1, keepSessions: false }).keepSessions).toBe(false);
		expect(readPreferences({ turnedOn: 1, keepSessions: "yes" }).keepSessions).toBe(true);
		expect(applyPreferenceChange(defaultPreferences(), { keepSessions: "on" }).unreadable).toEqual(["keepSessions"]);
		expect(writePreferences({ ...defaultPreferences(), keepSessions: false }).keepSessions).toBe(false);
		expect(samePreferences(defaultPreferences(), { ...defaultPreferences(), keepSessions: false })).toBe(false);
	});
});
