import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeWithGh } from "../src/bun/landing-close";

/* Closing a landed branch's pull request (issue 1552), with a stand-in for `gh`: no host is asked. */

const folder = mkdtempSync(join(tmpdir(), "timber-close-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** An environment whose `gh` is this shell script. */
function withGh(name: string, script: string): Record<string, string> {
	const bin = mkdtempSync(join(folder, `${name}-`));
	writeFileSync(join(bin, "gh"), `#!/bin/sh\n${script}\n`);
	chmodSync(join(bin, "gh"), 0o755);
	return { PATH: `${bin}:/usr/bin:/bin` };
}

// The stand-in is a shell script, which Windows does not run (issue 1627).
describe.skipIf(process.platform === "win32")("closing with gh", () => {
	test("it gets the arguments as given, in the repository's folder, with prompts off", async () => {
		const said = join(folder, "said");
		const environment = withGh("fine", `printf '%s\\n' "$PWD" "$GH_PROMPT_DISABLED" "$@" > '${said}'`);
		expect(await closeWithGh(folder, ["pr", "close", "7", "--comment", "a b; c"], environment)).toBeNull();
		expect(readFileSync(said, "utf8").trim().split("\n").slice(1)).toEqual(["1", "pr", "close", "7", "--comment", "a b; c"]);
	});

	test("a failure is told in gh's words, or by its code when it says nothing", async () => {
		expect(await closeWithGh(folder, ["pr", "close", "7"], withGh("said", "echo 'no such pull request' >&2; exit 1"))).toBe("no such pull request");
		expect(await closeWithGh(folder, ["pr", "close", "7"], withGh("silent", "exit 3"))).toBe("gh exited with code 3.");
	});

	test("a gh that cannot be run is told, not thrown", async () => {
		expect(await closeWithGh(join(folder, "not-there"), ["pr", "close", "7"], withGh("unused", "exit 0"))).toContain("could not be run");
	});
});
