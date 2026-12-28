// Records what a page of a browser test runs and styles (docs/test-records.md). tests/support/browser.ts gives each
// Chrome tab it drives one of these; outside a recording there is none, and the tab is driven as before.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cssRules, ruleAt, type CssRule } from "./css";
import { HIT, JOURNAL_VARIABLE, note, RECORD_VARIABLE } from "./journal";

/** What a page build says about its style sheets (./vite.ts). */
export interface BuildSheets {
	/** The source style sheets of each built one, by its file name. */
	sheets: Record<string, string[]>;
	/** The keys of the rules of the project's own style sheets, and of the packages'. */
	rules: string[];
	others: string[];
}

export interface Message {
	method?: string;
	params?: Record<string, unknown>;
}

type Send = <Result = unknown>(method: string, params?: Record<string, unknown>) => Promise<Result>;

export interface PageRecorder {
	/** Set the tab up, before it opens anything. */
	start(send: Send): Promise<void>;
	/** Each event of the tab. */
	heard(message: Message): void;
	/** Take what Chrome has not yet told: before the page is closed. */
	flush(): Promise<void>;
	/** The same before the tab is sent to another address, which is then expected. */
	leave(): Promise<void>;
}

/** The binding the page calls for each function that ran, and each file that loaded. */
const BINDING = "__timberRecord";
/** What the page sends for a worker it starts. */
const WORKER = "worker";

/** Put in each new document before its own scripts. A call is made at once, so a page that goes loses nothing. */
const COUNT = `for (const name of ["Worker", "SharedWorker"]) {
	const Real = globalThis[name];
	// A worker has a global of its own, where nothing counts what runs.
	if (Real) globalThis[name] = new Proxy(Real, { construct(target, args, made) {
		globalThis.${BINDING}?.("${WORKER}");
		return Reflect.construct(target, args, made);
	} });
}
if (!globalThis.${HIT}) {
	const seen = new Set();
	globalThis.${HIT} = (file, number) => {
		const key = file + "#" + number;
		if (seen.has(key)) return;
		seen.add(key);
		globalThis.${BINDING}?.(key);
	};
}`;

/**
 * A browser's flags as a recording starts it: no name is looked up outside
 * this machine. Chrome takes the last `--host-resolver-rules` it is given, so
 * a test's own rules go into the same flag, ahead of the recording's.
 */
export function recordingFlags(flags: string[]): string[] {
	if (!process.env[JOURNAL_VARIABLE]) return flags;
	const own = flags.filter(flag => flag.startsWith(RESOLVER)).map(flag => flag.slice(RESOLVER.length));
	const rules = [...own, "MAP * ~NOTFOUND", "EXCLUDE localhost", "EXCLUDE 127.0.0.1"];
	return [...flags.filter(flag => !flag.startsWith(RESOLVER)), `${RESOLVER}${rules.join(", ")}`];
}

const RESOLVER = "--host-resolver-rules=";

/** How long Chrome gets to say which rules were used: a frozen page answers nothing. */
const FLUSH_WAIT = 2000;

const open = new Set<PageRecorder>();

/** Flush every page still open, before its browser is closed. */
export async function flushPages(): Promise<void> {
	await Promise.all([...open].map(page => page.flush()));
}

function builds(run: string): BuildSheets[] {
	const folder = join(run, "builds");
	return readdirSync(folder).filter(name => name.endsWith(".json")).map(name => JSON.parse(readFileSync(join(folder, name), "utf8")) as BuildSheets);
}

interface Sheets {
	sources: Map<string, string[]>;
	own: Set<string>;
	others: Set<string>;
}

function readSheets(run: string): Sheets {
	const all = builds(run);
	return {
		sources: new Map(all.flatMap(build => Object.entries(build.sheets))),
		own: new Set(all.flatMap(build => build.rules)),
		others: new Set(all.flatMap(build => build.others)),
	};
}

