import { SPEECH_MODEL, type SpeechStatus, downloadPercent, modelBytes } from "../shared/speech";

/** The words of Settings, Speech (issue 922). Pure, so they are tested without a window. */

/** What the section can do with the model. */
export type SpeechModelAction = "download" | "cancel" | "remove";

/** A size as people read it, in megabytes of a million bytes, as download pages count them. */
const megabytes = (bytes: number): string => `${Math.round(bytes / 1_000_000)} MB`;

export const SPEECH_MODEL_SIZE = megabytes(modelBytes(SPEECH_MODEL));

export const SPEECH_TEXT = {
	description: "Turns a recorded clip into words on this computer.",
	group: "Speech to text",
	groupDescription: "The audio stays on this computer. It is never sent to an online service, kept, or logged, and neither are the words.",
	label: "Turn speech into text",
	hint: "Off at first. It needs a speech model, which is downloaded only when you press Download below. A phone paired with this computer can dictate with it, once that is turned on in the phone's own Settings.",
	modelGroup: "Speech model",
	model: `${SPEECH_MODEL.name}, by ${SPEECH_MODEL.maker}`,
	modelNote: `${SPEECH_MODEL_SIZE} to download, license ${SPEECH_MODEL.license}, ${SPEECH_MODEL.languages}. While it works it takes 1 to 2 GB of memory.`,
	download: "Download the model",
	again: "Try again",
	cancel: "Cancel the download",
	remove: "Remove the model",
	progress: "Speech model download",
} as const;

/** What the toast says before the reason when the engine did not answer. */
export const SPEECH_ACTION_FAILED: Readonly<Record<SpeechModelAction, string>> = {
	download: "The speech model was not downloaded",
	cancel: "The download was not cancelled",
	remove: "The speech model was not removed",
};

/** How the model stands, in one line. */
export function speechStatusText(status: SpeechStatus): string {
	switch (status.kind) {
		case "off": return status.model ? "Off. The model is downloaded." : "Off. Turn it on to download the model.";
		case "model-missing": return "Not downloaded yet.";
		case "downloading": return `Downloading: ${megabytes(status.received)} of ${megabytes(status.total)} (${downloadPercent(status.received, status.total)}%).`;
		case "ready": return "Ready. Clips can be turned into words.";
		case "failed": return status.message;
	}
}

/** Whether the model is on disk, so it can be removed. */
function hasModel(status: SpeechStatus): boolean {
	return status.kind === "ready" || ((status.kind === "off" || status.kind === "failed") && status.model);
}

/** The buttons under the status, in order. */
export function speechActions(status: SpeechStatus): { what: SpeechModelAction; label: string }[] {
	const actions: { what: SpeechModelAction; label: string }[] = [];
	if (status.kind === "model-missing") actions.push({ what: "download", label: SPEECH_TEXT.download });
	if (status.kind === "failed" && status.stage !== "engine-missing") actions.push({ what: "download", label: SPEECH_TEXT.again });
	if (status.kind === "downloading") actions.push({ what: "cancel", label: SPEECH_TEXT.cancel });
	if (hasModel(status)) actions.push({ what: "remove", label: SPEECH_TEXT.remove });
	return actions;
}
