import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IDLE_MILLISECONDS, createSpeechEngine, speechCommand, speechEngineProblem, speechScope, speechThreads, speechWorkerPath } from "../src/bun/speech-engine";
import { SPEECH_ENGINE_PACKAGE, speechEnginePackage } from "../src/bun/speech-engine-package";
import { clipsIn, samplesOf, serveClips } from "../src/bun/speech-worker";
import { type SpeechEngine, SpeechNotLoadedError } from "../src/shared/speech-service";
import { speechEngineCopy } from "../scripts/speech-engine-copy";
import { windows } from "./support/runtime";

const clip = (samples: number) => Buffer.alloc(samples * 2).toString("base64");
const WORKER = join(import.meta.dir, "support", "pretend-speech-worker.ts");
const signal = () => new AbortController().signal;

describe("the engine's process", () => {
	let engine: SpeechEngine | undefined;
	let idle: { milliseconds: number; run: () => void } | null = null;
	const start = (...args: string[]) => (engine = createSpeechEngine({
		model: "", program: [process.execPath, WORKER, ...args], scope: async () => [],
		after(milliseconds, run) {
			const timer = { milliseconds, run };
			idle = timer;
			return () => void (idle === timer && (idle = null));
		},
	}));
	afterEach(async () => {
		await engine?.stop();
		idle = null;
	});
	const pidIn = (text: string) => Number(text.split(" ").at(-1));

	test("reads clip after clip, and ends after a while with none", async () => {
		const speech = start();
		const first = await speech.transcribe(clip(100), signal());
		expect(first).toStartWith("100 samples in ");
		// Larger than a pipe holds at once.
		const second = await speech.transcribe(clip(960_000), signal());
		expect(second).toBe(`960000 samples in ${pidIn(first)}`);
		expect(idle!.milliseconds).toBe(IDLE_MILLISECONDS);
		idle!.run();
		expect(pidIn(await speech.transcribe(clip(100), signal()))).not.toBe(pidIn(first));
	});

	test("is ended when a clip is stopped, although it is busy, and the next clip gets another", async () => {
		const speech = start();
		const pid = pidIn(await speech.transcribe(clip(100), signal()));
		const controller = new AbortController();
		const held = speech.transcribe(clip(2), controller.signal);
		held.catch(() => {});
		await new Promise<void>(resolve => setImmediate(resolve));
		controller.abort();
		// Removing the model stops the engine right after the clip: its process must be gone before the files go.
		await speech.stop();
		expect(() => process.kill(pid, 0)).toThrow();
		await expect(held).rejects.toThrow();
		expect(await speech.transcribe(clip(100), signal())).toStartWith("100 samples in ");
	});

	test("that goes away on a clip fails that clip alone, with how it ended", async () => {
		const speech = start();
		const failure = await speech.transcribe(clip(1), signal()).catch(error => error as Error);
		expect(failure).toHaveProperty("message", "Its process stopped (exit code 7).");
		expect(failure).not.toBeInstanceOf(SpeechNotLoadedError);
		expect(await speech.transcribe(clip(100), signal())).toStartWith("100 samples in ");
	});

	test("never passes on the words of its own error", async () => {
		await expect(start().transcribe(clip(3), signal())).rejects.toThrow("It could not read the clip.");
	});

	test("that cannot load the model says that no clip can be read", async () => {
		await expect(start("no-model").transcribe(clip(100), signal())).rejects.toBeInstanceOf(SpeechNotLoadedError);
	});

	test("is not started for a clip stopped already", async () => {
		await expect(start().transcribe(clip(100), AbortSignal.abort(new Error("stopped")))).rejects.toThrow("stopped");
		expect(idle).toBeNull();
	});
});

