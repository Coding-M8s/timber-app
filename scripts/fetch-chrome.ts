// Downloads the pinned Chrome for Testing (chrome-pin.json) that the screenshot
// tests run on, checks its SHA-256, and unpacks it into the user's cache
// (tests/support/pinned-chrome.ts). A download that does not match is kept
// nowhere and the script exits with 1. A Chrome already there is kept, so a
// second run downloads nothing.
//   bun run fetch:chrome
// To move to another version, this downloads it and writes its version and
// SHA-256 into chrome-pin.json:
//   bun run fetch:chrome --pin <version>
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import {
	type ChromePin, PIN_FILE, chromeCache, chromeZipUrl, pinnedChromeExecutable, pinnedChromeFolder, readChromePin, screensSupported,
} from "../tests/support/pinned-chrome";

export interface FetchChromeOptions {
	cache?: string;
	fetcher?: typeof fetch;
	/** Unpack the zip file into a folder that exists. */
	unzip?: (zip: string, into: string) => void;
	log?: (line: string) => void;
}

function sha256(bytes: Uint8Array): string {
	return new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
}

/** Unpack with the `unzip` command, which keeps the files executable. */
export function unzipWith(command: string | null): (zip: string, into: string) => void {
	return (zip, into) => {
		if (command === null) throw new Error("Unpacking Chrome needs the unzip command. Install it and run this again.");
		const result = Bun.spawnSync([command, "-q", zip, "-d", into], { stdout: "ignore", stderr: "pipe" });
		if (result.exitCode !== 0) throw new Error(`unzip could not unpack ${zip}: ${result.stderr.toString().trim()}`);
	};
}

async function download(version: string, { fetcher = fetch, log = console.log }: FetchChromeOptions): Promise<Uint8Array> {
	const url = chromeZipUrl(version);
	log(`Downloading ${url}`);
	const response = await fetcher(url, { redirect: "follow" });
	if (!response.ok) throw new Error(`Could not download ${url}: HTTP ${response.status}.`);
	return new Uint8Array(await response.arrayBuffer());
}

/**
 * Unpack the downloaded zip into the pin's folder. It is unpacked beside the
 * folder and renamed into place, so a folder that is there is whole.
 */
async function install(pin: ChromePin, zip: Uint8Array, options: FetchChromeOptions): Promise<string> {
	const { cache = chromeCache(), unzip = unzipWith(Bun.which("unzip")) } = options;
	const folder = pinnedChromeFolder(pin, cache);
	const executable = pinnedChromeExecutable(folder);
	if (existsSync(executable)) return executable;
	await mkdir(cache, { recursive: true });
	const staging = await mkdtemp(join(cache, ".fetch-"));
	try {
		const file = join(staging, "chrome.zip");
		await Bun.write(file, zip);
		const unpacked = join(staging, "unpacked");
		await mkdir(unpacked);
		unzip(file, unpacked);
		if (!existsSync(pinnedChromeExecutable(unpacked))) throw new Error("The download has no chrome-linux64/chrome. Nothing was kept.");
		await rename(unpacked, folder).catch((error: unknown) => {
			// Another fetch, of another worktree, put the same Chrome there meanwhile.
			if (!existsSync(executable)) throw error;
		});
	} finally {
		await rm(staging, { recursive: true, force: true });
	}
	return executable;
}

/** Fetch the pinned Chrome unless it is there. Answers its executable. */
export async function fetchPinnedChrome(pin: ChromePin, options: FetchChromeOptions = {}): Promise<string> {
	const { cache = chromeCache(), log = console.log } = options;
	const executable = pinnedChromeExecutable(pinnedChromeFolder(pin, cache));
	if (existsSync(executable)) {
		log(`Kept ${executable}.`);
		return executable;
	}
	const zip = await download(pin.version, options);
	const found = sha256(zip);
	if (found !== pin.sha256) throw new Error(`The SHA-256 of ${chromeZipUrl(pin.version)} is ${found}, but chrome-pin.json expects ${pin.sha256}. Nothing was kept.`);
	return install(pin, zip, options);
}

/** Download `version`, unpack it, and write it and its SHA-256 into `pinFile`. */
export async function pinChrome(version: string, pinFile: string, options: FetchChromeOptions = {}): Promise<string> {
	// The version goes into a URL and a folder's name.
	if (!/^\d+\.\d+\.\d+\.\d+$/.test(version)) throw new Error(`${version || "Nothing"} is not a Chrome version, such as 159.0.8154.112.`);
	const zip = await download(version, options);
	const pin: ChromePin = { version, sha256: sha256(zip) };
	const executable = await install(pin, zip, options);
	await Bun.write(pinFile, `${JSON.stringify(pin, null, "\t")}\n`);
	return executable;
}

export interface RunOptions extends FetchChromeOptions {
	platform?: string;
	arch?: string;
	pinFile?: string;
}

/** The command line: nothing, or `--pin <version>`. Answers the exit code. */
export async function runFetchChrome(args: string[], options: RunOptions = {}): Promise<number> {
	const { platform = process.platform, arch = process.arch, pinFile = PIN_FILE, log = console.log } = options;
	const pinning = args[0] === "--pin";
	if (args.length > 0 && !pinning) throw new Error(`Unknown argument ${args[0]}. Usage: fetch-chrome.ts [--pin <version>]`);
	if (!screensSupported(platform, arch)) {
		log(`The screenshot tests run on Linux x64 only, so there is no Chrome to fetch for ${platform}-${arch}.`);
		return pinning ? 1 : 0;
	}
	const executable = pinning ? await pinChrome(args[1] ?? "", pinFile, options) : await fetchPinnedChrome(readChromePin(pinFile), options);
	log(`Chrome for the screenshot tests is ${executable}.`);
	return 0;
}

if (import.meta.main) {
	process.exitCode = await runFetchChrome(process.argv.slice(2)).catch((error: unknown) => {
		console.error(error instanceof Error ? error.message : String(error));
		return 1;
	});
}
