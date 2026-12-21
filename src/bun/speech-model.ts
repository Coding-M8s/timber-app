import { createReadStream } from "node:fs";
import { mkdir, open, readdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type SpeechModel, type SpeechModelFile, modelBytes } from "../shared/speech";
import { type After, type SpeechModelStore, afterTimeout } from "../shared/speech-service";

/**
 * The speech model on disk (issue 922). A file is downloaded beside its place
 * under a name of its own, counted and summed as it comes, and gets its real
 * name only when its size and SHA-256 are the known ones. So a file under its
 * real name is whole, and a download that stopped leaves none.
 */

/** With no byte for this long, the download is given up. */
export const STALL_MILLISECONDS = 60_000;
/** A part no download has written to for this long was left by an app that went away. One another copy of the app still writes is newer. */
const LEFT_BEHIND_MILLISECONDS = 5 * 60_000;
const PARTIAL = ".partial";

/** `speech/` beside the settings file. On Windows in the local application data: the settings' folder there may be copied between computers. */
export function speechFolder(settingsFile: string, environment: Record<string, string | undefined> = process.env, platform: string = process.platform): string {
	const local = platform === "win32" ? environment.LOCALAPPDATA : undefined;
	return local ? join(local, "timber-app", "speech") : join(dirname(settingsFile), "speech");
}

export interface SpeechModelStoreOptions {
	/** The folder `speechFolder` names. */
	folder: string;
	model: SpeechModel;
	fetcher?: (url: string, init: { signal: AbortSignal; timeout: false }) => Promise<Response>;
	after?: After;
	now?: () => number;
}

/** The store, and the folder the engine loads the model from. */
export type SpeechModelFolder = SpeechModelStore & {
	path: string;
	/** Delete the parts that an app which went away left. */
	sweep(): Promise<void>;
};

async function sizeOf(path: string): Promise<number | null> {
	return stat(path).then(found => found.isFile() ? found.size : null, () => null);
}

/** Why a downloaded file is not the known one, or null. */
function mismatch(file: SpeechModelFile, received: number, sha256: string): string | null {
	if (received !== file.bytes) return `${file.name} ended after ${received} of ${file.bytes} bytes.`;
	return sha256 === file.sha256 ? null : `${file.name} does not match its known checksum.`;
}

export function createSpeechModelStore({ folder, model, fetcher = (url, init) => fetch(url, init), after = afterTimeout, now = Date.now }: SpeechModelStoreOptions): SpeechModelFolder {
	const path = join(folder, model.id);

	/** Write the body of an answer to `partial`, telling each part's size. Throws unless it is the known file. */
	async function keepBody(body: AsyncIterable<Uint8Array>, file: SpeechModelFile, partial: string, onBytes: (count: number) => void): Promise<void> {
		const hash = new Bun.CryptoHasher("sha256");
		let received = 0;
		const handle = await open(partial, "w");
		try {
			for await (const part of body) {
				received += part.byteLength;
				if (received > file.bytes) throw new Error(`${file.name} is larger than the known file.`);
				hash.update(part);
				const { bytesWritten } = await handle.write(part);
				if (bytesWritten !== part.byteLength) throw new Error("The disk took only a part of it. It may be full.");
				onBytes(part.byteLength);
			}
			const problem = mismatch(file, received, hash.digest("hex"));
			if (problem !== null) throw new Error(problem);
			// On the disk before it gets its name, so a power cut cannot leave a whole-looking file.
			await handle.sync();
		} finally {
			await handle.close();
		}
	}

	async function fetchFile(file: SpeechModelFile, signal: AbortSignal, onBytes: (count: number) => void): Promise<void> {
		const partial = join(path, `${file.name}.${process.pid}${PARTIAL}`);
		const stalled = new AbortController();
		const giveUp = () => stalled.abort(new Error("No data came for a minute."));
		let callOff = after(STALL_MILLISECONDS, giveUp);
		try {
			const response = await fetcher(`${model.url}/${file.name}`, { signal: AbortSignal.any([signal, stalled.signal]), timeout: false });
			if (!response.ok || response.body === null) throw new Error(`${new URL(model.url).host} answered HTTP ${response.status}.`);
			await keepBody(response.body as unknown as AsyncIterable<Uint8Array>, file, partial, count => {
				callOff();
				callOff = after(STALL_MILLISECONDS, giveUp);
				onBytes(count);
			});
			signal.throwIfAborted();
			await rename(partial, join(path, file.name));
		} catch (error) {
			await rm(partial, { force: true });
			throw stalled.signal.aborted ? stalled.signal.reason : error;
		} finally {
			callOff();
		}
	}

	async function sweep(): Promise<void> {
		for (const name of await readdir(path).catch(() => [])) {
			if (!name.endsWith(PARTIAL)) continue;
			const left = await stat(join(path, name)).catch(() => null);
			if (left !== null && now() - left.mtimeMs > LEFT_BEHIND_MILLISECONDS) await rm(join(path, name), { force: true });
		}
	}

	/** Whether a file on disk, read whole, is not the known one. One that cannot be read now is not called wrong. */
	async function isWrong(file: SpeechModelFile): Promise<boolean> {
		const hash = new Bun.CryptoHasher("sha256");
		try {
			for await (const part of createReadStream(join(path, file.name))) hash.update(part as Buffer);
		} catch {
			return false;
		}
		return hash.digest("hex") !== file.sha256;
	}

	return {
		path,
		sweep,
		bytes: modelBytes(model),
		async present() {
			const sizes = await Promise.all(model.files.map(file => sizeOf(join(path, file.name))));
			return model.files.every((file, at) => sizes[at] === file.bytes);
		},
		async download(signal, onProgress) {
			await mkdir(path, { recursive: true });
			await sweep();
			let received = 0;
			for (const file of model.files) {
				signal.throwIfAborted();
				if (await sizeOf(join(path, file.name)) === file.bytes) {
					received += file.bytes;
					onProgress(received);
					continue;
				}
				await fetchFile(file, signal, count => {
					received += count;
					onProgress(received);
				});
			}
		},
		async check() {
			for (const file of model.files) if (await isWrong(file)) await rm(join(path, file.name), { force: true });
		},
		remove: () => rm(folder, { recursive: true, force: true }),
	};
}
