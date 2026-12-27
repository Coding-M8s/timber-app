import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { type QuestionTaps, readQuestionTaps, showsQuestion, targetAt, tapsQuestionsOf } from "../src/shared/question-taps";
import type { AgentId } from "../src/shared/agent-registry";
import type { StatusKind } from "../src/shared/program-status";

/** Screens of the agents' questions as their own programs drew them (issue 1209), and of the buttons' tests. */
const FOLDERS = ["agent-question-taps", "agent-questions"].map(name => join(import.meta.dir, "fixtures", name));

interface Recording {
	agent: AgentId;
	kind: StatusKind | "none";
	screen: string[];
	cursor: [number, number];
	looks?: string[];
}

const files = FOLDERS.flatMap(folder => readdirSync(folder).map(file => join(folder, file)));
const recording = (name: string): Recording => JSON.parse(readFileSync(files.find(path => basename(path) === `${name}.json`)!, "utf8"));
const screenOf = ({ screen: rows, cursor: [x, y], looks }: Recording) => ({ rows, cursor: { x, y }, ...(looks === undefined ? {} : { looks }) });

function read(name: string, rows?: (rows: string[]) => string[]): QuestionTaps | null {
	const recorded = recording(name);
	const screen = screenOf(recorded);
	return readQuestionTaps(recorded.agent, recorded.kind === "none" ? "permission" : recorded.kind, rows ? { ...screen, rows: rows(screen.rows) } : screen);
}

const ARROWS: Record<string, string> = { "\x1b[A": "↑", "\x1b[B": "↓" };

/** A target as one word: its name, what a tap sends next, `!` when that answers, and `…` when it takes typed text. */
const word = (target: QuestionTaps["targets"][number]) => `${target.name}=${target.arrow === null ? JSON.stringify(target.key) : ARROWS[target.arrow]}${target.answers ? "!" : ""}${target.types ? "…" : ""}`;
const words = (name: string) => {
	const taps = read(name);
	return taps === null ? null : taps.field ? "field" : taps.targets.map(word).join(" ");
};

test("takes no tap when Claude Code's last choice is not the one for typed text (issue 1209)", () => {
	const after = (pattern: RegExp, added: string) => (rows: string[]) => rows.flatMap(line => pattern.test(line) ? [line, added] : [line]);
	expect(read("claude-question", after(/3\. Type something else/, "    4. Chat about this"))).toBeNull();
	expect(read("claude-multi", after(/3\. \[ \] Type something else/, "    4. [ ] Chat about this"))).toBeNull();
	expect(read("claude-question", rows => rows.map(line => line.replace("Type something else", "Chat about this")))).toBeNull();
});

test("offers no other choice while the person's text is in a question's open field (issue 1209)", () => {
	const typed = read("claude-question-typing", rows => rows.map(line => line.replace("Type something else", "my own answer")))!;
	expect([typed.field, typed.targets.map(target => target.name)]).toEqual([true, ["type"]]);
	expect(read("claude-question-typing")!.targets.length).toBeGreaterThan(1);
});

test("asks for a screen's looks only where a reader reads them", () => {
	const recorded = recording("claude-question");
	let asked = 0;
	readQuestionTaps("claude", "question", { rows: recorded.screen, cursor: screenOf(recorded).cursor, get looks() { return asked += 1, []; } });
	expect(asked).toBe(0);
});

