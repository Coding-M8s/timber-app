import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STALL_MILLISECONDS, type SpeechModelStoreOptions, createSpeechModelStore, speechFolder } from "../src/bun/speech-model";
import { SPEECH_MODEL } from "../src/shared/speech";

const FILES: Record<string, string> = { "tokens.txt": "a b c", "encoder.int8.onnx": "the large one" };
const sha256 = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
const MODEL = { ...SPEECH_MODEL, id: "tiny", url: "https://models.test/tiny", files: Object.entries(FILES).map(([name, text]) => ({ name, bytes: text.length, sha256: sha256(text) })) };
const TOTAL = 18;

let folder: string;
beforeEach(() => {
	folder = join(mkdtempSync(join(tmpdir(), "timber-speech-")), "speech");
});
afterEach(() => rmSync(join(folder, ".."), { recursive: true, force: true }));

/** A store whose downloads answer `served`, by file name, in two parts each. */
function store(served: Record<string, string> = FILES, options: Partial<SpeechModelStoreOptions> = {}) {
	const asked: string[] = [];
	const made = createSpeechModelStore({
		folder, model: MODEL,
		fetcher: async url => {
			const name = url.slice(`${MODEL.url}/`.length);
			asked.push(name);
			const text = served[name];
			if (text === undefined) return new Response("gone", { status: 503 });
			return new Response(new ReadableStream({
				start(controller) {
					controller.enqueue(Buffer.from(text.slice(0, 2)));
					controller.enqueue(Buffer.from(text.slice(2)));
					controller.close();
				},
			}));
		},
		...options,
	});
	const download = (signal = new AbortController().signal, onProgress: (received: number) => void = () => {}) => made.download(signal, onProgress);
	return { store: made, asked, download, names: () => existsSync(made.path) ? readdirSync(made.path).sort() : [] };
}

describe("the speech model's download", () => {
	test("keeps each file under its name once its size and checksum are the known ones", async () => {
		const { store: model, download, names } = store();
		const progress: number[] = [];
		expect(await model.present()).toBe(false);
		await download(undefined, received => void progress.push(received));
		expect(names()).toEqual(["encoder.int8.onnx", "tokens.txt"]);
		expect(readFileSync(join(model.path, "encoder.int8.onnx"), "utf8")).toBe("the large one");
		expect(await model.present()).toBe(true);
		expect(progress.at(-1)).toBe(TOTAL);
		expect(progress).toEqual([...progress].sort((one, other) => one - other));
	});

	test.each([
		["another file of the same size", "the wrong one", "does not match its known checksum"],
		["a file that ended early", "the lar", "ended after 7 of 13 bytes"],
		["a file that goes on too long", "the large one and more", "is larger than the known file"],
		["an answer that is no file", undefined, "models.test answered HTTP 503"],
	])("%s is never kept, and the next try gets only what is missing", async (_what, text, reason) => {
		const { download, names } = store({ "tokens.txt": FILES["tokens.txt"]!, ...(text === undefined ? {} : { "encoder.int8.onnx": text }) });
		await expect(download()).rejects.toThrow(reason);
		expect(names()).toEqual(["tokens.txt"]);
		const again = store();
		expect(await again.store.present()).toBe(false);
		await again.download();
		expect(again.asked).toEqual(["encoder.int8.onnx"]);
		expect(await again.store.present()).toBe(true);
	});

	test("cancelled in the middle of a file leaves nothing of it", async () => {
		const controller = new AbortController();
		const { download, names } = store(FILES, {
			fetcher: async (_url, { signal }) => new Response(new ReadableStream({
				start(stream) {
					stream.enqueue(Buffer.from("a "));
					signal.addEventListener("abort", () => stream.error(signal.reason), { once: true });
				},
			})),
		});
		await expect(download(controller.signal, () => controller.abort())).rejects.toThrow();
		expect(names()).toEqual([]);
	});

	test("with no data for a minute is given up, with that reason", async () => {
		let giveUp: () => void = () => {};
		const { download, names } = store(FILES, {
			after(milliseconds, run) {
				expect(milliseconds).toBe(STALL_MILLISECONDS);
				giveUp = run;
				return () => {};
			},
			fetcher: (_url, { signal }) => new Promise((_, reject) => {
				signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
				giveUp();
			}),
		});
		await expect(download()).rejects.toThrow("No data came for a minute.");
		expect(names()).toEqual([]);
	});

	test("deletes a part an app that went away left, and not one another copy still writes", async () => {
		const { store: model, download, names } = store();
		mkdirSync(model.path, { recursive: true });
		for (const name of ["old", "new"]) writeFileSync(join(model.path, `encoder.int8.onnx.${name}.partial`), "half");
		const anHourAgo = new Date(Date.now() - 3_600_000);
		utimesSync(join(model.path, "encoder.int8.onnx.old.partial"), anHourAgo, anHourAgo);
		// As at the app's start, and before a download.
		await model.sweep();
		expect(names()).toEqual(["encoder.int8.onnx.new.partial"]);
		await download();
		expect(names()).toEqual(["encoder.int8.onnx", "encoder.int8.onnx.new.partial", "tokens.txt"]);
	});

	test("looks for old parts without making the folder", async () => {
		await store().store.sweep();
		expect(existsSync(folder)).toBe(false);
	});
});

test("a check deletes only a file that is not the known one", async () => {
	const { store: model, download, names } = store();
	await download();
	writeFileSync(join(model.path, "encoder.int8.onnx"), "the wrong one");
	expect(await model.present()).toBe(true);
	await model.check();
	expect(names()).toEqual(["tokens.txt"]);
	expect(await model.present()).toBe(false);
});

test("removing the model removes its whole folder, and nothing beside it", async () => {
	const { store: model, download } = store();
	writeFileSync(join(folder, "..", "settings.json"), "{}");
	await download();
	await model.remove();
	expect(readdirSync(join(folder, ".."))).toEqual(["settings.json"]);
	await model.remove();
});

test("the folder is beside the settings, and on Windows in the local application data", () => {
	const settings = join("config", "timber-app", "settings.json");
	expect(speechFolder(settings, {}, "linux")).toBe(join("config", "timber-app", "speech"));
	expect(speechFolder(settings, { LOCALAPPDATA: "local" }, "win32")).toBe(join("local", "timber-app", "speech"));
	expect(speechFolder(settings, {}, "win32")).toBe(join("config", "timber-app", "speech"));
});
