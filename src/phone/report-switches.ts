import type { PhoneAppearance } from "./appearance";
import { readDictationSettings } from "./dictation";
import { readKeyRow } from "./key-row";
import type { PhonePlatform } from "./platform";
import type { PushRow } from "./push-state";
import { readSwitch, writeSwitch } from "./terminal-switches";
import type { WorktreeColors } from "./worktree-colors";

/** What the page holds in memory of its switches and looks; the rest is read from the phone's own stores. */
export interface ShownSwitches {
	orchestration: boolean;
	colors: WorktreeColors;
	appearance: PhoneAppearance;
	/** The "Notify this phone" row, where there is one. */
	notify: PushRow | undefined;
	reportButton: boolean;
}

/** The phone's switches and looks, by name, for a problem report (issue 1188). */
export function reportSwitches(platform: Pick<PhonePlatform, "keyRow" | "fitWidth" | "tapCursor" | "answers" | "dictation" | "settingsEverywhere" | "planLimitsButton">, shown: ShownSwitches): [string, string][] {
	const { notify } = shown;
	const kept = (store: { get(): string | null }) => writeSwitch(readSwitch(store.get()));
	return [
		["Orchestration", writeSwitch(shown.orchestration)],
		["Notify this phone", notify === undefined ? "none" : notify.kind === "switch" ? writeSwitch(notify.on) : "not available"],
		["Theme", shown.appearance],
		["Worktree colors", shown.colors],
		["Key row arranged", writeSwitch(readKeyRow(platform.keyRow.get()).on)],
		["Fit terminals to this phone", kept(platform.fitWidth)],
		["Tap to move the cursor", kept(platform.tapCursor)],
		["Answer buttons", kept(platform.answers)],
		["Dictate through the desktop", writeSwitch(readDictationSettings(platform.dictation.settings.get()).throughDesktop === true)],
		["Report button", writeSwitch(shown.reportButton)],
		["Settings on every screen", kept(platform.settingsEverywhere)],
		["Plan limits on every screen", kept(platform.planLimitsButton)],
	];
}
