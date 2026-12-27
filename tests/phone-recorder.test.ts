import { afterEach, beforeEach, expect, test } from "bun:test";
import { startRecording } from "../src/phone/recorder";

/*
 * The browser's microphone behind the phone's dictation through the desktop (issue 829), over stand-ins for the
 * browser's own parts: whatever happens, and in whatever order, the microphone is let go.
 */

interface Track { stopped: boolean; stop(): void; onended?: () => void; onmute?: () => void }

const names = ["AudioContext", "AudioWorkletNode"] as const;
const before = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
const devices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
let track: Track;
let microphone: PromiseWithResolvers<unknown>;
let worklet: PromiseWithResolvers<void>;
let port: { onmessage?: (event: { data: Float32Array }) => void };
let closed: number;

beforeEach(() => {
	track = { stopped: false, stop() { this.stopped = true; } };
	microphone = Promise.withResolvers();
	worklet = Promise.withResolvers();
	port = {};
	closed = 0;
	const put = (target: object, name: string, value: unknown) => Object.defineProperty(target, name, { value, configurable: true, writable: true });
	put(globalThis, "AudioContext", class {
		sampleRate = 48_000;
		destination = {};
		audioWorklet = { addModule: () => worklet.promise };
		resume = async () => undefined;
		close = async () => void (closed += 1);
		createMediaStreamSource = () => ({ connect: () => undefined });
	});
	put(globalThis, "AudioWorkletNode", class {
		port = port;
		connect = () => undefined;
	});
	put(navigator, "mediaDevices", { getUserMedia: () => microphone.promise });
});

afterEach(() => {
	for (const [name, descriptor] of before) {
		if (descriptor === undefined) Reflect.deleteProperty(globalThis, name);
		else Object.defineProperty(globalThis, name, descriptor);
	}
	if (devices === undefined) Reflect.deleteProperty(navigator, "mediaDevices");
	else Object.defineProperty(navigator, "mediaDevices", devices);
});

const settled = async () => {
	for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
};

function record() {
	const said: string[] = [];
	const recording = startRecording({
		opened: () => void said.push("opened"),
		block: (samples, rate) => void said.push(`${samples.length} at ${rate}`),
		failed: code => void said.push(`failed ${code}`),
	});
	return { recording, said };
}
const allow = () => microphone.resolve({ getTracks: () => [track] });

test("gives the samples at the microphone's rate until it is stopped, and then lets the microphone go", async () => {
	const { recording, said } = record();
	recording.open();
	allow();
	worklet.resolve();
	await settled();
	port.onmessage!({ data: new Float32Array(4) });
	recording.stop();
	recording.stop();
	port.onmessage!({ data: new Float32Array(4) });
	expect([said, track.stopped, closed]).toEqual([["opened", "4 at 48000"], true, 1]);
});

test("stopped while the phone still asks, a microphone allowed later is let go at once, though the worklet never loads", async () => {
	const { recording, said } = record();
	recording.open();
	recording.stop();
	allow();
	await settled();
	expect([said, track.stopped]).toEqual([[], true]);
});

test("a worklet that does not load, or a refused microphone, is told, with the microphone let go", async () => {
	const { recording, said } = record();
	recording.open();
	allow();
	worklet.reject(new Error("no"));
	await settled();
	expect([said, track.stopped]).toEqual([["opened", "failed Error"], true]);

	microphone = Promise.withResolvers();
	const refused = record();
	refused.recording.open();
	microphone.reject(Object.assign(new Error("no"), { name: "NotAllowedError" }));
	await settled();
	expect(refused.said).toEqual(["failed not-allowed"]);
});

test("a microphone that ends, or that a call mutes, is told", async () => {
	const { recording, said } = record();
	recording.open();
	allow();
	worklet.resolve();
	await settled();
	track.onmute!();
	track.onended!();
	expect(said).toEqual(["opened", "failed track-muted", "failed track-ended"]);
});

test("ten recordings in a row each let their microphone and sound go (issue 1358)", async () => {
	const tracks: Track[] = [];
	for (let turn = 0; turn < 10; turn += 1) {
		track = { stopped: false, stop() { this.stopped = true; } };
		microphone = Promise.withResolvers();
		worklet = Promise.withResolvers();
		port = {};
		const { recording, said } = record();
		recording.open();
		allow();
		worklet.resolve();
		await settled();
		port.onmessage!({ data: new Float32Array(4) });
		recording.stop();
		tracks.push(track);
		expect(said).toEqual(["opened", "4 at 48000"]);
	}
	expect([tracks.every(each => each.stopped), closed]).toEqual([true, 10]);
});
