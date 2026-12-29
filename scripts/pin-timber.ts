// Raises the Timber the app ships with. Writes timber-pin.json from the
// checksum files of a Timber release, the newest one unless a version is named:
//   bun run pin:timber
//   bun run pin:timber 0.5.10
// `--check` writes nothing and exits with 1 when the pin is not the newest
// release, so a release of the app never ships an older Timber
// (.github/workflows/release.yml):
//   bun run pin:timber --check
import { join } from "node:path";
import { lookUpLatestRelease } from "../src/bun/timber-release";
import { messageOf } from "../src/shared/error-message";
import {
	TIMBER_PIN, TIMBER_TARGETS, type TimberPin, type TimberTarget, readTimberPin, releaseBinaryName, releaseFileUrl,
} from "../src/shared/timber-pin";

/** Longer than the app waits: here a slow answer is better than none. */
const LOOKUP_TIMEOUT_MS = 30_000;

/** The file of a Timber release that holds the checksums of a platform's files. */
function sumsFileName(target: TimberTarget): string {
	return target === "linux-x64" ? "SHA256SUMS" : `SHA256SUMS-${target}`;
}

/** The checksums by file name, from what `sha256sum` prints. */
export function readChecksums(text: string): Map<string, string> {
	return new Map(text.split(/\r?\n/).flatMap(line => {
		const match = /^([0-9a-f]{64}) [ *](\S+)$/.exec(line);
		return match ? [[match[2]!, match[1]!] as const] : [];
	}));
}

/** The pin of a release, from the text of each platform's checksum file. Throws when a file is not listed, or when two platforms list different notices. */
export function pinFromChecksums(version: string, texts: Readonly<Record<TimberTarget, string>>, notices: readonly string[]): TimberPin {
	const sums = new Map(TIMBER_TARGETS.map(target => [target, readChecksums(texts[target])] as const));
	const listed = (target: TimberTarget, name: string) => {
		const sum = sums.get(target)!.get(name);
		if (sum === undefined) throw new Error(`${sumsFileName(target)} of Timber ${version} does not list ${name}.`);
		return sum;
	};
	const notice = (name: string) => {
		const found = new Set(TIMBER_TARGETS.map(target => listed(target, name)));
		if (found.size !== 1) throw new Error(`The platforms of Timber ${version} do not ship the same ${name}.`);
		return [...found][0]!;
	};
	return readTimberPin({
		version,
		binaries: Object.fromEntries(TIMBER_TARGETS.map(target => [target, listed(target, releaseBinaryName(version, target))])),
		notices: Object.fromEntries(notices.map(name => [name, notice(name)])),
	});
}

/** Read the checksum files of a published release, and answer its pin. */
export async function fetchReleasePin(version: string, notices: readonly string[], fetcher: typeof fetch = fetch): Promise<TimberPin> {
	const texts = await Promise.all(TIMBER_TARGETS.map(async target => {
		const url = releaseFileUrl(version, sumsFileName(target));
		const response = await fetcher(url, { redirect: "follow" });
		if (!response.ok) throw new Error(`Could not download ${url}: HTTP ${response.status}.`);
		return [target, await response.text()] as const;
	}));
	return pinFromChecksums(version, Object.fromEntries(texts) as Record<TimberTarget, string>, notices);
}

/** Why a release of the app cannot ship the pinned Timber, or null when it is the newest release. An unknown newest release is a reason too. */
export function stalePinProblem(pinned: string, newest: string | null): string | null {
	if (newest === null) return "Could not read the newest Timber release from GitHub, so the pin cannot be checked. Run this again.";
	if (pinned === newest) return null;
	return `The app bundles Timber ${pinned}, but the newest release is ${newest}. Run "bun run pin:timber", and merge the change before tagging (docs/releasing.md).`;
}

async function check(): Promise<string> {
	const problem = stalePinProblem(TIMBER_PIN.version, await lookUpLatestRelease(fetch, LOOKUP_TIMEOUT_MS));
	if (problem !== null) throw new Error(problem);
	return `The app bundles Timber ${TIMBER_PIN.version}, the newest release.`;
}

async function raise(asked: string | undefined): Promise<string> {
	const version = asked ?? await lookUpLatestRelease(fetch, LOOKUP_TIMEOUT_MS);
	if (version === null) throw new Error("Could not read the newest Timber release from GitHub. Run this again, or name a version.");
	const pin = await fetchReleasePin(version, Object.keys(TIMBER_PIN.notices));
	await Bun.write(join(import.meta.dir, "../timber-pin.json"), `${JSON.stringify(pin, null, "\t")}\n`);
	const changed = Object.keys(pin.notices).filter(name => pin.notices[name] !== TIMBER_PIN.notices[name]);
	const read = changed.length === 0 ? "" : ` ${changed.join(" and ")} changed: read it again (docs/releasing.md).`;
	return `timber-pin.json went from Timber ${TIMBER_PIN.version} to ${pin.version}.${read}`;
}

if (import.meta.main) {
	const argument = process.argv[2];
	try {
		console.log(await (argument === "--check" ? check() : raise(argument)));
	} catch (error) {
		console.error(messageOf(error));
		process.exit(1);
	}
}
