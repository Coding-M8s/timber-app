import { describe, expect, spyOn, test } from "bun:test";
import type { SpeechStatus } from "../src/shared/speech";
import { type SpeechEngine, type SpeechModelStore, SpeechNotLoadedError, TRANSCRIBE_LIMIT_MILLISECONDS, createSpeechService } from "../src/shared/speech-service";

const CLIP = Buffer.alloc(32_000).toString("base64");

const untilAborted = (signal: AbortSignal) => new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new Error("stopped")), { once: true }));

/** The service over parts a test steers. Time passes only when `pass` says so. */
function setup(parts: { on?: boolean; present?: boolean; model?: Partial<SpeechModelStore>; engine?: Partial<SpeechEngine> } = {}) {
	const at = { on: parts.on ?? true, present: parts.present ?? true, stops: 0 };
	const told: SpeechStatus[] = [];
	const timers = new Set<{ milliseconds: number; run: () => void }>();
	const service = createSpeechService({
		enabled: async () => at.on,
		tell: status => void told.push(status),
		model: { bytes: 1000, present: async () => at.present, download: async () => void (at.present = true), check: async () => {}, remove: async () => void (at.present = false), ...parts.model },
		engine: { problem: () => null, transcribe: async () => "words", stop: async () => void (at.stops += 1), ...parts.engine },
		after(milliseconds, run) {
			const timer = { milliseconds, run };
			timers.add(timer);
			return () => void timers.delete(timer);
		},
	});
	const pass = (milliseconds: number) => {
		for (const timer of [...timers]) if (timer.milliseconds <= milliseconds) timer.run();
	};
	/** Lets what was started and not waited for finish. */
	const settle = () => new Promise<void>(resolve => setImmediate(resolve));
	return { service, at, told, timers, pass, settle, clip: (id = "one", audio = CLIP) => service.transcribe({ id, audio }) };
}

describe("a clip", () => {
	test("that takes too long is stopped with a reason, and its time limit goes with it", async () => {
		const { clip, pass, settle, timers, service } = setup({ engine: { transcribe: (_audio, signal) => untilAborted(signal) } });
		const asked = clip();
		await settle();
		pass(TRANSCRIBE_LIMIT_MILLISECONDS);
		expect(await asked).toEqual({ outcome: "failed", message: "Turning the clip into words took longer than 90 seconds, so it was stopped." });
		expect(timers.size).toBe(0);
		expect(await service.status()).toEqual({ kind: "ready" });
	});

	test("cancelled before the engine heard of it never reaches the engine", async () => {
		let asked = 0;
		const { clip, service } = setup({ engine: { transcribe: async () => { asked += 1; return "words"; } } });
		const answer = clip();
		service.cancel("one");
		expect(await answer).toEqual({ outcome: "cancelled" });
		expect(asked).toBe(0);
	});

	test("too short for a word answers none, without the engine", async () => {
		const { clip } = setup({ engine: { transcribe: async () => { throw new Error("asked"); } } });
		expect(await clip("one", Buffer.alloc(3198).toString("base64"))).toEqual({ outcome: "words", text: "" });
	});

	test("on a machine with no engine fails with that reason, and no download starts", async () => {
		const { clip, service } = setup({ present: false, engine: { problem: () => "No engine here." } });
		expect(await clip()).toEqual({ outcome: "failed", message: "No engine here." });
		expect(await service.download()).toEqual({ kind: "failed", stage: "engine-missing", message: "No engine here.", model: false });
	});

	test("ends when the app quits, and the engine with it", async () => {
		const { clip, service, settle, at } = setup({ engine: { transcribe: (_audio, signal) => untilAborted(signal) } });
		const asked = clip();
		await settle();
		service.stop();
		expect(await asked).toEqual({ outcome: "failed", message: "Timber is quitting." });
		expect(at.stops).toBe(1);
	});

	test("neither its audio nor its words are logged or told", async () => {
		const loud = (["log", "info", "warn", "error", "debug"] as const).map(name => spyOn(console, name).mockImplementation(() => {}));
		try {
			let fail = false;
			const { clip, told, settle } = setup({ engine: { transcribe: async () => { if (fail) throw new SpeechNotLoadedError("It stopped."); return "secret words"; } } });
			expect(await clip()).toEqual({ outcome: "words", text: "secret words" });
			fail = true;
			await clip();
			await settle();
			expect(told.length).toBeGreaterThan(0);
			expect(JSON.stringify(told)).not.toContain("secret");
			for (const spy of loud) expect(spy).not.toHaveBeenCalled();
		} finally {
			for (const spy of loud) spy.mockRestore();
		}
	});
});

