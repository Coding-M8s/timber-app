import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { powershellLine, powershellString } from "../src/shared/powershell-line";
import { DEFAULT_DONE_OPTIONS, donePreviewArguments } from "../src/shared/timber-done";

const LEGACY = "& { $PSNativeCommandArgumentPassing = 'Legacy'; ";

describe("a command as one line of PowerShell", () => {
	test("words PowerShell takes as they are stay bare, a Windows path among them", () => {
		expect(powershellLine(["timber", "new", "--no-setup", "--", "feat/lock-test"])).toBe("timber new --no-setup -- feat/lock-test");
		expect(powershellLine(["code", "C:\\work\\alpha", "C:\\work\\"])).toBe("code C:\\work\\alpha C:\\work\\");
		expect(powershellLine(["git", "commit", "-F", "-"])).toBe("git commit -F -");
		expect(powershellLine(["x", "50%", "%PATH%", "--base=origin/main", "-1"])).toBe("x 50% %PATH% --base=origin/main -1");
		expect(powershellLine([])).toBe("");
	});

	test("spaces and the characters PowerShell reads go in single quotes, as they are", () => {
		expect(powershellLine(["x", "a b", "a&b", "$HOME", "`n", "a;b", "(a)", "{a}", "a|b", "<a>", "@a", "#a", "a,b", "~", "*"]))
			.toBe("x 'a b' 'a&b' '$HOME' '`n' 'a;b' '(a)' '{a}' 'a|b' '<a>' '@a' '#a' 'a,b' '~' '*'");
	});

	test("a single quote is doubled, straight or curly", () => {
		expect(powershellString("it's")).toBe("'it''s'");
		expect(powershellString("\u2018a\u2019 \u201Ab\u201B")).toBe("'\u2018\u2018a\u2019\u2019 \u201A\u201Ab\u201B\u201B'");
	});

	test("an option PowerShell would split or stop at is quoted", () => {
		expect(powershellLine(["x", "-a.b", "-a:b", "--a.b=c", "--%x"])).toBe("x '-a.b' '-a:b' --a.b=c '--%x'");
	});

	test("a quoted executable runs with the call operator", () => {
		expect(powershellLine(["C:\\Program Files\\it's\\x.exe", "a"])).toBe("& 'C:\\Program Files\\it''s\\x.exe' a");
		expect(powershellLine(["C:\\bin\\x.exe", "a"])).toBe("C:\\bin\\x.exe a");
		expect(powershellLine(["7z", "a"])).toBe("& '7z' a");
	});

	test("an empty argument, a double quote, and a backslash that ends a word with a space are passed the old way", () => {
		expect(powershellLine(["x", ""])).toBe(`${LEGACY}x '""' }`);
		expect(powershellLine(["x", "say \"hi\" now", "a b"])).toBe(`${LEGACY}x 'say \\"hi\\" now' 'a b' }`);
		expect(powershellLine(["x", "a\\\"b"])).toBe(`${LEGACY}x 'a\\\\\\"b' }`);
		expect(powershellLine(["x", "C:\\a b\\"])).toBe(`${LEGACY}x '"C:\\a b\\\\"' }`);
		expect(powershellLine(["x", "--%"])).toBe(`${LEGACY}x '"--%"' }`);
		expect(powershellLine(["C:\\a b\\x.exe", ""])).toBe(`${LEGACY}& 'C:\\a b\\x.exe' '""' }`);
	});

	test("a placeholder stays as it is", () => {
		expect(powershellLine(["timber", "<temporary file>", "<other>"], ["<temporary file>"])).toBe("timber <temporary file> '<other>'");
	});
});

const CASES: readonly (readonly string[])[] = [
	["plain", "--no-setup", "feat/lock-test", "C:\\work\\alpha", "C:\\work\\"],
	["feat/lock test", "C:\\my work\\feat lock"],
	["it's", "\u2018a\u2019 \u201Ab\u201B", "'"],
	["say \"hi\" now", "a\"b", "\"", "\\\"", "a\\\\\"b", "model=\"high\""],
	["a&b", "a & b", "&&", "|", ";", "a;b"],
	["%PATH%", "100% of 5%", "%"],
	["$HOME", "$(whoami)", "`n", "a`b", "@a", "@(1)", "#a", "a,b", "{a}", "(a)", "<a>", "2>x", "~", "*", "?"],
	[""], ["", "a", ""],
	["C:\\my work\\", "\\\\server\\a share\\\\"],
	["-F", "-", "--", "-a.b", "-a:b", "-x:", "--title=a.b", "--%", "--%x", "-1", "1kb", "0x10", "1..3"],
	["line one\nline \"two\"", "\u0107ma \u2013 \u{1F600}"],
	donePreviewArguments("C:\\my work\\it's (1) & more", DEFAULT_DONE_OPTIONS),
];

/** Windows PowerShell, and PowerShell 7 where it is installed. */
const shells = process.platform === "win32" ? ["powershell.exe", "pwsh.exe"].filter(name => Bun.which(name) !== null) : [];

describe.skipIf(process.platform !== "win32")("run by a real PowerShell", () => {
	const root = mkdtempSync(join(tmpdir(), "powershell-line-"));
	afterAll(() => rmSync(root, { recursive: true, force: true }));
	// Bun, in a folder whose name needs quoting.
	const folder = join(root, "it's a (folder) & more");
	symlinkSync(dirname(process.execPath), folder, "junction");
	const program = [join(folder, basename(process.execPath)), join(root, "print.js")];
	// The first argument is a word of the test's own: Bun takes a leading `--` for itself.
	writeFileSync(program[1]!, "console.log(JSON.stringify(process.argv.slice(3)));\n");

	/** What the program got for each command, all run by one PowerShell. */
	function received(shell: string, commands: readonly (readonly string[])[]): unknown[] {
		const lines = commands.map(args => powershellLine([...program, "first", ...args]));
		const script = ["$ProgressPreference = 'SilentlyContinue'", "[Console]::OutputEncoding = [Text.Encoding]::UTF8", ...lines].join("\n");
		const run = Bun.spawnSync([shell, "-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")]);
		expect(run.stderr.toString()).toBe("");
		return run.stdout.toString().trim().split(/\r?\n/).map(line => JSON.parse(line) as unknown);
	}

	test.each(shells)("%s starts the program with the same arguments", shell => {
		expect(received(shell, CASES)).toEqual(CASES.map(args => [...args]));
	});

	test("Windows PowerShell 5.1 splits a word whose every space follows an odd number of double quotes", () => {
		expect(received("powershell.exe", [["\"a b\""]])).toEqual([["\"a", "b\""]]);
	});
});
