import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchPinnedChrome, pinChrome, runFetchChrome, unzipWith } from "../scripts/fetch-chrome";
import {
	type ChromePin, chromeCache, fetchedChrome, pinnedChromeExecutable, pinnedChromeFolder, readChromePin, screensProblem, screensStateFor,
} from "./support/pinned-chrome";

const ZIP = new TextEncoder().encode("a zip of Chrome");
const SUM = new Bun.CryptoHasher("sha256").update(ZIP).digest("hex");
const VERSION = "159.0.8154.112";
const pin: ChromePin = { version: VERSION, sha256: SUM };

let folder: string;
let cache: string;
let asked: string[];

beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "timber-app-chrome-"));
	cache = join(folder, "cache");
	asked = [];
});

afterEach(() => {
	rmSync(folder, { recursive: true, force: true });
});

/** Options with a server that answers `status` with ZIP, and an unzip that writes a stand-in executable. */
const options = (status = 200) => ({
	cache,
	log: () => {},
	fetcher: (async (url: string) => {
		asked.push(url);
		return new Response(ZIP, { status });
	}) as unknown as typeof fetch,
	unzip: (_zip: string, into: string) => {
		mkdirSync(join(into, "chrome-linux64"));
		writeFileSync(join(into, "chrome-linux64", "chrome"), "chrome");
	},
});

/** The folders in the cache, a half-made one included. */
const kept = () => existsSync(cache) ? readdirSync(cache) : [];

describe("fetching the pinned Chrome", () => {
	test("a download that matches the pin is unpacked into the pin's folder, and a second fetch downloads nothing", async () => {
		expect(fetchedChrome(pin, cache)).toBeNull();
		const executable = await fetchPinnedChrome(pin, options());
		expect(executable).toBe(pinnedChromeExecutable(pinnedChromeFolder(pin, cache)));
		expect(fetchedChrome(pin, cache)).toBe(executable);
		expect(await fetchPinnedChrome(pin, options())).toBe(executable);
		expect(asked).toEqual([`https://storage.googleapis.com/chrome-for-testing-public/${VERSION}/linux64/chrome-linux64.zip`]);
		expect(kept()).toEqual([`${VERSION}-${SUM.slice(0, 12)}`]);
	});

	test("a download that does not match the pin is kept nowhere", async () => {
		await expect(fetchPinnedChrome({ version: VERSION, sha256: "0".repeat(64) }, options())).rejects.toThrow(`is ${SUM}, but chrome-pin.json expects`);
		expect(kept()).toEqual([]);
	});

	test("a failed download says so", async () => {
		await expect(fetchPinnedChrome(pin, options(404))).rejects.toThrow("HTTP 404");
	});

	test("an unpacking that fails leaves nothing behind", async () => {
		await expect(fetchPinnedChrome(pin, { ...options(), unzip: unzipWith(null) })).rejects.toThrow("unzip command");
		expect(kept()).toEqual([]);
	});

	test("a download with no Chrome in it is kept nowhere", async () => {
		await expect(fetchPinnedChrome(pin, { ...options(), unzip: () => {} })).rejects.toThrow("no chrome-linux64/chrome");
		expect(kept()).toEqual([]);
	});

	test("the same Chrome put there by another fetch meanwhile is used", async () => {
		const raced = { ...options(), unzip: (zip: string, into: string) => {
			options().unzip(zip, into);
			const theirs = join(pinnedChromeFolder(pin, cache), "chrome-linux64");
			mkdirSync(theirs, { recursive: true });
			writeFileSync(join(theirs, "chrome"), "theirs");
		} };
		expect(readFileSync(await fetchPinnedChrome(pin, raced), "utf8")).toBe("theirs");
		expect(kept()).toHaveLength(1);
	});

	test("--pin writes the version and the download's SHA-256, and refuses what is not a version", async () => {
		const pinFile = join(folder, "chrome-pin.json");
		await pinChrome(VERSION, pinFile, options());
		expect(readChromePin(pinFile)).toEqual(pin);
		expect(fetchedChrome(pin, cache)).not.toBeNull();
		await expect(pinChrome("../159", pinFile, options())).rejects.toThrow("is not a Chrome version");
		expect(asked).toHaveLength(1);
	});

	test("the command fetches on Linux x64, does nothing elsewhere, and refuses to pin elsewhere", async () => {
		const pinFile = join(folder, "chrome-pin.json");
		const linux = { ...options(), platform: "linux", arch: "x64", pinFile };
		expect(await runFetchChrome(["--pin", VERSION], linux)).toBe(0);
		expect(await runFetchChrome([], linux)).toBe(0);
		expect(await runFetchChrome([], { ...linux, platform: "win32" })).toBe(0);
		expect(await runFetchChrome(["--pin", VERSION], { ...linux, arch: "arm64" })).toBe(1);
		await expect(runFetchChrome(["--force"], linux)).rejects.toThrow("Unknown argument");
		expect(asked).toHaveLength(1);
	});
});

test("the pin in the repository names a version and a SHA-256", () => {
	expect(readChromePin()).toEqual({ version: expect.stringMatching(/^\d+\.\d+\.\d+\.\d+$/), sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
});

test("the cache is under XDG_CACHE_HOME only when that is an absolute path", () => {
	expect(chromeCache({ XDG_CACHE_HOME: join(folder, "xdg") }, folder)).toBe(join(folder, "xdg", "timber-app-tests", "chrome"));
	for (const env of [{}, { XDG_CACHE_HOME: "relative" }]) expect(chromeCache(env, folder)).toBe(join(folder, ".cache", "timber-app-tests", "chrome"));
});

test("the screenshot tests run on Linux x64 with the pinned Chrome, and say how to fetch it without", () => {
	expect(screensStateFor("linux", "x64", true)).toBe("run");
	expect(screensStateFor("linux", "x64", false)).toBe("missing");
	for (const [platform, arch] of [["linux", "arm64"], ["win32", "x64"], ["darwin", "arm64"]] as const) expect(screensStateFor(platform, arch, true)).toBe("skip");
	expect(screensProblem("missing", false)).toContain("bun run fetch:chrome");
	expect(screensProblem("run", true)).toBeNull();
	expect(screensProblem("skip", false)).toBeNull();
	expect(screensProblem("skip", true)).toContain("Linux x64 only");
});