describe("a model that does not load", () => {
	test("shows as failed, and the next clip tries again and puts it right", async () => {
		let broken = true;
		const { clip, service, told, settle } = setup({ engine: { transcribe: async () => { if (broken) throw new SpeechNotLoadedError("It stopped."); return "words"; } } });
		const message = "The speech engine failed: It stopped.";
		expect(await clip()).toEqual({ outcome: "failed", message });
		expect(await service.status()).toEqual({ kind: "failed", stage: "engine", message, model: true });
		broken = false;
		expect(await clip()).toEqual({ outcome: "words", text: "words" });
		await settle();
		expect(told.at(-1)).toEqual({ kind: "ready" });
	});

	test("answers cancelled when the clip was cancelled while the files were checked", async () => {
		const { clip, service } = setup({
			model: { check: async () => service.cancel("one") },
			engine: { transcribe: async () => { throw new SpeechNotLoadedError("It stopped."); } },
		});
		expect(await clip()).toEqual({ outcome: "cancelled" });
	});

	test("because its file is damaged shows as missing, once the damaged file is gone", async () => {
		const { clip, service, at } = setup({
			model: { check: async () => void (at.present = false) },
			engine: { transcribe: async () => { throw new SpeechNotLoadedError("It stopped."); } },
		});
		expect((await clip()).outcome).toBe("failed");
		expect(await service.status()).toEqual({ kind: "model-missing" });
	});
});

describe("the download", () => {
	test("is told once for each whole percent, and is not started twice", async () => {
		let progress: (received: number) => void = () => {};
		let finish: () => void = () => {};
		let started = 0;
		const { service, at, told, settle } = setup({ present: false, model: {
			download: (_signal, onProgress) => {
				started += 1;
				progress = onProgress;
				return new Promise(resolve => {
					finish = () => {
						at.present = true;
						resolve();
					};
				});
			},
		} });
		expect(await service.download()).toEqual({ kind: "downloading", received: 0, total: 1000 });
		await settle();
		expect((await service.download()).kind).toBe("downloading");
		expect(started).toBe(1);
		for (const received of [3, 6, 10, 14, 19, 25]) {
			progress(received);
			await settle();
		}
		finish();
		await settle();
		expect(told).toEqual([
			{ kind: "downloading", received: 0, total: 1000 },
			{ kind: "downloading", received: 10, total: 1000 },
			{ kind: "downloading", received: 25, total: 1000 },
			{ kind: "ready" },
		]);
	});

	test("ends when the switch goes off, and says nothing failed", async () => {
		const { service, at, settle, told } = setup({ present: false, model: { download: signal => untilAborted(signal) } });
		await service.download();
		await settle();
		at.on = false;
		service.switched(false);
		await settle();
		expect(told.at(-1)).toEqual({ kind: "off", model: false });
		at.on = true;
		expect(await service.status()).toEqual({ kind: "model-missing" });
	});

	test("does not begin when the switch went off right after it was asked", async () => {
		let started = 0;
		const { service, at, settle } = setup({ present: false, model: { present: async () => { at.on = false; return false; }, download: async () => void (started += 1) } });
		await service.download();
		await settle();
		expect(started).toBe(0);
	});
});

test("removing the model ends the clip that runs, lets the engine go first, and passes on why it could not", async () => {
	const order: string[] = [];
	const { service, clip, settle } = setup({
		model: { remove: async () => { order.push("remove"); throw new Error("The folder is in use."); } },
		engine: { transcribe: (_audio, signal) => untilAborted(signal), stop: async () => void order.push("stop") },
	});
	const asked = clip();
	await settle();
	const removed = service.remove().catch(error => String(error));
	expect(await asked).toEqual({ outcome: "failed", message: "The speech model was removed." });
	expect(await removed).toContain("The folder is in use.");
	expect(order).toEqual(["stop", "remove"]);
});
