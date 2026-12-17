// Throwaway: time each engine on the same clips. Cold is spawn to exit; warm is a child that kept the model.
import { loadavg } from "node:os";
const [S, THREADS] = [process.argv[2]!, 4];
const M = `${S}/dl/models`, C = `${S}/dl/clips`;
const sherpa = [...new Bun.Glob("*/bin/sherpa-onnx-offline").scanSync(`${S}/dl/sherpa`)].map(p => `${S}/dl/sherpa/${p}`)[0]!;
const whisper = `${S}/dl/whisper/whisper-bin-ubuntu-x64/whisper-cli`;
const nemo = (dir: string) => ({ transducer: { encoder: `${M}/${dir}/encoder.int8.onnx`, decoder: `${M}/${dir}/decoder.int8.onnx`, joiner: `${M}/${dir}/joiner.int8.onnx` }, tokens: `${M}/${dir}/tokens.txt`, modelType: "nemo_transducer" });
const moon = `${M}/sherpa-onnx-moonshine-base-en-quantized-2026-02-27`;
const sherpaCli = (c: any) => (wav: string) => [sherpa, `--num-threads=${THREADS}`, `--tokens=${c.tokens}`,
	...(c.transducer ? [`--encoder=${c.transducer.encoder}`, `--decoder=${c.transducer.decoder}`, `--joiner=${c.transducer.joiner}`, "--model-type=nemo_transducer"] : [`--moonshine-encoder=${c.moonshine.encoder}`, `--moonshine-merged-decoder=${c.moonshine.mergedDecoder}`]), wav];
const whisperCli = (model: string) => (wav: string) => [whisper, "-m", `${M}/${model}`, "-t", `${THREADS}`, "-np", "-nt", "-l", "en", "-f", wav];
const moonConfig = { moonshine: { encoder: `${moon}/encoder_model.ort`, mergedDecoder: `${moon}/decoder_model_merged.ort` }, tokens: `${moon}/tokens.txt` };
const v3 = nemo("sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8"), v2 = nemo("sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8"), small = nemo("sherpa-onnx-nemo-parakeet_tdt_transducer_110m-en-36000-int8");
const ENGINES: { name: string; cli: (wav: string) => string[]; config?: any }[] = [
	{ name: "parakeet-v3", cli: sherpaCli(v3), config: v3 },
	{ name: "parakeet-v2", cli: sherpaCli(v2), config: v2 },
	{ name: "parakeet-110m", cli: sherpaCli(small), config: small },
	{ name: "moonshine-base-en", cli: sherpaCli(moonConfig), config: moonConfig },
	{ name: "whisper-base", cli: whisperCli("ggml-base.bin") },
	{ name: "whisper-base.en-q5", cli: whisperCli("ggml-base.en-q5_1.bin") },
	{ name: "whisper-small-q5", cli: whisperCli("ggml-small-q5_1.bin") },
];
const speech = await Bun.file(`${C}/clips.json`).json(), dev = await Bun.file(`${C}/dev.json`).json();
const TIMED = `${C}/260-123286-0002.wav`;
const words = (t: string) => t.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter(Boolean);
function errors(want: string, got: string) {
	const [a, b] = [words(want), words(got)]; let row = b.map((_, i) => i + 1); row.unshift(0);
	for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
	return row[b.length]!;
}
const median = (v: number[]) => Math.round(v.toSorted((x, y) => x - y)[Math.floor(v.length / 2)]!);
/** No test run from another session, and a quiet processor, for two looks in a row. */
async function quiet() {
	for (let calm = 0, i = 0; calm < 2 && i < 360; i++) {
		const tests = Bun.spawnSync(["pgrep", "-f", "bun test|scripts/test.ts|tsc --noEmit"]).stdout.toString().trim();
		calm = !tests && loadavg()[0]! < 5 ? calm + 1 : 0;
		if (calm < 2) await Bun.sleep(5000);
	}
	return Number(loadavg()[0]!.toFixed(1));
}
async function once(command: string[]) {
	const from = performance.now();
	const child = Bun.spawn(command, { stdout: "pipe", stderr: "pipe" });
	const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	const code = await child.exited, ms = performance.now() - from, use = child.resourceUsage()!;
	const json = `${out}\n${err}`.split("\n").find(l => l.startsWith("{") && l.includes('"text"'));
	return { ms, code, text: json ? JSON.parse(json).text : out.trim(), rssMb: Math.round(use.maxRSS / 1048576) };
}
const only = process.argv[3]?.split(",");
for (const engine of ENGINES.filter(e => !only || only.includes(e.name))) {
	const loadBefore = await quiet();
	await once(engine.cli(TIMED)); // reads the model into the file cache
	const cold = []; for (let i = 0; i < 5; i++) cold.push(await once(engine.cli(TIMED)));
	let resident = null;
	if (engine.config) {
		const child = Bun.spawn([process.execPath, `${import.meta.dir}/resident.ts`, JSON.stringify(engine.config), `${THREADS}`], { stdin: "pipe", stdout: "pipe", stderr: "ignore" });
		const reader = child.stdout.getReader(); let held = "";
		const line = async () => { while (!held.includes("\n")) { const { value, done } = await reader.read(); if (done) return null; held += new TextDecoder().decode(value); } const [first] = held.split("\n", 1); held = held.slice(first!.length + 1); return JSON.parse(first!); };
		const { loadMs } = await line(); const ms = [];
		for (let i = 0; i < 6; i++) { const from = performance.now(); child.stdin.write(`${TIMED}\n`); child.stdin.flush(); await line(); ms.push(performance.now() - from); }
		child.stdin.end(); await child.exited;
		resident = { loadMs: Math.round(loadMs), firstMs: Math.round(ms[0]!), warmMs: median(ms.slice(1)), warmAll: ms.slice(1).map(Math.round), rssMb: Math.round(child.resourceUsage()!.maxRSS / 1048576) };
	}
	const loadAfter = Number(loadavg()[0]!.toFixed(1));
	const score = async (clips: any[]) => { let wrong = 0, total = 0; const heard = []; for (const c of clips) { const r = await once(engine.cli(`${C}/${c.id}.wav`)); wrong += errors(c.text, r.text); total += words(c.text).length; heard.push(r.text); } return { wrong, total, heard }; };
	console.log(JSON.stringify({ engine: engine.name, code: cold[0]!.code, coldMs: median(cold.map(c => c.ms)), coldAll: cold.map(c => Math.round(c.ms)), rssMb: Math.max(...cold.map(c => c.rssMb)), resident, loadBefore, loadAfter, silence: (await once(engine.cli(`${C}/silence.wav`))).text, read: await score(speech), dev: await score(dev) }));
}
