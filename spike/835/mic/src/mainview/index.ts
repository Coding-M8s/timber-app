// Spike for issue 835, throwaway: what can this web view record?
const SERVER = "http://127.0.0.1:48835";
const SECONDS = 11;
const post = (path: string, body: BodyInit) => fetch(`${SERVER}/${path}`, { method: "POST", body, mode: "no-cors" });
const log = async (what: string, value: unknown) => {
	const line = `${what}: ${JSON.stringify(value)}`;
	document.querySelector("#log")!.textContent += `${line}\n`;
	await post("log", line);
};
const failure = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : String(error));

/** Ask for the microphone and say how long the answer took. */
async function ask(label: string): Promise<MediaStream | null> {
	const from = performance.now();
	try {
		const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
		const track = stream.getAudioTracks()[0]!;
		await log(label, { ms: Math.round(performance.now() - from), label: track.label, settings: track.getSettings() });
		return stream;
	} catch (error) {
		await log(label, { ms: Math.round(performance.now() - from), error: failure(error) });
		return null;
	}
}

const WORKLET = `registerProcessor("take", class extends AudioWorkletProcessor {
	process(inputs) { const c = inputs[0][0]; if (c) this.port.postMessage(c.slice()); return true; }
});`;

/** Record with an AudioContext at 16 kHz, so the web view resamples, and with MediaRecorder beside it. */
async function record(stream: MediaStream) {
	const context = new AudioContext({ sampleRate: 16000 });
	await context.resume();
	await context.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" })));
	const node = new AudioWorkletNode(context, "take");
	const parts: Float32Array[] = [];
	node.port.onmessage = event => parts.push(event.data);
	context.createMediaStreamSource(stream).connect(node);

	const recorder = new MediaRecorder(stream);
	const chunks: Blob[] = [];
	recorder.ondataavailable = event => chunks.push(event.data);
	const stopped = new Promise(done => (recorder.onstop = done));
	recorder.start();
	await post("play", "");
	await new Promise(done => setTimeout(done, SECONDS * 1000));
	recorder.stop();
	await stopped;
	for (const track of stream.getTracks()) track.stop();

	const samples = parts.reduce((sum, part) => sum + part.length, 0);
	const pcm = new Int16Array(samples);
	let at = 0;
	let peak = 0;
	for (const part of parts) for (const value of part) {
		peak = Math.max(peak, Math.abs(value));
		pcm[at++] = Math.max(-1, Math.min(1, value)) * 32767;
	}
	await log("worklet", { contextRate: context.sampleRate, samples, seconds: samples / context.sampleRate, peak });
	await post("pcm", pcm);
	const blob = new Blob(chunks, { type: recorder.mimeType });
	await log("recorder", { type: recorder.mimeType, bytes: blob.size });
	await post("blob", blob);
}

/** MediaRecorder alone, in each container it says it supports. */
async function recordContainers() {
	for (const type of ["", "audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"]) {
		const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		try {
			const recorder = new MediaRecorder(stream, type ? { mimeType: type } : {});
			let bytes = 0;
			recorder.ondataavailable = event => (bytes += event.data.size);
			const ended = new Promise(done => ((recorder.onstop = done), (recorder.onerror = done)));
			await post("play", "");
			recorder.start(500);
			await new Promise(done => setTimeout(done, 4000));
			recorder.stop();
			await ended;
			await log("alone", { asked: type, type: recorder.mimeType, bytes });
		} catch (error) {
			await log("alone", { asked: type, error: failure(error) });
		}
		for (const track of stream.getTracks()) track.stop();
	}
}

async function main() {
	await log("page", { url: location.href, secure: isSecureContext, mediaDevices: "mediaDevices" in navigator, agent: navigator.userAgent });
	await log("containers", ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/wav"].map(type => [type, MediaRecorder.isTypeSupported(type)]));
	await log("devicesBefore", (await navigator.mediaDevices.enumerateDevices()).map(d => [d.kind, d.label]));
	const stream = await ask("firstAsk");
	if (stream) {
		await log("devicesAfter", (await navigator.mediaDevices.enumerateDevices()).map(d => [d.kind, d.label]));
		await record(stream);
		await recordContainers();
	}
	for (const track of (await ask("secondAsk"))?.getTracks() ?? []) track.stop();
}
main().catch(error => log("threw", failure(error))).finally(() => post("done", ""));
