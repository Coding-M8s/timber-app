import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SleepingRow } from "../src/phone/screens/SleepingSessions";
import type { SleepingSession } from "../src/shared/sleeping-sessions";

/* One sleeping session's row on the phone (issue 1221). */

const asleep: SleepingSession = { index: 2, key: "k", name: "Docs", agent: "Codex", program: "codex", what: "Codex, back in its conversation", note: "Start opens it again.", lost: false, command: "codex resume 1", problem: null };
const row = (change: Partial<SleepingSession> = {}, more: { starting?: boolean; busy?: boolean; connected?: boolean; failure?: string } = {}) => renderToStaticMarkup(
	<SleepingRow session={{ ...asleep, ...change }} starting={more.starting ?? false} busy={more.busy ?? false} connected={more.connected ?? true} failure={more.failure} onWake={() => {}} onFresh={() => {}} />,
);

describe("a sleeping session's row", () => {
	test("says what starts and the command, and is on", () => {
		const markup = row();
		expect(markup).toContain("Codex, back in its conversation");
		expect(markup).toContain("codex resume 1");
		expect(markup).not.toMatch(/disabled|Start fresh|was not found/);
	});

	test("says a conversation that is gone, and that it is starting", () => {
		expect(row({ lost: true, note: "The saved conversation was not found." })).toContain("The saved conversation was not found.");
		expect(row({}, { starting: true, busy: true })).toContain("Starting…");
	});

	test("one that cannot start, or whose start failed, says why and offers a fresh start", () => {
		const cannot = row({ program: null, command: null, problem: "No such agent." });
		expect(cannot).toContain("No such agent.");
		expect(cannot).toContain("Start fresh");
		expect(cannot).toContain("disabled");
		expect(cannot).not.toContain("asleep-command");
		expect(row({ program: null, agent: null }, { failure: "It did not start." })).toContain("It did not start.");
	});

	test("is off with no connection", () => {
		expect(row({}, { connected: false })).toContain("disabled");
	});
});
