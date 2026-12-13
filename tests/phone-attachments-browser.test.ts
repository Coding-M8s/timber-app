import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { phoneHandlers } from "../src/bun/phone-handlers";
import { type PhonePairing, createPhonePairing } from "../src/bun/phone-pairing";
import { type PhoneUploadStore, createPhoneUploads } from "../src/bun/phone-uploads";
import type { PseudoTerminal, StartPseudoTerminal } from "../src/bun/pseudo-terminal";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import { BLOCKED_BY_FAILURE, BLOCKED_BY_UPLOAD } from "../src/phone/attachments";
import { CANNOT_OPEN_HEIC } from "../src/phone/photo";
import type { Repository, Worktree } from "../src/shared/model";
import { MAX_MESSAGE_BYTES } from "../src/shared/phone/protocol";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { noFileChanges, noSyncSources, otherReads } from "./support/phone";

/*
 * Issue 866 end to end: the phone page as it ships, served by the real bridge on 127.0.0.1, over the real store of
 * attached files in a temporary folder and the main process's own terminal sessions with a stand-in pseudo terminal
 * that records what is typed. Files are put in the page's own inputs, since headless Chrome has no file picker.
 */

setDefaultTimeout(60_000);

const projectRoot = resolve(import.meta.dirname, "..");
let root: string;
let pageFolder: string;
let uploadsFolder: string;
let repository: Repository;
let terminals: TerminalSessions;
let uploads: PhoneUploadStore;
let agentId: string;
const typed: string[] = [];

/** While set, each part waits here before the store has it, so a test can look at an upload that is going on. */
let partHeld: (() => void) | null = null;

const standInTerminal: StartPseudoTerminal = options => {
	let ended: { exitCode: number | null; signal: string | null } | null = null;
	let finish = () => {};
	const exited = new Promise<void>(done => {
		finish = done;
	});
	const end = () => {
		ended ??= { exitCode: 0, signal: null };
		finish();
	};
	// The agent asks for bracketed paste, as Claude Code and Codex do.
	setTimeout(() => options.data("\x1b[?2004hready\r\n"), 5);
	const terminal: PseudoTerminal = { pid: 0, ended: () => ended, exited, drained: exited, write: data => void typed.push(data), resize: () => {}, close: end, kill: end };
	return terminal;
};

let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-attachments-")));
	pageFolder = join(root, "page");
	// A space in the path, as in macOS's Application Support.
	uploadsFolder = join(root, "app support", "phone-uploads");
	await build({ configFile: join(projectRoot, "vite.phone.config.ts"), logLevel: "silent", build: { outDir: pageFolder, emptyOutDir: true } });
	const primary = join(root, "sample");
	mkdirSync(primary);
	const worktree: Worktree = {
		id: `id:${primary}`, path: primary, canonicalPath: primary, branch: "main", head: "abc", primary: true, detached: false, locked: false, prunable: false, pathExists: true,
		changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	};
	repository = { path: primary, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [worktree] };
	terminals = createTerminalSessions({
		findRepository: async path => path === primary ? repository : null,
		agents: async () => [{ name: "Prober", command: "bun" }],
		onOutput: () => {},
		onPart: part => bridge?.output(part),
		onChange: change => bridge?.send("terminalChanged", change),
		environment: { ...process.env },
		startTerminal: standInTerminal,
		closeMilliseconds: 100,
		flushMilliseconds: 5,
	});
	uploads = createPhoneUploads({ folder: uploadsFolder, deliver: (session, paths, text) => terminals.sendAttachments(session, paths, text) });
	const opened = await terminals.open({ repository: primary, worktree: primary, cols: 100, rows: 30, agent: "Prober" });
	if (opened.outcome !== "opened") throw new Error(`The agent did not open: ${opened.outcome}`);
	agentId = opened.session.id;
});

afterAll(() => {
	terminals?.killAll();
	rmSync(root, { recursive: true, force: true });
});

afterEach(async () => {
	partHeld = null;
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
	typed.length = 0;
	rmSync(join(uploadsFolder, "sent"), { recursive: true, force: true });
});

