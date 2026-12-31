import { describe, expect, test } from "bun:test";
import { memoryDrafts } from "../src/phone/file-drafts";
import { Terminal } from "@xterm/xterm";
import { ASK_AGAIN_MS, ASK_LAST_MS, asksForSecret, createAskTimes, textBeforeCursor } from "../src/phone/hidden-input";
import { KEPT_TYPING_MS, createKeptTyping, editedText } from "../src/phone/kept-typing";
import { DEMO_KEPT_WORDS, addDemoWords } from "../src/phone/use-kept-typing";

/* Issue 1165: what is typed while the phone is not connected, as this phone keeps it. */

const add = (text: string) => ({ gone: "", text });

describe("the words kept", () => {
	test("are each session's own, and are there for the next page", () => {
		const storage = memoryDrafts();
		const typing = createKeptTyping(storage);
		typing.edit("one", add("hello"));
		typing.edit("two", add("other"));
		const next = createKeptTyping(storage);
		expect([next.read("one"), next.read("two"), next.read("three")]).toEqual(["hello", "other", ""]);
	});

	test("are taken once, also by a second tab", () => {
		const storage = memoryDrafts();
		const [first, second] = [createKeptTyping(storage), createKeptTyping(storage)];
		first.edit("one", add("hello"));
		expect(second.read("one")).toBe("hello");
		expect(first.take("one")).toBe("hello");
		expect([first.take("one"), second.take("one"), storage.names()]).toEqual(["", "", []]);
	});

	test("go with clear, after a week, and when they are no words of ours", () => {
		const storage = memoryDrafts();
		createKeptTyping(storage, () => 0).edit("old", add("a"));
		createKeptTyping(storage, () => 1000).edit("new", add("b"));
		storage.set("odd", "{");
		const typing = createKeptTyping(storage, () => KEPT_TYPING_MS + 1);
		expect(storage.names()).toEqual(["new"]);
		typing.clear();
		expect(storage.names()).toEqual([]);
	});

	test("last for the visit where the phone keeps nothing, and say so", () => {
		const typing = createKeptTyping({ ...memoryDrafts(), set: () => false });
		expect(typing.unsaved()).toBe(false);
		typing.edit("one", add("hel"));
		typing.edit("one", add("lo"));
		expect([typing.read("one"), typing.unsaved()]).toEqual(["hello", true]);
		typing.clear();
		expect([typing.read("one"), typing.unsaved()]).toEqual(["", false]);
	});

	test("tell who listens of each change", () => {
		const typing = createKeptTyping(memoryDrafts());
		let heard = 0;
		const stop = typing.subscribe(() => void (heard += 1));
		typing.edit("one", add("a"));
		typing.take("one");
		stop();
		typing.edit("one", add("a"));
		expect(heard).toBe(2);
	});

	test("lose whole characters at their end, and take no line break or control character", () => {
		expect(editedText("ab👨‍👩‍👧", { gone: " ", text: "" })).toBe("ab");
		expect(editedText("ab", { gone: "abc", text: "x" })).toBe("x");
		expect(editedText("", add("a\r\nb\x1b[A\x03"))).toBe("a b[A");
	});
});

test("the demo's first agent has words waiting", () => {
	const typing = createKeptTyping(memoryDrafts());
	expect(addDemoWords(typing, [{ id: "a", kind: "terminal" }])).toBe(false);
	expect(addDemoWords(typing, [{ id: "a", kind: "terminal" }, { id: "b", kind: "agent" }])).toBe(true);
	expect([typing.read("a"), typing.read("b")]).toEqual(["", DEMO_KEPT_WORDS]);
});

test("a prompt for a password or a code is known by the text before the cursor", () => {
	for (const asks of ["[sudo] password for bob: ", "Password: ", "Password: ****", "Enter passphrase for key '/home/bob/.ssh/id': ", "Password for 'https://bob@example.com': ", "Passcode or option (1-2): ", "Enter PIN:", "Verification code: ", "GitHub token?"]) expect([asks, asksForSecret(asks)]).toEqual([asks, true]);
	for (const plain of ["", "$ ", "bob@desk:~/token$ ", "> fix the password field", "Continue? [y/N] ", "Opinion: "]) expect([plain, asksForSecret(plain)]).toEqual([plain, false]);
});

test("Windows' password prompts are known by their words, since its console mode cannot tell them (issue 1598)", () => {
	// As a ConPTY session drew them on Windows 11: Python's getpass, Read-Host -AsSecureString, runas, both ssh-keygens, and Git.
	for (const asks of ["Password: ", "Enter the password for bob: ", "Enter passphrase: ", "Enter passphrase for \"k1\": ", "Password for 'https://bob@example.invalid': "]) expect([asks, asksForSecret(asks)]).toEqual([asks, true]);
	for (const plain of ["C:\\Users\\bob>", "PS C:\\Users\\bob> ", "Press any key to continue . . . ", "[Y,N]?", "Name: ", "Username for 'https://example.invalid': "]) expect([plain, asksForSecret(plain)]).toEqual([plain, false]);
});

test("a prompt that wraps is read whole, whether the terminal or a multiplexer wrapped it, and a line before it is not", async () => {
	const before = async (cols: number, data: string) => {
		const terminal = new Terminal({ cols, rows: 6, allowProposedApi: true });
		await new Promise<void>(done => terminal.write(data, done));
		return textBeforeCursor(terminal);
	};
	const prompt = "Password for 'https://somebody-long@example.com': ";
	for (const cols of [20, 40, 45, prompt.length - 1, prompt.length, 80]) {
		const text = await before(cols, `Password: old\r\n${prompt}`);
		expect([cols, text.trimEnd(), asksForSecret(text)]).toEqual([cols, prompt.trimEnd(), true]);
	}
	expect(await before(10, "Enter PINs\x1b[2;1Hfor it: ")).toBe("Enter PINsfor it: ");
	expect(await before(40, "Password: \r\n$ ")).toBe("$ ");
});

test("the desktop is asked at most every half second while output comes, and once more after the last of it", () => {
	let now = 0;
	let timers: { at: number; run: () => void }[] = [];
	const asked: number[] = [];
	const times = createAskTimes(() => void asked.push(now), (milliseconds, run) => {
		const timer = { at: now + milliseconds, run };
		timers.push(timer);
		return () => void (timers = timers.filter(each => each !== timer));
	});
	const until = (end: number) => {
		for (; now < end; now += 10) for (const timer of timers.filter(each => each.at <= now)) {
			timers = timers.filter(each => each !== timer);
			timer.run();
		}
	};
	times.output();
	until(460);
	times.output();
	until(5000);
	expect(asked).toEqual([ASK_AGAIN_MS, 460 + ASK_LAST_MS]);
	times.output();
	times.stop();
	until(9000);
	expect(asked).toHaveLength(2);
});