/** Every recording, with what a tap does on it. Null is a screen no tap does anything on. */
const EXPECTED: Record<string, string | null> = {
	"claude-mix-first": `1="1" 2="2" type=↓… submit=↓!`,
	"claude-mix-next-marked": `1=↑ 2=↑ type=↑… submit="\\r"!`,
	"claude-mix-second-field": "field",
	"claude-mix-second": `1="1"! 2="2"! type=↓…`,
	"claude-mix-submit": `1="1"! 2="2"!`,
	"claude-multi": `1="1" 2="2" type=↓… submit=↓!`,
	"claude-multi-field": "field",
	"claude-multi-field-typed": "field",
	"claude-multi-narrow": `1="1" 2="2" 3="3" type=↓… submit=↓!`,
	"claude-multi-select": `1="1" 2="2" type=↓… submit=↓!`,
	"claude-multi-submit-marked": `1=↑ 2=↑ type=↑… submit="\\r"!`,
	"claude-multi-ticked": `1="1" 2="2" type=↓… submit=↓!`,
	"claude-multi-typed-away": `1="1" 2="2" type=↓… submit=↓!`,
	"claude-trust": `trust:No, exit="\\r"! trust:Yes, I trust this folder=↓!`,
	"claude-trust-narrow": `trust:No, exit="\\r"! trust:Yes, I trust this folder=↓!`,
	"claude-trust-no": `trust:No, exit="\\r"! trust:Yes, I trust this folder=↓!`,
	"claude-trust-yes": `trust:No, exit=↑! trust:Yes, I trust this folder="\\r"!`,
	"claude-edit": `1="1"! 2="2"! 3="3"!`,
	"claude-edit-cut-off": null,
	"claude-edit-cut-off-moved": null,
	"claude-done": null,
	"claude-permission": `1="1"! 2="2"! 3="3"! 4="4"!`,
	"claude-permission-amend": null,
	"claude-permission-classic": `1="1"! 2="2"! 3="3"! 4="4"!`,
	"claude-plan": `1="1"! 2="2"! type=↓…`,
	"claude-plan-typing": "field",
	"claude-question": `1="1"! 2="2"! type=↓…`,
	"claude-question-narrow": `1="1"! 2="2"! 3="3"! type=↓…`,
	"claude-question-typing": "field",
	"claude-questions-first": `1="1"! 2="2"! type=↓…`,
	"claude-questions-second": `1="1"! 2="2"! type=↓…`,
	"claude-questions-submit": `1="1"! 2="2"!`,
	"codex-permission": `1="1"! 2="2"! 3="3"!`,
	"codex-permission-narrow": `1="1"! 2="2"! 3="3"!`,
	"codex-question": `1="1"! 2="2"! 3="3"!`,
	"codex-question-moved": `1="1"! 2="2"! 3="3"!`,
	"codex-question-notes": null,
	"codex-questions-first": `1="1"! 2="2"! 3="3"!`,
	"codex-questions-second": `1="1"! 2="2"! 3="3"!`,
	"grok-mix-first": `1="1" 2="2" type="z"…`,
	"grok-mix-multi": `1="1" 2="2" type="z"…`,
	"grok-mix-multi-field": "field",
	"grok-mix-multi-ticked": `1="1" 2="2" type="z"… submit="\\r"!`,
	"grok-mix-multi-typed-away": `1="1" 2="2" type="z"… submit="\\r"!`,
	// Its mark is on the typed row, where a digit goes into the text.
	"grok-mix-multi-typed-marked": `type="\\r"…`,
	"grok-mix-second": `1="1"! 2="2"! type="z"…`,
	"grok-multi-narrow": `1="1" type="z"…`,
	// Not covered: its permission dialog.
	"grok-permission": null,
	"grok-question": `1="1"! 2="2"! type="z"…`,
	"grok-question-field": "field",
	"grok-question-field-left": `type="\\r"…`,
	"grok-question-type-marked": `type="\\r"…`,
	"opencode-confirm-narrow": `tab="\\t" submit="\\r"!`,
	"opencode-mix-confirm": `tab="\\t" submit="\\r"!`,
	"opencode-mix-first": `1="1" 2="2" type="3"… tab="\\t"`,
	"opencode-mix-first-ticked": `1="1" 2="2" type="3"… tab="\\t"`,
	"opencode-mix-second": `1="1"! 2="2"! type="3"… tab="\\t"`,
	"opencode-mix-second-answered": `1="1"! 2="2"! type="3"… tab="\\t"`,
	"opencode-mix-second-answered-moved": `tab="\\t"`,
	"opencode-multi": `1="1" 2="2" type="3"… tab="\\t"`,
	"opencode-multi-confirm": `tab="\\t" submit="\\r"!`,
	"opencode-multi-field": "field",
	// Its foot wraps to two rows.
	"opencode-multi-narrow": null,
	"opencode-multi-ticked": `1="1" 2="2" type="3"… tab="\\t"`,
	"opencode-multi-type-marked": `tab="\\t"`,
	"opencode-multi-typed": `1="1" 2="2" type="3"… tab="\\t"`,
	"opencode-question": `1="1"! 2="2"! type="3"…`,
	"opencode-question-field": "field",
	"opencode-question-second-marked": `1="1"! 2="2"! type="3"…`,
	"opencode-question-type-marked": "",
};