let stores = 0;
function startBridge(options: { port?: number; pairing?: PhonePairing } = {}) {
	if (options.pairing === undefined) mkdirSync(join(root, `store-${stores += 1}`));
	const pairing = options.pairing ?? createPhonePairing({ file: join(root, `store-${stores}`, "phone.json"), desktopName: "Test desktop" });
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: options.port ?? 0, pageFolder, pairing, log: () => {},
		uploads: {
			...uploads,
			part(...given) {
				partHeld?.();
				uploads.part(...given);
			},
		},
		handlers: phoneHandlers({
			listRepositories: async () => [repository],
			listTerminals: () => terminals.list(),
			listSidebarTags: () => otherReads.listSidebarTags(undefined),
			listTags: () => otherReads.listTags(undefined),
			includes: async path => path === repository.path,
			loadRepository: async () => repository,
			fileChanges: noFileChanges,
			terminals,
			...noSyncSources,
		}),
		terminals: { snapshot: id => terminals.read(id), size: id => terminals.size(id), lend: (id, cols) => terminals.lend(id, cols), unsupported: terminals.unsupported() },
	});
	return { port: bridge.port, pairing, link: bridge.newOffer().link };
}

const onScreen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const keysOn = () => phone!.until(`document.querySelector(".enter") && !document.querySelector(".enter").disabled`, "the keys turned on");

async function openAgent(link: string, before = ""): Promise<void> {
	phone = await openPhonePage(link, { before });
	await onScreen("confirm");
	await phone.tap(".button-main");
	await onScreen("workspace");
	const row = `button[data-path="${repository.path}"]`;
	await phone.until(`document.querySelector(${JSON.stringify(row)})`, "the worktree showed");
	await phone.tap(row);
	await onScreen("worktree");
	await phone.until(`document.querySelector("[data-session]")`, "the session showed");
	await phone.tap(`[data-session="${agentId}"]`);
	await onScreen("terminal");
	await keysOn();
}

/** Puts files in one of the page's inputs, as its picker would. `bytes` is a JavaScript expression of a Uint8Array. */
const pick = (input: "camera" | "library" | "files", files: { name: string; type: string; bytes: string }[]) => phone!.evaluate(`(() => {
	const input = document.querySelector('[data-attach-input="${input}"]');
	const data = new DataTransfer();
	${files.map(file => `data.items.add(new File([${file.bytes}], ${JSON.stringify(file.name)}, { type: ${JSON.stringify(file.type)} }));`).join("\n")}
	input.files = data.files;
	input.dispatchEvent(new Event("change", { bubbles: true }));
})()`);

const PNG = `Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), letter => letter.charCodeAt(0))`;
const HEIC = `Uint8Array.from([0, 0, 0, 24, ...[..."ftypheic"].map(letter => letter.charCodeAt(0)), ...new Array(64).fill(1)])`;
/** Bytes that repeat every 251, so a part out of place shows. */
const pattern = (size: number) => `Uint8Array.from({ length: ${size} }, (_, index) => index % 251)`;

const rows = () => phone!.evaluate<[string, string][]>(`[...document.querySelectorAll("[data-attachment]")].map(row => [row.dataset.attachmentName, row.dataset.state])`);
const allReady = (count: number) => phone!.until(`document.querySelectorAll('[data-attachment][data-state="ready"]').length === ${count}`, `${count} files were ready`);
const note = () => phone!.evaluate<string | null>(`document.querySelector("[data-attachments=note]")?.textContent ?? null`);
const field = () => phone!.evaluate<string>(`document.querySelector("#terminal-field").value`);
const sentFiles = () => existsSync(join(uploadsFolder, "sent")) ? readdirSync(join(uploadsFolder, "sent")).flatMap(folder => readdirSync(join(uploadsFolder, "sent", folder)).map(name => join(uploadsFolder, "sent", folder, name))) : [];
const pendingFolders = () => existsSync(join(uploadsFolder, "pending")) ? readdirSync(join(uploadsFolder, "pending")) : [];
async function waitFor(check: () => boolean, what: string): Promise<void> {
	for (let round = 0; round < 300; round += 1) {
		if (check()) return;
		await Bun.sleep(20);
	}
	throw new Error(`Never happened: ${what}`);
}

