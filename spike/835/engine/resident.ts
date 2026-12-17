// Throwaway: a child process that keeps the model loaded. Each stdin line is a wav path; each stdout line is the answer.
import sherpa from "sherpa-onnx-node";
const [config, threads] = [JSON.parse(process.argv[2]!), Number(process.argv[3])];
const from = performance.now();
const recognizer = new sherpa.OfflineRecognizer({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { ...config, numThreads: threads, provider: "cpu", debug: 0 } });
console.log(JSON.stringify({ loadMs: performance.now() - from }));
for await (const line of console) {
	if (!line) continue;
	const start = performance.now();
	const pcm = new Int16Array(await Bun.file(line).slice(44).arrayBuffer());
	const stream = recognizer.createStream();
	stream.acceptWaveform({ sampleRate: 16000, samples: Float32Array.from(pcm, v => v / 32768) });
	recognizer.decode(stream);
	console.log(JSON.stringify({ ms: performance.now() - start, text: recognizer.getResult(stream).text }));
}
