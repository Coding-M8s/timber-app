import type { Recording, RecordingListener } from "./desktop-dictation";

/**
 * The phone's microphone as samples (issue 829, see docs/phone.md). Samples
 * and not a recording file, since browsers disagree about those
 * (docs/decisions/0004-microphone-and-speech-to-text.md). Nothing is kept
 * here or played.
 */

/** Hands the page the samples, 2048 at a time. It runs in the browser's sound thread, from an address made of this text, so the dev server and the build load the same. */
const WORKLET = `
class TimberSamples extends AudioWorkletProcessor {
	constructor() {
		super();
		this.block = new Float32Array(2048);
		this.filled = 0;
	}
	process([input]) {
		for (const sample of input[0] ?? []) {
			this.block[this.filled++] = sample;
			if (this.filled < this.block.length) continue;
			this.port.postMessage(this.block);
			this.filled = 0;
		}
		return true;
	}
}
registerProcessor("timber-samples", TimberSamples);
`;

/** Whether this page may record: only a secure context has a microphone. */
export const canRecord = (): boolean => window.isSecureContext && navigator.mediaDevices !== undefined && typeof AudioWorkletNode === "function";

/** What the browser said when the microphone did not open, as the codes `dictationProblem` reads. */
const CODES: Readonly<Record<string, string>> = { NotAllowedError: "not-allowed", SecurityError: "not-allowed", NotFoundError: "audio-capture", NotReadableError: "audio-capture" };

/** An error with no code of its own goes by its name, which a problem report keeps. */
export function recordingProblem(error: unknown): string {
	const name = (error as { name?: string } | null)?.name ?? "";
	return CODES[name] ?? name;
}

async function loadWorklet(context: AudioContext): Promise<void> {
	const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
	try {
		await context.audioWorklet.addModule(url);
	} finally {
		URL.revokeObjectURL(url);
	}
}

/** The microphone alone, not made louder: that raises the room's noise in a pause, which then does not sound like one. */
const MICROPHONE: MediaStreamConstraints = { audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: false } };

/** Get ready to record. Call it inside the tap: a phone lets sound start only there. Throws when the browser refuses at once. */
export function startRecording(listener: RecordingListener): Recording {
	const context = new AudioContext();
	void context.resume().catch(() => undefined);
	const loaded = loadWorklet(context);
	// Told by `open`, when it waits for it.
	loaded.catch(() => undefined);
	let over = false;
	let tracks: MediaStreamTrack[] = [];

	const release = () => {
		for (const track of tracks) track.stop();
		tracks = [];
	};
	/** Joins the microphone to the page. A phone may run the samples' node only when it leads somewhere; what it plays is silence. */
	const connect = (stream: MediaStream) => {
		const node = new AudioWorkletNode(context, "timber-samples");
		node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
			if (!over) listener.block(data, context.sampleRate);
		};
		context.createMediaStreamSource(stream).connect(node);
		node.connect(context.destination);
	};
	const open = async () => {
		const stream = await navigator.mediaDevices.getUserMedia(MICROPHONE);
		tracks = stream.getTracks();
		// A call or another app that takes the microphone mutes it: it then gives silence, which would sound like a pause and send half a sentence.
		for (const track of tracks) {
			track.onended = () => listener.failed("track-ended");
			track.onmute = () => listener.failed("track-muted");
		}
		// It ended while the phone asked for the microphone. The sound's own part may never load then, so this comes first.
		if (over) return release();
		listener.opened();
		await loaded;
		if (!over) connect(stream);
	};

	return {
		open: () => void open().catch((error: unknown) => {
			release();
			listener.failed(recordingProblem(error));
		}),
		stop() {
			if (over) return;
			over = true;
			release();
			void context.close().catch(() => undefined);
		},
	};
}