describe.skipIf(browserPath === null)("attaching files on the phone", () => {
	test("one Enter sends the text and every file, saved whole outside the worktree, and nothing is typed before it", async () => {
		await openAgent(startBridge().link);
		// The sheet offers the three ways, and the row fits a 390px phone.
		await phone!.tap(".attach");
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-attach-choice]")].map(button => button.textContent)`)).toEqual(["Take photo", "Photo library", "Files"]);
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-attach-input]")].map(input => [input.accept, input.getAttribute("capture"), input.multiple])`))
			.toEqual([["image/*", "environment", false], ["image/*", null, true], ["", null, true]]);
		await phone!.tap(`[data-sheet="attach"] [data-action="cancel"]`);

		await pick("library", [{ name: "shot one.png", type: "image/png", bytes: PNG }]);
		await pick("files", [{ name: "notes.txt", type: "text/plain", bytes: pattern(200_000) }]);
		await allReady(2);
		// A preview for the photo, a name for the other.
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-attachment]")].map(row => row.querySelector("img") !== null)`)).toEqual([true, false]);
		await phone!.tap("#terminal-field");
		await phone!.type("what is this?");
		expect(typed).toEqual([]);
		// Every frame the page sent fits in one message.
		expect(await phone!.evaluate<number>(`Math.max(...window.sentFrames.map(frame => frame.length))`)).toBeLessThan(MAX_MESSAGE_BYTES);

		await phone!.tap(".enter");
		await waitFor(() => typed.length >= 4, "the message was typed");
		const files = sentFiles();
		const photo = files.find(file => file.endsWith(".png"))!;
		const notes = files.find(file => file.endsWith(".txt"))!;
		expect(files).toHaveLength(2);
		expect(typed).toEqual([`\x1b[200~'${photo}' \x1b[201~`, `\x1b[200~'${notes}' \x1b[201~`, "\x1b[200~what is this?\x1b[201~", "\r"]);
		expect(new Uint8Array(readFileSync(notes))).toEqual(Uint8Array.from({ length: 200_000 }, (_, index) => index % 251));
		expect(photo.startsWith(repository.path)).toBe(false);
		if (process.platform !== "win32") expect(statSync(photo).mode & 0o777).toBe(0o600);
		await phone!.until(`document.querySelectorAll("[data-attachment]").length === 0`, "the tray cleared");
		expect(await field()).toBe("");
		expect(pendingFolders()).toEqual([]);

		// With no files, Enter is what it always was.
		await phone!.type("ls");
		await phone!.tap(".enter");
		await waitFor(() => typed.length >= 5, "plain typing went");
		expect(typed.at(-1)).toBe("\x1b[200~ls\x1b[201~\r");
	});

	test("during an upload a key still goes, Enter sends nothing and says why, and Remove cancels it", async () => {
		// Slow the page's own parts, so the upload is still going while the test types.
		await openAgent(startBridge().link, `
			const realSlice = Blob.prototype.slice;
			Blob.prototype.slice = function (...given) {
				const part = realSlice.apply(this, given);
				const read = part.arrayBuffer.bind(part);
				part.arrayBuffer = async () => { await new Promise(done => setTimeout(done, 60)); return read(); };
				return part;
			};`);
		await pick("files", [{ name: "big.bin", type: "application/octet-stream", bytes: pattern(8 * 1024 * 1024) }]);
		await phone!.until(`/Uploading [1-9][0-9]?%/.test(document.querySelector("[data-attachment-state]")?.textContent ?? "")`, "the percent went up");
		expect(pendingFolders()).toHaveLength(1);
		await phone!.tap(`[data-key="esc"]`);
		await waitFor(() => typed.length === 1, "the key went during the upload");
		expect(typed).toEqual(["\x1b"]);
		expect((await rows())[0]![1]).toBe("uploading");

		await phone!.tap("#terminal-field");
		await phone!.type("wait");
		await phone!.tap(".enter");
		await phone!.until(`document.querySelector("[data-attachments=note]")`, "Enter said why it did not send");
		expect(await note()).toBe(BLOCKED_BY_UPLOAD);
		expect(await field()).toBe("wait");
		expect(typed).toHaveLength(1);

		await phone!.tap(`[data-action="remove-attachment"]`);
		await phone!.until(`document.querySelectorAll("[data-attachment]").length === 0`, "the file left the tray");
		await waitFor(() => pendingFolders().length === 0, "the desktop dropped the file");
		expect(await note()).toBeNull();
		await phone!.tap(".enter");
		await waitFor(() => typed.length === 2, "the words went alone");
		expect(typed[1]).toBe("\x1b[200~wait\x1b[201~\r");
	});

	test("a lost connection starts the file again once by itself, and a second one says so and offers Retry", async () => {
		const first = startBridge();
		await openAgent(first.link);
		let parts = 0;
		const lose = () => {
			parts += 1;
			if (parts !== 2) return;
			const going = bridge!;
			bridge = null;
			going.stop();
			throw new Error("gone");
		};
		const back = async () => {
			await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "Not connected"`, "the screen said it lost the desktop");
			startBridge({ port: first.port, pairing: first.pairing });
			await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		};
		partHeld = lose;
		await pick("files", [{ name: "cut.bin", type: "application/octet-stream", bytes: pattern(300_000) }]);
		await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "Not connected"`, "the desktop went");
		await phone!.until(`document.querySelector('[data-attachment][data-state="waiting"]')`, "the file waited for the connection");
		expect(pendingFolders()).toEqual([]);

		// The file starts over at once and its second part cuts the connection again, maybe before the keys are seen on.
		parts = 0;
		await back();
		await phone!.until(`document.querySelector('[data-attachment][data-state="failed"]')`, "the second loss showed");
		expect(await phone!.evaluate(`document.querySelector("[data-attachment-state]").textContent`)).toBe("The connection was lost. Retry when Timber is connected.");

		partHeld = null;
		await back();
		await keysOn();
		await phone!.tap(".enter");
		await phone!.until(`document.querySelector("[data-attachments=note]")`, "Enter said why it did not send");
		expect(await note()).toBe(BLOCKED_BY_FAILURE);
		expect(typed).toEqual([]);
		await phone!.tap(`[data-action="retry-attachment"]`);
		await allReady(1);
		await phone!.tap(".enter");
		await waitFor(() => typed.length === 2, "the file went with no text");
		expect(typed).toEqual([`\x1b[200~'${sentFiles()[0]}' \x1b[201~`, "\r"]);
		expect(readFileSync(sentFiles()[0]!).length).toBe(300_000);
	});

	test("a HEIC the browser can open goes as a JPEG, one it cannot says what to do, and leaving the screen drops what was not sent", async () => {
		// Headless Chrome has no HEIC decoder, as an Android phone; `window.opensHeic` makes it act as Safari does.
		await openAgent(startBridge().link, `
			const realBitmap = window.createImageBitmap.bind(window);
			window.createImageBitmap = async (source, ...rest) => {
				if (!(source instanceof Blob) || !window.opensHeic) return realBitmap(source, ...rest);
				const canvas = new OffscreenCanvas(6000, 3000);
				canvas.getContext("2d").fillRect(0, 0, 6000, 3000);
				return canvas.transferToImageBitmap();
			};`);
		await pick("files", [{ name: "IMG_1.HEIC", type: "image/heic", bytes: HEIC }]);
		await phone!.until(`document.querySelector('[data-attachment][data-state="failed"]')`, "the photo could not be opened");
		expect(await phone!.evaluate(`document.querySelector("[data-attachment-state]").textContent`)).toBe(CANNOT_OPEN_HEIC);
		await phone!.evaluate(`window.opensHeic = true`);
		await phone!.tap(`[data-action="retry-attachment"]`);
		await allReady(1);
		expect((await rows())[0]![0]).toBe("IMG_1.jpg");
		expect(await phone!.evaluate(`(async () => { const image = document.querySelector("[data-attachment] img"); await image.decode(); return [image.naturalWidth, image.naturalHeight]; })()`)).toEqual([4096, 2048]);
		expect(pendingFolders()).toHaveLength(1);
		const [folder] = pendingFolders();
		const bytes = readFileSync(join(uploadsFolder, "pending", folder!, "IMG_1.jpg"));
		expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);

		await phone!.tap(".terminal-header .back");
		await onScreen("worktree");
		await waitFor(() => pendingFolders().length === 0, "the desktop dropped the file");
		expect(typed).toEqual([]);
	});

	test("ten files scroll inside the tray, an eleventh is left out, and the page stays the screen's height and width", async () => {
		await openAgent(startBridge().link);
		await pick("files", Array.from({ length: 11 }, (_, index) => ({ name: `a long file name that has to be cut short ${index}.txt`, type: "text/plain", bytes: pattern(100) })));
		await allReady(10);
		expect(await note()).toBe("A message carries at most 10 files, so the first 10 were added.");
		for (const width of [390, 320]) {
			await phone!.evaluate(`document.querySelector("#root").style.width = "${width}px"`);
			expect(await phone!.evaluate(`(() => {
				const row = document.querySelector(".input-row").getBoundingClientRect();
				const tray = document.querySelector(".attach-tray");
				const inside = [...document.querySelectorAll(".input-row > *:not(label), .attach-item")].every(each => { const box = each.getBoundingClientRect(); return box.left >= row.left && box.right <= row.right + 0.5; });
				const tall = [...document.querySelectorAll(".attach, .attach-remove")].every(each => { const box = each.getBoundingClientRect(); return box.width >= 44 && box.height >= 44; });
				return [inside, tall, tray.scrollHeight > tray.clientHeight, document.documentElement.scrollHeight <= window.innerHeight, document.querySelector("#terminal-field").getBoundingClientRect().width >= 60];
			})()`)).toEqual([true, true, true, true, true]);
		}
		if (process.env.TIMBER_SHOT) await Bun.write(process.env.TIMBER_SHOT, await phone!.screenshot());
	});

	test("turned sideways, the files stay on a line over the keys and the field, clear of the notch, and the terminal keeps room with the keyboard up", async () => {
		await openAgent(startBridge().link);
		await pick("files", Array.from({ length: 11 }, (_, index) => ({ name: `a long file name that has to be cut short, as a phone names a file it was sent by someone else ${index}.txt`, type: "text/plain", bytes: pattern(100) })));
		await allReady(10);
		for (const small of [false, true]) {
			await phone!.turn("sideways", small);
			const inset = small ? 0 : 47;
			for (const keyboard of [0, small ? 160 : 200]) {
				await phone!.keyboard(keyboard);
				await phone!.until(`document.querySelector(".terminal-screen").hasAttribute("data-keyboard") === ${keyboard > 0}`, "the screen knew the keyboard");
				expect(await phone!.evaluate(`(() => {
					const box = selector => document.querySelector(selector).getBoundingClientRect();
					const area = box(".attach-area"), keys = box(".key-row"), row = box(".input-row"), tray = document.querySelector(".attach-tray");
					return {
						overTheKeys: area.bottom <= keys.top && area.bottom <= row.top,
						oneLine: Math.abs(keys.top - row.top) < 1 && keys.right <= row.left,
						clearOfTheNotch: area.left >= ${inset} && area.right <= innerWidth - ${inset} && row.right <= innerWidth - ${inset},
						removable: [...document.querySelectorAll(".attach-remove")].every(each => each.getBoundingClientRect().right <= area.right),
						scrolls: tray.scrollHeight > tray.clientHeight,
						onScreen: row.bottom <= innerHeight - ${keyboard} && document.documentElement.scrollHeight <= innerHeight,
						field: box("#terminal-field").width >= 150,
						terminal: box(".terminal-host").height >= 12,
					};
				})()`)).toEqual({ overTheKeys: true, oneLine: true, clearOfTheNotch: true, removable: true, scrolls: true, onScreen: true, field: true, terminal: true });
			}
			await phone!.keyboard(0);
			await phone!.tap(`[data-action="attach"]`);
			await phone!.until(`document.querySelector('[data-sheet="attach"]')`, "the sheet showed");
			expect(await phone!.evaluate(`[...document.querySelectorAll('[data-sheet="attach"] button')].every(each => { const box = each.getBoundingClientRect(); return box.height >= 44 && box.top >= 0 && box.bottom <= innerHeight; })`)).toBe(true);
			await phone!.tap(`[data-sheet="attach"] [data-action="cancel"]`);
		}
	});
});