/** The record of one tab, or null outside a recording. */
export function pageRecorder(run = process.env[JOURNAL_VARIABLE] && process.env[RECORD_VARIABLE], tell = note): PageRecorder | null {
	if (!run) return null;
	const sheets = readSheets(run);
	/** The built style sheets the tab has loaded, by Chrome's id, and their rules once asked for. */
	const loaded = new Map<string, CssRule[] | null>();
	let send: Send | null = null;

	const added = (header: { styleSheetId: string; sourceURL: string }) => {
		const sources = sheets.sources.get(header.sourceURL.slice(header.sourceURL.lastIndexOf("/") + 1));
		// A built sheet that no build of the recording knows, so its rules cannot be traced to a source.
		if (!sources && /\/assets\/[^/]+\.css$/.test(header.sourceURL)) tell("unknown", "a page loaded a built style sheet of another build");
		if (!sources) return;
		loaded.set(header.styleSheetId, null);
		for (const file of sources) tell("sheet", file);
	};

	const rulesOf = async (styleSheetId: string): Promise<CssRule[]> => {
		let rules = loaded.get(styleSheetId);
		if (!rules) {
			rules = cssRules((await send!<{ text: string }>("CSS.getStyleSheetText", { styleSheetId })).text);
			loaded.set(styleSheetId, rules);
		}
		return rules;
	};

	const take = async () => {
		const { coverage } = await send!<{ coverage: { styleSheetId: string; startOffset: number; used: boolean }[] }>("CSS.takeCoverageDelta");
		for (const usage of coverage) {
			if (!usage.used || !loaded.has(usage.styleSheetId)) continue;
			const rule = ruleAt(await rulesOf(usage.styleSheetId), usage.startOffset);
			// Chrome also tells of the at-rules around a rule, which hold no rule at their own start.
			if (rule) used(rule.key);
		}
	};

	/** A used rule of a source file is named; one of a package's sheet alone is not the project's. */
	const used = (key: string) => {
		if (sheets.own.has(key)) tell("rule", key);
		else if (!sheets.others.has(key)) tell("rulesPartial", "a used rule matches no rule of a source file");
	};

	/** Whether the next document of the tab was asked for by the test support. */
	let expected = false;

	const called = (payload: string) => {
		if (payload === WORKER) return tell("unknown", "a page started a Worker, which the recorder cannot follow");
		const at = payload.lastIndexOf("#");
		tell("ran", payload.slice(0, at), Number(payload.slice(at + 1)));
	};

	/** A document of the tab's own: one not asked for, as after a reload or going back, takes the rules of the last with it. */
	const navigated = (frame: { parentId?: string }) => {
		if (frame.parentId !== undefined) return;
		if (!expected) tell("rulesPartial", "a page left its document by itself");
		expected = false;
	};

	const events: Record<string, (params: Record<string, unknown>) => void> = {
		"Runtime.bindingCalled": params => {
			if (params.name === BINDING) called(String(params.payload));
		},
		"CSS.styleSheetAdded": params => added(params.header as { styleSheetId: string; sourceURL: string }),
		"Page.frameNavigated": params => navigated(params.frame as { parentId?: string }),
		// An address asked for that stayed in the same document: the next document was not asked for.
		"Page.navigatedWithinDocument": () => void (expected = false),
		"Page.windowOpen": () => tell("unknown", "a page opened a window, which is not followed"),
	};

	/** A browser that is gone may not have told all that ran; one that only answers late has. */
	const failed = (error: unknown) => {
		if (String(error).includes("closed its connection")) tell("unknown", "a browser was gone before it told all it ran");
		else tell("rulesPartial", "Chrome did not say which rules a page used");
	};

	const recorder: PageRecorder = {
		async start(tab) {
			send = tab;
			open.add(recorder);
			await send("Page.enable");
			await send("Runtime.enable");
			await send("Runtime.addBinding", { name: BINDING });
			await send("Page.addScriptToEvaluateOnNewDocument", { source: COUNT });
			await send("DOM.enable");
			await send("CSS.enable");
			await send("CSS.startRuleUsageTracking");
		},
		heard({ method, params }) {
			events[method ?? ""]?.(params ?? {});
		},
		async flush() {
			if (!open.has(recorder)) return;
			const late = Bun.sleep(FLUSH_WAIT).then(() => Promise.reject(new Error("Chrome answered nothing")));
			await Promise.race([take(), late]).catch(failed);
		},
		async leave() {
			await recorder.flush();
			expected = true;
		},
	};
	return recorder;
}

/** Flush a tab for the last time: it is closed next. */
export async function endPage(page: PageRecorder | null): Promise<void> {
	if (!page) return;
	await page.flush();
	open.delete(page);
}
