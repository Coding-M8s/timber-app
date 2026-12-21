import { serveClips } from "../../src/bun/speech-worker";

/**
 * A stand-in for the speech engine's process, for tests/speech-engine.test.ts:
 * the real worker's own loop with a pretend recognizer. A clip of one sample
 * ends the process, one of two never comes back, one of three fails, and any
 * other says how many samples it had and which process read it. Started with
 * "no-model", it cannot load.
 */
const BEHAVIORS: Readonly<Record<number, () => never>> = {
	1: () => process.exit(7),
	2: () => {
		for (;;) Bun.sleepSync(1000);
	},
	3: () => {
		throw new Error("private words");
	},
};

const recognize = (samples: Float32Array): string => BEHAVIORS[samples.length]?.() ?? `${samples.length} samples in ${process.pid}`;

process.stdout.write("a line some library printed\n");
await serveClips(() => {
	if (process.argv[2] === "no-model") throw new Error("no model");
	return recognize;
}, Bun.stdin.stream() as unknown as AsyncIterable<Uint8Array>, answer => void process.stdout.write(`${JSON.stringify(answer)}\n`));
