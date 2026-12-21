import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SpeechSectionView } from "../src/mainview/components/settings/SpeechSection";
import { createMockEngine } from "../src/mainview/engine/mock";
import { SPEECH_TEXT } from "../src/mainview/speech-format";
import { createAppStore } from "../src/mainview/store/store";
import type { SpeechStatus } from "../src/shared/speech";

const view = (status: SpeechStatus, on = true) => renderToStaticMarkup(
	<SpeechSectionView on={on} status={status} save={{ state: "idle" }} onSwitch={() => {}} onModel={() => {}} />,
);
const buttons = (markup: string) => [...markup.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(match => match[1]);

describe("the Speech section of Settings", () => {
	test("has the switch, and the model's size and license before anything is downloaded", () => {
		const markup = view({ kind: "off", model: false }, false);
		expect(markup).toContain(SPEECH_TEXT.label);
		expect(markup).not.toContain("checked=\"\"");
		expect(markup).toContain("672 MB to download, license CC-BY-4.0");
		expect(markup).toContain("by NVIDIA");
		expect(buttons(markup)).toEqual([]);
		expect(buttons(view({ kind: "model-missing" }))).toEqual([SPEECH_TEXT.download]);
	});

	test("shows how far the download is, and Cancel", () => {
		const markup = view({ kind: "downloading", received: 420, total: 1000 });
		expect(markup).toContain("role=\"progressbar\"");
		expect(markup).toContain("aria-valuenow=\"42\"");
		expect(markup).toContain("width:42%");
		expect(buttons(markup)).toEqual([SPEECH_TEXT.cancel]);
	});

	test("shows why it failed, as an error, and Try again", () => {
		const markup = view({ kind: "failed", stage: "download", message: "No network.", model: false });
		expect(markup).toMatch(/class="field-hint error"[^>]*>No network\.</);
		expect(buttons(markup)).toEqual([SPEECH_TEXT.again]);
	});
});

describe("the store's speech state", () => {
	async function started() {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		await store.start();
		/** Waits for the state to become this kind. */
		const becomes = (kind: SpeechStatus["kind"]) => new Promise<SpeechStatus>(resolve => {
			const look = () => {
				if (store.getState().speech.kind !== kind) return false;
				resolve(store.getState().speech);
				return true;
			};
			if (look()) return;
			const stop = store.subscribe(() => void (look() && stop()));
		});
		return { engine, store, becomes };
	}

	test("is off at first, and follows the switch, the download, and the removal", async () => {
		const { engine, store, becomes } = await started();
		expect(store.getState().speech).toEqual({ kind: "off", model: false });
		await store.savePreferences({ speechToText: true });
		await becomes("model-missing");
		engine.endSpeechDownloads("holds");
		await store.changeSpeechModel("download");
		await becomes("downloading");
		await store.changeSpeechModel("cancel");
		await becomes("model-missing");
		engine.endSpeechDownloads("whole");
		await store.changeSpeechModel("download");
		await becomes("ready");
		await store.changeSpeechModel("remove");
		await becomes("model-missing");
	});

	test("says so when the engine does not answer", async () => {
		const { engine, store } = await started();
		engine.removeSpeechModel = async () => { throw new Error("The folder is in use."); };
		await store.changeSpeechModel("remove");
		expect(JSON.stringify(store.getState())).toContain("The speech model was not removed: The folder is in use.");
	});
});
