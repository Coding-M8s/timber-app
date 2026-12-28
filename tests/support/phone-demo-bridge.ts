import { afterAll, afterEach, beforeAll, setDefaultTimeout } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../../src/bun/phone-bridge";
import { createPhonePairing } from "../../src/bun/phone-pairing";
import { otherReads } from "./phone";
import { phonePageFolder } from "./phone-page-build";

/* The bridge of a test of the phone page's demo, which opens no socket: it only serves the page. */

const handlers: PhoneHandlers = { listRepositories: async () => [], listTerminals: async () => [], ...otherReads };

/**
 * The bridge a test file of the demo serves its page from. `setUp` is called once, at the file's top: it builds the
 * page, and after each test closes what the test opened (`closePage`) and then stops its bridge.
 */
export function demoBridge(name: string) {
	let root = "";
	let pageFolder = "";
	let bridge: PhoneBridge | null = null;
	return {
		start(): PhoneBridge {
			bridge = startPhoneBridge({
				host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {},
				pairing: createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Test desktop" }),
			});
			return bridge;
		},
		setUp(closePage: () => Promise<void>): void {
			setDefaultTimeout(90_000);
			beforeAll(async () => {
				root = realpathSync(mkdtempSync(join(tmpdir(), `timber-app-phone-${name}-`)));
				pageFolder = await phonePageFolder();
				mkdirSync(join(root, "store"));
			});
			afterAll(() => rmSync(root, { recursive: true, force: true }));
			afterEach(async () => {
				await closePage();
				bridge?.stop();
				bridge = null;
			});
		},
	};
}