describe("where a tap answers a question (issue 1209)", () => {
	test("on every recorded screen", () => {
		const found = Object.fromEntries(files.map(path => basename(path, ".json")).map(name => [name, words(name)]));
		expect(found).toEqual(EXPECTED);
	});

	test("a choice covers its rows, and nothing outside them takes a tap", () => {
		const taps = read("claude-permission")!;
		const rows = recording("claude-permission").screen;
		const yes = rows.findIndex(row => row.includes("1. Yes"));
		expect(targetAt(taps, { row: yes, col: 5 })?.name).toBe("1");
		expect(targetAt(taps, { row: yes - 1, col: 5 })).toBeNull();
		expect(targetAt(taps, { row: rows.length - 1, col: 5 })).toBeNull();
		// A label over several rows.
		const narrow = read("claude-question-narrow")!;
		expect([23, 26].map(row => targetAt(narrow, { row, col: 5 })?.name)).toEqual(["1", "1"]);
	});

	test("ticking a box, moving the mark and typing do not make it another question; another question does", () => {
		const id = (name: string) => read(name)!.id;
		expect(["claude-multi-ticked", "claude-multi-submit-marked", "claude-multi-typed-away"].map(id)).toEqual(Array(3).fill(id("claude-multi")));
		expect(id("claude-mix-next-marked")).toBe(id("claude-mix-first"));
		expect(id("claude-mix-second")).not.toBe(id("claude-mix-first"));
		expect(["grok-mix-multi-ticked", "grok-mix-multi-typed-away"].map(id)).toEqual(Array(2).fill(id("grok-mix-first")));
		expect(["opencode-multi-ticked", "opencode-multi-typed"].map(id)).toEqual(Array(2).fill(id("opencode-multi")));
		expect(id("claude-trust-yes")).toBe(id("claude-trust-no"));
	});

	test("what a choice shows says its box, and Submit every box", () => {
		const seen = (name: string) => read(name)!.targets.map(target => target.seen);
		expect(seen("claude-multi-ticked")[1]).not.toBe(seen("claude-multi")[1]);
		expect(seen("claude-multi-ticked")[3]).not.toBe(seen("claude-multi")[3]);
		expect(seen("claude-multi-ticked")[0]).toBe(seen("claude-multi")[0]);
	});

	test("a screen with anything more under the question, or with its foot gone, takes no tap", () => {
		for (const name of ["claude-trust", "claude-multi", "grok-question", "opencode-question", "codex-permission"]) {
			expect(read(name, rows => [...rows, "$ "])).toBeNull();
			expect(read(name, rows => rows.map(row => row.replace(/esc|enter/gi, "---")))).toBeNull();
		}
	});

	test("a numbered line of a card's own words is no choice, and a card with a number left out takes no tap", () => {
		for (const [name, mark] of [["opencode-question", "  "], ["grok-question", ""]] as const) {
			const listed = read(name, rows => {
				const asked = rows.findIndex(line => line.includes("Which color"));
				const digit = name === "grok-question" ? "1 (○)" : "1.";
				return [...rows.slice(0, 1), ...rows.slice(2, asked + 1), `  ┃${mark}${digit} Alpha first`, ...rows.slice(asked + 1)];
			})!;
			expect(listed.targets.map(target => target.name)).toEqual(["1", "2", "type"]);
			const gap = read(name, rows => rows.map(line => line.replace(/┃(\s+)2([. ])/, "┃$13$2")));
			expect(gap).toBeNull();
		}
	});

	test("a plan is read whatever editor its foot offers", () => {
		const other = read("claude-plan", rows => rows.map(line => line.replace("edit in VS Code", "edit in Vim")))!;
		expect(other.targets.map(word)).toEqual(read("claude-plan")!.targets.map(word));
		const typing = read("claude-plan-typing", rows => rows.map(line => line.replace("edit in VS Code", "edit in Vim")));
		expect(typing?.field).toBe(true);
	});

	test("a dialog that is not read is still known to ask, so that no click goes to it", () => {
		for (const name of ["grok-permission", "claude-edit-cut-off", "claude-permission-amend", "codex-question-notes", "opencode-multi-narrow"]) {
			expect([name, showsQuestion(recording(name).agent, screenOf(recording(name)))]).toEqual([name, true]);
		}
		// The narrow card as one with a single answer would draw it, with no boxes. Made from the recording, not recorded.
		const narrow = screenOf(recording("opencode-multi-narrow"));
		const single = { ...narrow, rows: narrow.rows.map(row => row.replace("[ ] ", "").replace("toggle", "submit")) };
		expect(readQuestionTaps("opencode", "question", single)).toBeNull();
		expect(showsQuestion("opencode", single)).toBe(true);
	});

	test("OpenCode's digits need the colors that tell its typed row is not marked", () => {
		const recorded = recording("opencode-question");
		expect(readQuestionTaps("opencode", "question", { ...screenOf(recorded), looks: [] })?.targets).toEqual([]);
	});

	test("a question is known on a screen before the agent says that it waits", () => {
		const shows = (name: string) => showsQuestion(recording(name).agent, screenOf(recording(name)));
		expect([shows("claude-trust"), shows("claude-plan-typing"), shows("grok-mix-multi-field"), shows("claude-done")]).toEqual([true, true, true, false]);
		expect(showsQuestion(undefined, screenOf(recording("claude-trust")))).toBe(false);
	});

	test("only the agents that were recorded", () => {
		expect((["claude", "codex", "grok", "opencode", "cursor", "gemini", "copilot"] as AgentId[]).map(tapsQuestionsOf)).toEqual([true, true, true, true, false, false, false]);
		expect(tapsQuestionsOf(undefined)).toBe(false);
	});
});
