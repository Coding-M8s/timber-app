import { describe, expect, test } from "bun:test";
import { type Captured, checkOutcome } from "../src/bun/timber-settings";
import { createOutputCapture } from "../src/shared/captured-output";

const COMMAND = "timber __app-config check github --scope global --input-file <settings draft>";

function captured(stdout: string, exitCode: number | null, stderrText = "", stopped = false): Captured {
	const errors = createOutputCapture();
	errors.add(new TextEncoder().encode(stderrText));
	return { stdout, stderr: errors.finish(), exitCode, stopped };
}

const answer = (ok: boolean) => JSON.stringify({ schemaVersion: 1, integration: "github", ok, source: "github-cli", account: "sample-user", diagnostic: null });

describe("what a check that ran came to", () => {
	test("an answer that goes with the exit is the check", () => {
		expect(checkOutcome(COMMAND, captured(answer(true), 0), "github")).toEqual({ outcome: "checked", command: COMMAND, check: { integration: "github", ok: true, source: "github-cli", account: "sample-user", diagnostic: null } });
		expect(checkOutcome(COMMAND, captured(answer(false), 1), "github")).toMatchObject({ outcome: "checked", check: { ok: false } });
	});

	test("a stopped check says how long the app waits", () => {
		const result = checkOutcome(COMMAND, captured("", null, "partial", true), "github");
		expect(result).toMatchObject({ outcome: "failed", failure: { command: COMMAND, diagnostic: "The check was stopped before it finished. The app waits 30 seconds for it. Nothing was saved." } });
	});

	test("an answer that does not go with the exit, or cannot be read, fails", () => {
		expect(checkOutcome(COMMAND, captured(answer(false), 0), "github")).toMatchObject({ outcome: "failed", failure: { diagnostic: "Timber's answer does not go with how it exited." } });
		expect(checkOutcome(COMMAND, captured("nope", 1), "github")).toMatchObject({ outcome: "failed", failure: { diagnostic: expect.stringContaining("it is not JSON") } });
	});

	test("exit 1 with nothing printed, or another exit, is Timber's refusal", () => {
		expect(checkOutcome(COMMAND, captured("", 1, "error: no such integration\n"), "github")).toEqual({ outcome: "failed", failure: { command: COMMAND, diagnostic: "no such integration", output: null } });
		expect(checkOutcome(COMMAND, captured(answer(true), 2, "error: usage\n"), "github")).toMatchObject({ outcome: "failed", failure: { diagnostic: "usage" } });
	});
});
