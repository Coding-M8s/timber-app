import { expect, test } from "bun:test";
import { hiddenIn, hidesInput } from "../src/bun/hidden-input";

/* Issue 1165: whether a terminal's program hides what is typed. */

test("a line read with no echo is hidden; a plain line, a shell's own editing, and nothing are not", () => {
	expect(hiddenIn("isig icanon iexten -echo echoe")).toBe(true);
	expect(hiddenIn("lflags: icanon isig iexten -echo echoe\n\t-echonl;")).toBe(true);
	expect(hiddenIn("isig icanon iexten echo echoe")).toBe(false);
	expect(hiddenIn("isig -icanon iexten -echo echoe")).toBe(false);
	expect(hiddenIn("")).toBe(false);
});

test("nothing is asked where there is no process, or no terminal settings to read", async () => {
	expect(await hidesInput(undefined)).toBe(false);
	expect(await hidesInput(0)).toBe(false);
	expect(await hidesInput(process.pid, "win32")).toBe(false);
});

test.skipIf(process.platform === "win32")("a real terminal is asked: hidden while a program reads a password, and not before", async () => {
	let output = "";
	const heard: { text: string; go: () => void }[] = [];
	const child = Bun.spawn(["sh", "-c", "echo first; read a; stty -echo; echo second; read b"], {
		terminal: {
			cols: 80, rows: 24,
			data(_terminal, bytes) {
				output += new TextDecoder().decode(bytes);
				for (const wait of heard) if (output.includes(wait.text)) wait.go();
			},
		},
	});
	const says = (text: string) => new Promise<void>(go => {
		heard.push({ text, go });
		if (output.includes(text)) go();
	});
	await says("first");
	expect(await hidesInput(child.pid)).toBe(false);
	child.terminal!.write("x\n");
	await says("second");
	expect(await hidesInput(child.pid)).toBe(true);
	child.kill("SIGKILL");
	await child.exited;
});
