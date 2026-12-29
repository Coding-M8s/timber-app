import { describe, expect, test } from "bun:test";
import { fetchReleasePin, pinFromChecksums, readChecksums, stalePinProblem } from "../scripts/pin-timber";
import { TIMBER_TARGETS, type TimberTarget, releaseBinaryName } from "../src/shared/timber-pin";

const sum = (digit: string) => digit.repeat(64);
const NOTICES = ["LICENSE", "THIRD_PARTY_NOTICES.txt"];

/** Each platform's checksum file, as a Timber release has them. */
function sums(version = "1.2.3"): Record<TimberTarget, string> {
	return Object.fromEntries(TIMBER_TARGETS.map((target, index) => [target, [
		`${sum(String(index + 1))}  ${releaseBinaryName(version, target)}`,
		`${sum("a")}  build-info.json`,
		`${sum("b")}  LICENSE`,
		`${sum("c")}  THIRD_PARTY_NOTICES.txt`,
		"",
	].join("\n")])) as Record<TimberTarget, string>;
}

const expected = {
	version: "1.2.3",
	binaries: { "linux-x64": sum("1"), "windows-x64": sum("2"), "darwin-arm64": sum("3"), "darwin-x64": sum("4") },
	notices: { LICENSE: sum("b"), "THIRD_PARTY_NOTICES.txt": sum("c") },
};

test("readChecksums reads text and binary lines, and passes over anything else", () => {
	expect([...readChecksums(`${sum("1")}  one\r\n${sum("2")} *two\nnot a line\n`)]).toEqual([["one", sum("1")], ["two", sum("2")]]);
});

describe("pinFromChecksums", () => {
	test("pins every platform's binary and the notices", () => {
		expect(pinFromChecksums("1.2.3", sums(), NOTICES)).toEqual(expected);
	});

	test("refuses a release whose checksums do not list a file", () => {
		expect(() => pinFromChecksums("1.2.4", sums(), NOTICES)).toThrow("SHA256SUMS of Timber 1.2.4 does not list timber-v1.2.4-linux-x64.");
		expect(() => pinFromChecksums("1.2.3", { ...sums(), "darwin-x64": "" }, NOTICES)).toThrow("SHA256SUMS-darwin-x64");
	});

	test("refuses notices that differ between platforms", () => {
		const texts = sums();
		texts["windows-x64"] = texts["windows-x64"].replace(`${sum("b")}  LICENSE`, `${sum("d")}  LICENSE`);
		expect(() => pinFromChecksums("1.2.3", texts, NOTICES)).toThrow("same LICENSE");
	});
});

describe("fetchReleasePin", () => {
	test("reads the four checksum files of the release", async () => {
		const byName: Record<string, string> = { SHA256SUMS: sums()["linux-x64"] };
		for (const target of TIMBER_TARGETS.slice(1)) byName[`SHA256SUMS-${target}`] = sums()[target];
		const asked: string[] = [];
		const fetcher = (async (url: string | URL | Request) => {
			asked.push(String(url));
			return new Response(byName[String(url).split("/").at(-1)!]);
		}) as typeof fetch;
		expect(await fetchReleasePin("1.2.3", NOTICES, fetcher)).toEqual(expected);
		expect(asked).toHaveLength(4);
		for (const url of asked) expect(url).toStartWith("https://github.com/Coding-M8s/timber/releases/download/v1.2.3/SHA256SUMS");
	});

	test("fails when the release is not there", async () => {
		const missing = (async () => new Response("", { status: 404 })) as unknown as typeof fetch;
		await expect(fetchReleasePin("9.9.9", NOTICES, missing)).rejects.toThrow("HTTP 404");
	});
});

test("stalePinProblem passes only the newest release, and never an unknown one", () => {
	expect(stalePinProblem("1.2.3", "1.2.3")).toBeNull();
	expect(stalePinProblem("1.2.3", "1.2.4")).toContain("the newest release is 1.2.4");
	// A withdrawn release: the newest is older than the pin.
	expect(stalePinProblem("1.2.4", "1.2.3")).toContain("the newest release is 1.2.3");
	expect(stalePinProblem("1.2.3", null)).toContain("Could not read");
});
