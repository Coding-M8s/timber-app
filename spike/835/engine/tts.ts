// Throwaway: developer sentences in a synthetic voice, 16 kHz mono.
import sherpa from "sherpa-onnx-node";
const [dir, out] = process.argv.slice(2);
const tts = new sherpa.OfflineTts({ model: { vits: { model: `${dir}/en_US-lessac-medium.onnx`, tokens: `${dir}/tokens.txt`, dataDir: `${dir}/espeak-ng-data` }, numThreads: 4, provider: "cpu", debug: 0 }, maxNumSentences: 1 });
const say = [
	"Rebase this branch onto main, fix the conflicts in the engine contract, and run the type check before you push.",
	"Open a pull request for the worktree, then ask the agent why the TypeScript build fails on Windows but not on Linux.",
	"The regex in the parser is greedy. Add a unit test with an empty string, and do not touch the React component.",
	"Run git log dash dash oneline, find the commit that renamed the WebSocket handler, and revert only that file.",
	"Use a JSON schema for the API response, cache it in SQLite, and log the latency in milliseconds.",
];
const clips = [];
for (const [i, text] of say.entries()) {
	const audio = tts.generate({ text, sid: 0, speed: 1 });
	sherpa.writeWave(`${out}/dev-${i}.raw.wav`, { samples: audio.samples, sampleRate: audio.sampleRate });
	Bun.spawnSync(["ffmpeg", "-v", "error", "-y", "-i", `${out}/dev-${i}.raw.wav`, "-ar", "16000", "-ac", "1", "-bitexact", `${out}/dev-${i}.wav`]);
	clips.push({ id: `dev-${i}`, text });
}
await Bun.write(`${out}/dev.json`, JSON.stringify(clips));