describe("the worker", () => {
	const framed = (...clips: number[][]) => Buffer.concat(clips.map(bytes => {
		const size = Buffer.alloc(4);
		size.writeUInt32LE(bytes.length);
		return Buffer.concat([size, Buffer.from(bytes)]);
	}));
	async function* inParts(bytes: Buffer, size: number) {
		for (let at = 0; at < bytes.length; at += size) yield bytes.subarray(at, at + size);
	}

	test("finds the clips however the pipe cut them, and drops one that never ended", async () => {
		const bytes = Buffer.concat([framed([1, 2], [], [3, 4, 5, 6]), Buffer.from([9, 0, 0, 0, 1])]);
		for (const size of [1, 3, 5, bytes.length]) {
			const clips: number[][] = [];
			for await (const found of clipsIn(inParts(bytes, size))) clips.push([...found]);
			expect(clips).toEqual([[1, 2], [], [3, 4, 5, 6]]);
		}
	});

	test("gives the engine samples from -1 to 1", () => {
		expect([...samplesOf(Buffer.from([0, 0, 0, 128, 0, 64]))]).toEqual([0, -1, 0.5]);
	});

	test("says it is ready, then answers each clip, and a clip that fails without the reason", async () => {
		const said: unknown[] = [];
		await serveClips(() => samples => {
			if (samples.length === 0) throw new Error("private");
			return `${samples.length}`;
		}, inParts(framed([1, 2], [], [1, 2, 3, 4]), 4), answer => void said.push(answer));
		expect(said).toEqual([{ ready: true }, { text: "1" }, { failed: true }, { text: "2" }]);
	});
});

describe("how the engine is started", () => {
	test("without a core dump, and with nothing of the command read by the shell", () => {
		expect(speechCommand(["bun", "a b", "$HOME"], "linux")).toEqual(["/bin/sh", "-c", 'ulimit -c 0; exec "$@"', "sh", "bun", "a b", "$HOME"]);
		expect(speechCommand(["bun", "worker"], "win32")).toEqual(["bun", "worker"]);
	});

	test("on half the processors, one to four", () => {
		expect([1, 2, 6, 16].map(speechThreads)).toEqual([1, 1, 3, 4]);
	});

	test("from the source when no bundle is beside it", () => {
		expect(speechWorkerPath()).toEndWith("speech-worker.ts");
	});

	test.skipIf(windows)("in a systemd scope of its own only where one can be made", async () => {
		const bin = mkdtempSync(join(tmpdir(), "timber-scope-"));
		try {
			const systemdRun = join(bin, "systemd-run");
			const says = (code: number) => {
				writeFileSync(systemdRun, `#!/bin/sh\nexit ${code}\n`);
				chmodSync(systemdRun, 0o755);
			};
			expect(await speechScope({ PATH: bin }, "linux")).toEqual([]);
			says(0);
			expect(await speechScope({ PATH: bin }, "linux")).toEqual([systemdRun, "--user", "--scope", "--collect", "--quiet", "-p", "OOMPolicy=continue", "--description=Timber speech engine", "--"]);
			expect(await speechScope({ PATH: bin }, "darwin")).toEqual([]);
			says(1);
			expect(await speechScope({ PATH: bin }, "linux")).toEqual([]);
		} finally {
			rmSync(bin, { recursive: true, force: true });
		}
	});
});

describe("the engine's files", () => {
	const root = join(import.meta.dir, "..");

	test("are named as sherpa-onnx looks for them", () => {
		expect([speechEnginePackage("linux", "x64"), speechEnginePackage("win32", "x64"), speechEnginePackage("darwin", "arm64")]).toEqual(["sherpa-onnx-linux-x64", "sherpa-onnx-win-x64", "sherpa-onnx-darwin-arm64"]);
	});

	test("missing for the machine is said before anything is downloaded", () => {
		expect(speechEngineProblem()).toBeNull();
		expect(speechEngineProblem(import.meta.dir, "plan9", "mips")).toBe("This build of Timber has no speech engine for plan9 on mips.");
	});

	test("go beside the main process's bundle, and a release without them is an error", () => {
		const mine = `node_modules/${speechEnginePackage(process.platform, process.arch)}`;
		const script = `node_modules/${SPEECH_ENGINE_PACKAGE}`;
		expect(speechEngineCopy(root, process.platform, process.arch, true)).toEqual({ [script]: `bun/${script}`, [mine]: `bun/${mine}` });
		expect(speechEngineCopy(root, "plan9", "mips", false)).toEqual({});
		expect(() => speechEngineCopy(root, "plan9", "mips", true)).toThrow("no speech engine");
	});
});
