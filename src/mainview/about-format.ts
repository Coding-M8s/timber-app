import type { TimberSource } from "../shared/model";
import { UNSUPPORTED_REVIEW_MESSAGE } from "../shared/review-artifact";
import { TIMBER_OVERRIDE_VARIABLE } from "../shared/timber-version";
import type { TimberState } from "./store/state";

/** Where the Timber in use came from, as About says it. */
export const TIMBER_SOURCE_LABELS: Record<TimberSource, string> = {
	bundled: "Bundled with the app",
	setting: "Chosen in Settings",
	path: "Found on PATH",
	override: `From ${TIMBER_OVERRIDE_VARIABLE}`,
};

/** One line of About: what is described, its value, and a quieter note under it. */
export interface AboutRow {
	label: string;
	value: string;
	/** Shown in the monospace face, as versions and paths are. */
	mono: boolean;
	note: string | null;
}

/** The Timber in use, as About tells it: the version when one answered, where it came from, and otherwise why there is none. */
function timberRow(timber: TimberState): AboutRow {
	const label = "Timber";
	if (timber === null) return { label, value: "Looking for Timber", mono: false, note: null };
	if (!timber.known) return { label, value: "Could not look for Timber", mono: false, note: timber.message };
	const status = timber.status;
	const from = TIMBER_SOURCE_LABELS[status.source];
	if (status.state === "ready") return { label, value: status.version, mono: true, note: `${from}: ${status.path}` };
	if (status.state === "too-old") {
		return { label, value: status.found, mono: true, note: `Too old: the app needs ${status.required} or newer. ${from}: ${status.path}` };
	}
	if (status.path === null) return { label, value: "Not installed", mono: false, note: null };
	return { label, value: "Did not answer", mono: false, note: `${from}: ${status.path}` };
}

/** What About lists: the app's own version, then the Timber in use, and a row when that Timber has no `__app-review`, so the Review tab cannot show. */
export function aboutRows(appVersion: string | null, timber: TimberState, reviewUnsupported = false): AboutRow[] {
	return [
		appVersion === null
			? { label: "Timber app", value: "Version not known", mono: false, note: null }
			: { label: "Timber app", value: appVersion, mono: true, note: null },
		timberRow(timber),
		...(reviewUnsupported ? [{ label: "Reviews", value: "Not available", mono: false, note: UNSUPPORTED_REVIEW_MESSAGE }] : []),
	];
}

/** One license in About: what it covers, and what it says. */
export interface AboutLicense {
	name: string;
	text: string;
}

/** The licenses of what the app bundles, a card each in About. The full texts are in the licenses folder. */
export const ABOUT_LICENSES: readonly AboutLicense[] = [
	{
		name: "Fonts",
		text: "The app is set in Geist and Geist Mono, copyright Vercel in collaboration with basement.studio, used under the SIL Open Font License 1.1. Both typefaces are built in, so nothing is fetched from the network.",
	},
	{
		name: "Themes",
		text: "The Catppuccin, Gruvbox, Nord, and Solarized themes use those palettes' colors under the MIT License, copyright their authors.",
	},
	{
		name: "Logo",
		text: "The Timber logo is copyright Coding-M8s, all rights reserved. The license of the app's code does not cover it.",
	},
	{
		name: "Sounds",
		text: "The recorded sounds are other people's recordings, each under its own license, which the license of the app's code does not cover. Where each one came from, and its license, are in the licenses folder.",
	},
	{
		name: "Bundled Timber",
		text: "The Timber that comes with the app is copyright Coding-M8s, under the MIT License with the Commons Clause condition. The libraries built into it keep their own licenses, listed in its third-party notices.",
	},
	{
		name: "Speech engine",
		text: "Speech to text runs on sherpa-onnx, under the Apache License 2.0, with ONNX Runtime, copyright Microsoft, under the MIT License. The libraries built into them keep their own licenses.",
	},
	{
		name: "Speech model",
		text: "Parakeet TDT 0.6b v3 is by NVIDIA, under CC-BY-4.0, converted to int8 ONNX by the sherpa-onnx project. It does not come with the app: it is downloaded only when you ask for it in Settings, Speech.",
	},
];

/** Under the Licenses heading in About. */
export const ABOUT_LICENSES_TEXT = "The full texts are in the licenses folder inside the installed app, and Timber's beside it in the timber folder.";

/** Under About's title. */
export const ABOUT_DESCRIPTION = "The app's version, the Timber in use, updates, where the app keeps its keys, the licenses of what the app bundles, and uninstalling. Nothing here is saved.";
