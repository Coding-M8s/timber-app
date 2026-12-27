import { MAX_DICTATION_LINES, createDictationLog } from "../src/phone/dictation-log";
import { describe, expect, test } from "bun:test";
import { type FieldEntry, MAX_FIELD_ENTRIES, createFieldLog } from "../src/phone/field-log";
import { LOG_MS, MAX_ENTRIES, type PageSample, createReportLog } from "../src/phone/report-log";
import { AFTER_TURN_MS, type ReportPage, browserReportPage, createReportRecorder, describeTarget } from "../src/phone/report-watch";
import { type ReportFacts, describeSample, iosVersion, reportText } from "../src/phone/report-format";
import { MAX_REPORT_TEXT_BYTES, sentBytes } from "../src/shared/phone/reports";

/* What a problem report holds of the page (issue 1188): the last minute, watched on a stand-in page, and its text. */

const sample = (width: number, height: number, more: Partial<PageSample> = {}): PageSample => ({
	inner: [width, height], client: [width, height], screen: [390, 844], ratio: 3,
	visual: { width, height, offsetLeft: 0, offsetTop: 0, pageTop: 0, scale: 1 },
	scrollY: 0, angle: 0, orientation: "portrait-primary", landscape: width > height, sideways: false,
	safe: [47, 0, 34, 0], heights: [height, height, height], box: [0, 0, width, height], keyboard: false, ...more,
});
const UPRIGHT = sample(390, 844);
const SIDE = sample(844, 390);

/** An element as the recorder reads one: its tag, classes and type, and what it is inside. Its text and value must never be read. */
function element(tagName: string, className = "", inside: string[] = [], type?: string) {
	const target = new EventTarget() as EventTarget & Record<string, unknown>;
	Object.assign(target, { tagName, className, ...(type === undefined ? {} : { type }), closest: (selector: string) => (selector.split(", ").some(each => inside.includes(each)) ? {} : null) });
	for (const secret of ["value", "textContent", "innerText", "href", "dataset", "ariaLabel"]) {
		Object.defineProperty(target, secret, { get: () => { throw new Error(`The recorder read ${secret}.`); } });
	}
	return target;
}

/** A page whose time and size are set by hand, and whose next draw and timers run when told. */
function standIn(start = UPRIGHT) {
	let now = 1_000_000;
	let size = start;
	let screenName = "workspace";
	let samples = 0;
	let changed = () => {};
	let frames: (() => void)[] = [];
	let timers: { at: number; act: () => void }[] = [];
	const window = Object.assign(new EventTarget(), { scrollY: 0 });
	const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
	const visual = Object.assign(new EventTarget(), { offsetTop: 0, pageTop: 0 });
	const orientation = new EventTarget();
	const landscape = new EventTarget();
	const page: ReportPage = {
		window, document, visual, orientation, landscape,
		sample: () => {
			samples += 1;
			return size;
		},
		screenName: () => screenName,
		observe: act => {
			changed = act;
			return () => {};
		},
		frame: act => void frames.push(act),
		after(ms, act) {
			const entry = { at: now + ms, act };
			timers.push(entry);
			return () => void (timers = timers.filter(each => each !== entry));
		},
		now: () => now,
	};
	const draw = () => {
		for (const act of frames.splice(0)) act();
	};
	const pass = (ms: number) => {
		const end = now + ms;
		for (;;) {
			const next = timers.filter(each => each.at <= end).sort((a, b) => a.at - b.at)[0];
			if (next === undefined) break;
			timers = timers.filter(each => each !== next);
			now = next.at;
			next.act();
		}
		now = end;
	};
	const recorder = createReportRecorder(page);
	return {
		recorder, window, document, visual, orientation, landscape, draw, pass,
		sampled: () => samples,
		resize: (next: PageSample) => void (size = next),
		show(name: string) {
			screenName = name;
			changed();
		},
	};
}

const fire = (target: EventTarget, name: string, of?: EventTarget, touches?: { clientX: number; clientY: number }[]) => {
	const event = new Event(name);
	if (of !== undefined) Object.defineProperty(event, "target", { value: of });
	if (touches !== undefined) Object.defineProperty(event, "changedTouches", { value: touches });
	target.dispatchEvent(event);
};

const facts: ReportFacts = { build: "1.2.3 (abc)", protocol: "https:", userAgent: "Mozilla/5.0 (X11; Linux)", ownApp: false, apple: false, switches: [["Orchestration", "off"]], dictation: [] };

describe("the last minute", () => {
	test("a turn after a long rest shows what the page was told, and its sizes before and after", () => {
		const page = standIn();
		page.pass(5 * LOG_MS);
		// The size changes before the page is told of the turn.
		page.resize(SIDE);
		fire(page.window, "resize");
		page.draw();
		fire(page.window, "orientationchange");
		fire(page.orientation, "change");
		fire(page.landscape, "change");
		page.draw();
		page.pass(AFTER_TURN_MS.at(-1)!);
		const snapshot = page.recorder.snapshot();
		const turns = snapshot.entries.filter(entry => entry.turn && entry.before !== undefined);
		// One turn, told three ways, has its sizes before once.
		expect(turns.map(entry => [entry.what, entry.before])).toEqual([["orientationchange", UPRIGHT]]);
		expect(snapshot.entries.map(entry => entry.what)).toEqual(expect.arrayContaining(["window resize", "orientationchange", "screen orientation change", "orientation media change", ...AFTER_TURN_MS.map(ms => `${ms} ms after the turn`)]));
		expect(snapshot.entries.find(entry => entry.what === "4500 ms after the turn")?.sample).toEqual(SIDE);
		const text = reportText(facts, snapshot);
		expect(text).toContain(`orientationchange\n  before this turn: ${describeSample(UPRIGHT)}\n  now: ${describeSample(SIDE)}`);
		page.recorder.stop();
	});

	test("drops what is older than a minute, keeping the sizes it began with for a turn", () => {
		let at = 0;
		const log = createReportLog(() => at);
		log.add({ what: "sizes", sample: UPRIGHT });
		at = LOG_MS + 1;
		log.add({ what: "page scroll", detail: "1" });
		expect(log.entries().map(entry => entry.what)).toEqual(["page scroll"]);
		log.turn("orientationchange");
		expect(log.entries().at(-1)?.before).toEqual(UPRIGHT);
	});

	test("keeps turns when it is full, and drops the oldest of the rest", () => {
		let at = 0;
		const log = createReportLog(() => at);
		log.turn("orientationchange");
		for (let index = 0; index < MAX_ENTRIES + 10; index++) {
			at += 1;
			log.add({ what: `event ${index}` });
		}
		const names = log.entries().map(entry => entry.what);
		expect(names).toHaveLength(MAX_ENTRIES);
		expect(names[0]).toBe("orientationchange");
		expect(names[1]).toBe("event 11");
		expect(names.at(-1)).toBe(`event ${MAX_ENTRIES + 9}`);
	});

	test("a busy minute that fills the log still shows the sizes before a turn", () => {
		let at = 0;
		const log = createReportLog(() => at);
		log.add({ what: "sizes", sample: UPRIGHT });
		for (let index = 0; index < MAX_ENTRIES + 10; index++) {
			at += 100;
			log.add({ what: "touch start", detail: `tap ${index}` });
		}
		at += 100;
		log.turn("orientationchange");
		expect(log.entries().at(-1)?.before).toEqual(UPRIGHT);
		// Sizes go only when nothing else can, and are remembered then too.
		const full = createReportLog(() => at);
		for (let index = 0; index < MAX_ENTRIES + 1; index++) {
			at += 600;
			full.add({ what: `sizes ${index}`, sample: sample(index, 844) });
		}
		at += 600;
		full.turn("orientationchange");
		expect(full.entries().at(-1)?.before).toEqual(sample(MAX_ENTRIES, 844));
	});

	test("two taps, two screens, or out of sight and back stay two entries", () => {
		let at = 0;
		const log = createReportLog(() => at);
		for (const [what, detail] of [["touch start", "button.a at 1,1"], ["touch start", "button.b at 9,9"], ["screen", "terminal"], ["screen", "worktree"], ["visibility", "hidden"], ["visibility", "visible"], ["touch move", "div at 1,1"], ["touch move", "div at 2,2"]] as const) {
			at += 100;
			log.add({ what, detail });
		}
		expect(log.entries().map(entry => [entry.detail, entry.count])).toEqual([["button.a at 1,1", 1], ["button.b at 9,9", 1], ["terminal", 1], ["worktree", 1], ["hidden", 1], ["visible", 1], ["div at 2,2", 2]]);
	});

	test("counts a flood of touches and scrolls in their entries, and measures the page for none of them", () => {
		const page = standIn();
		page.draw();
		const before = page.sampled();
		const terminal = element("DIV", "xterm-screen");
		for (let index = 0; index < 100; index++) {
			page.pass(8);
			fire(page.document, "touchmove", terminal, [{ clientX: 10, clientY: index }]);
			fire(page.visual, "scroll");
			page.draw();
		}
		expect(page.sampled()).toBe(before);
		const entries = page.recorder.snapshot().entries;
		expect(entries.filter(entry => entry.what === "touch move").map(entry => [entry.count, entry.detail])).toEqual([[100, "div.xterm-screen at 10,99, 1 finger(s)"]]);
		expect(entries.filter(entry => entry.what === "visual viewport scroll")).toHaveLength(1);
		page.recorder.stop();
	});

	test("tells focus, screens, the keyboard and going out of sight, with the sizes then", () => {
		const page = standIn();
		const field = element("INPUT", "field", [], "password");
		fire(page.document, "focusin", field);
		page.resize(sample(390, 500, { keyboard: true }));
		fire(page.visual, "resize");
		page.draw();
		page.show("terminal");
		page.draw();
		page.document.visibilityState = "hidden";
		fire(page.document, "visibilitychange");
		const entries = page.recorder.snapshot().entries.map(entry => `${entry.what}${entry.detail === undefined ? "" : `: ${entry.detail}`}`);
		expect(entries).toEqual(expect.arrayContaining(["focus in: input[password].field", "keyboard opened", "visual viewport resize", "screen: terminal", "visibility: hidden"]));
		page.recorder.stop();
	});

	test("never says which key or answer was touched, nor reads a key, a value, or a text", () => {
		const page = standIn();
		const key = element("BUTTON", "key", [".key-bar"]);
		const answer = element("BUTTON", "answer", [".answers"]);
		const crew = element("BUTTON", "answer", [".card-crew-answer"]);
		for (const target of [key, answer, crew]) {
			page.pass(1000);
			fire(page.document, "touchstart", target, [{ clientX: 123, clientY: 456 }]);
			fire(page.document, "focusin", target);
		}
		const listened = ["keydown", "keyup", "keypress", "input", "beforeinput", "change", "paste", "compositionend"];
		for (const name of listened) fire(page.document, name, element("INPUT", "secret"));
		const snapshot = page.recorder.snapshot();
		const told = snapshot.entries.filter(entry => entry.what.startsWith("touch") || entry.what.startsWith("focus")).map(entry => entry.detail);
		expect(told).toEqual(["key row, 1 finger(s)", "key row", "answers, 1 finger(s)", "answers", "answers, 1 finger(s)", "answers"]);
		expect(reportText(facts, snapshot)).not.toContain("secret");
		expect(reportText(facts, snapshot)).not.toContain("123,456");
		page.recorder.stop();
	});

	test("an element is its tag, input type and classes, and what has none is the page", () => {
		expect(describeTarget(element("TEXTAREA", "direct-field  wide", [], "textarea"))).toEqual({ words: "textarea.direct-field.wide", placed: true });
		expect(describeTarget(new EventTarget())).toEqual({ words: "page", placed: true });
		expect(describeTarget(null)).toEqual({ words: "page", placed: true });
	});
});

/** A browser's window as `browserReportPage` reads it: 390 by 844, with a notch, and a field focused over a keyboard. */
function standInWindow(screenElement: unknown) {
	const state = { height: 844, focused: false, observed: [] as unknown[] };
	const heights: Record<string, number> = { "100dvh": 844, "100lvh": 844, "100svh": 664 };
	const probe = {
		style: {} as Record<string, string>,
		setAttribute: () => {},
		getBoundingClientRect: () => ({ height: (heights[probe.style.height ?? ""] ?? 0) + 81 }),
	};
	const window = {
		innerWidth: 390, innerHeight: 844, devicePixelRatio: 3, scrollY: 12.4, orientation: 90,
		screen: { width: 390, height: 844 },
		visualViewport: { width: 390, get height() { return state.height; }, offsetLeft: 0, offsetTop: 0.4, pageTop: 12.4, scale: 1.004 },
		matchMedia: (query: string) => ({ matches: query.startsWith("(orientation: landscape) and") }),
		getComputedStyle: () => ({ paddingTop: "47px", paddingRight: "0px", paddingBottom: "34px", paddingLeft: "" }),
		document: {
			documentElement: { clientWidth: 390, clientHeight: 800 },
			get activeElement() { return state.focused ? { matches: () => true } : null; },
			body: { append: () => {} },
			createElement: () => probe,
			querySelectorAll: () => (screenElement === null ? [] : [screenElement]),
		},
		MutationObserver: class {
			observe(...args: unknown[]) { state.observed.push(args); }
			disconnect() { state.observed.length = 0; }
		},
		requestAnimationFrame: (act: () => void) => void act(),
	};
	return { state, page: browserReportPage(window as unknown as Window & typeof globalThis), window };
}

describe("the browser's page", () => {
	test("reads the sizes, the way it is held, the safe areas, the screen's box and the keyboard", () => {
		const element = { getBoundingClientRect: () => ({ x: 0, y: 0.2, width: 390, height: 844 }), getAttribute: () => "terminal" };
		const { state, page } = standInWindow(element);
		const closed = page.sample();
		expect(closed).toEqual({
			inner: [390, 844], client: [390, 800], screen: [390, 844], ratio: 3,
			visual: { width: 390, height: 844, offsetLeft: 0, offsetTop: 0, pageTop: 12, scale: 1 },
			scrollY: 12, angle: 90, orientation: null, landscape: false, sideways: true,
			safe: [47, 0, 34, 0], heights: [844, 844, 664], box: [0, 0, 390, 844], keyboard: false,
		});
		state.focused = true;
		state.height = 500;
		expect(page.sample().keyboard).toBe(true);
		expect(page.screenName()).toBe("terminal");
	});

	test("hears a turn where a media query has only addListener", () => {
		const { window } = standInWindow(null);
		const heard = new Set<unknown>();
		const older = { ...window, matchMedia: () => ({ matches: false, addListener: (act: unknown) => heard.add(act), removeListener: (act: unknown) => heard.delete(act) }) };
		const page = browserReportPage(older as unknown as Window & typeof globalThis);
		const act = () => {};
		page.landscape.addEventListener("change", act);
		expect(heard.size).toBe(1);
		page.landscape.removeEventListener("change", act);
		expect(heard.size).toBe(0);
	});

	test("says where there is no screen or visual viewport, and runs its draws and timers", async () => {
		const { window, state } = standInWindow(null);
		const page = browserReportPage({ ...window, visualViewport: null, orientation: undefined } as unknown as Window & typeof globalThis);
		expect(page.sample()).toMatchObject({ visual: null, box: null, angle: null, keyboard: false });
		expect(page.screenName()).toBe("none");
		const stop = page.observe(() => {});
		expect(state.observed).toHaveLength(1);
		stop();
		expect(state.observed).toHaveLength(0);
		let drawn = 0;
		page.frame(() => drawn++);
		await new Promise<void>(done => page.after(1, done));
		page.after(1, () => drawn++)();
		await Bun.sleep(5);
		expect(drawn).toBe(1);
		expect(page.now()).toBeGreaterThan(0);
	});
});

describe("the report's text", () => {
	const snapshot = (entries: ReturnType<ReturnType<typeof createReportLog>["entries"]>) => ({ at: Date.UTC(2026, 0, 10), screen: "terminal", now: UPRIGHT, entries, field: [] as FieldEntry[] });

	test("says the page, how it was opened, the switches, the sizes now and the minute, and no address", () => {
		const at = Date.UTC(2026, 0, 10) - 2500;
		const text = reportText({ ...facts, ownApp: true }, snapshot([{ at, until: at + 1000, count: 3, what: "window resize" }]));
		expect(text).toBe([
			"Taken: 2026-01-10T00:00:00.000Z", "Page build: 1.2.3 (abc)", "Screen: terminal", "Reached by: https", "Opened as: home-screen app",
			"User agent: Mozilla/5.0 (X11; Linux)", "", "Switches:", "  Orchestration: off", "", `Now: ${describeSample(UPRIGHT)}`, "",
			"The last minute, oldest first, in seconds before the report:", "-2.5s window resize (3 times, last -1.5s)",
		].join("\n"));
	});

	test("stays inside one request, leaving out touches first and then the oldest, but not a turn", () => {
		const log = createReportLog((() => {
			let at = Date.UTC(2026, 0, 10) - 50_000;
			return () => at += 10;
		})());
		log.turn("orientationchange");
		for (let index = 0; index < MAX_ENTRIES - 1; index++) log.add(index % 2 ? { what: `touch start ${index}`, detail: "x".repeat(100) } : { what: `sizes ${index}`, sample: UPRIGHT });
		const text = reportText(facts, snapshot(log.entries()));
		expect(sentBytes(text)).toBeLessThanOrEqual(MAX_REPORT_TEXT_BYTES);
		expect(text).toMatch(/\(\d+ entries left out for room\)/);
		expect(text).toContain("orientationchange");
		expect(text).not.toContain("touch start");
		expect(text).toContain(`sizes ${MAX_ENTRIES - 2}`);
		expect(text).not.toContain("sizes 0:");
	});

	test("says the iOS version only as far as the user agent can be trusted", () => {
		const frozen = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
		expect(iosVersion(`${frozen} Version/26.1 Mobile/15E148 Safari/604.1`, true)).toBe("Safari's version is 26.1, which follows iOS (the user agent says iOS 18.6)");
		// A home-screen app has no Version.
		expect(iosVersion(`${frozen} Mobile/15E148`, true)).toBe("cannot be told: the user agent says 18.6, which iOS 26 and later also say");
		expect(iosVersion("Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) Mobile/15E148", true)).toBe("17.4");
		expect(iosVersion("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", true)).toBe("cannot be told: the user agent says no iOS version");
		expect(iosVersion("Mozilla/5.0 (Linux; Android 16)", false)).toBeNull();
	});
});

describe("the hidden field's changes (issue 1359)", () => {
	/** The field as the log may read it: its length and selection. Its text must never be read. */
	function field(length = 64) {
		const value = { length };
		const stand = Object.assign(new EventTarget(), {
			id: "terminal-typing", tagName: "TEXTAREA", className: "direct-field", closest: () => null,
			value, selectionStart: length, selectionEnd: length,
			set(next: number, start = next, end = start) {
				value.length = next;
				stand.selectionStart = start;
				stand.selectionEnd = end;
			},
		});
		return Object.defineProperty(stand, "textContent", { get: () => {
			throw new Error("The recorder read textContent.");
		} });
	}

	const input = (target: EventTarget, name: string, of: EventTarget, inputType = "insertText") => {
		const event = new Event(name);
		Object.defineProperty(event, "target", { value: of });
		Object.defineProperty(event, "inputType", { value: inputType });
		Object.defineProperty(event, "isComposing", { value: false });
		Object.defineProperty(event, "data", { get: () => {
			throw new Error("The recorder read an event's data.");
		} });
		target.dispatchEvent(event);
	};

	test("are told by kind, lengths and selection, in the report, and held however long ago", () => {
		const page = standIn();
		const typing = field();
		const change = (next: number, inputType?: string) => {
			input(page.document, "beforeinput", typing, inputType);
			typing.set(next);
			input(page.document, "input", typing, inputType);
		};
		change(78);
		typing.set(78, 64, 78);
		// Said on the field by some browsers, on the document by others.
		input(page.document, "selectionchange", typing);
		Object.assign(page.document, { activeElement: typing });
		input(page.document, "selectionchange", page.document);
		change(92);
		// A caret at the end is nothing to tell, and another element's changes are not the field's.
		input(page.document, "selectionchange", page.document);
		input(page.document, "input", element("TEXTAREA", "copy-box"));
		page.pass(3 * LOG_MS);
		const snapshot = page.recorder.snapshot();
		expect(snapshot.field.map(entry => [entry.what, entry.from, entry.length, entry.selected])).toEqual([
			["insertText", 64, 78, null],
			["selection moved", null, 78, [64, 78]],
			["selection moved", null, 78, [64, 78]],
			["insertText", 78, 92, [64, 78]],
		]);
		const text = reportText(facts, snapshot);
		expect(text).toContain("-180.0s insertText: 64 to 78 long\n");
		expect(text).toContain("-180.0s insertText: 78 to 92 long, selected 64-78\n");
		expect(text).toContain("selection moved: 78 long, selected 64-78");
	});

	test("letters and held Backspace fold into one line, and words and a page's refill do not", () => {
		let at = 0;
		const log = createFieldLog(() => at);
		const typing = field();
		const change = (next: number, what = "insertText") => {
			log.before(typing);
			typing.set(next);
			at += 100;
			log.changed(typing, what, false);
		};
		for (const next of [65, 66, 67, 80, 94]) change(next);
		for (const next of [93, 92, 91]) change(next, "deleteContentBackward");
		// Filled again by the page.
		typing.set(64);
		change(65);
		expect(log.entries().map(entry => [entry.what, entry.from, entry.length, entry.count])).toEqual([
			["insertText", 64, 67, 3],
			["insertText", 67, 80, 1],
			["insertText", 80, 94, 1],
			["deleteContentBackward", 94, 91, 3],
			["insertText", 64, 65, 1],
		]);
	});

	test("tell a caret dragged along in one line, and each selection in its own", () => {
		const log = createFieldLog(() => 0);
		const typing = field();
		for (const caret of [70, 69, 68]) {
			typing.set(78, caret);
			log.moved(typing, false);
		}
		for (const start of [64, 66]) {
			typing.set(78, start, 78);
			log.moved(typing, false);
		}
		expect(log.entries().map(entry => [entry.selected, entry.count])).toEqual([[[68, 68], 3], [[64, 78], 1], [[66, 78], 1]]);
	});

	test("are the newest hundred, and fit in a report that the last minute fills", () => {
		const log = createFieldLog(() => 0);
		const typing = field();
		for (let round = 1; round <= MAX_FIELD_ENTRIES + 20; round += 1) {
			typing.set(1000 + round * 10, 64, 1000 + round * 10);
			log.composed(typing, "composition started", true);
		}
		const held = log.entries();
		expect(held).toHaveLength(MAX_FIELD_ENTRIES);
		expect(held[0]!.length).toBe(1210);
		const flood = Array.from({ length: MAX_ENTRIES }, () => ({ at: 0, until: 0, count: 1, what: "window resize", detail: "x".repeat(300) }));
		const text = reportText(facts, { at: 0, screen: "terminal", now: UPRIGHT, entries: flood, field: held });
		expect(text).toContain("entries left out for room");
		expect(sentBytes(text)).toBeLessThanOrEqual(MAX_REPORT_TEXT_BYTES);
	});
});

describe("dictation in a report (issue 1358)", () => {
	const snapshot = () => {
		const page = standIn();
		const taken = page.recorder.snapshot();
		page.recorder.stop();
		return taken;
	};

	test("says when it started and ended, with error codes, from however long ago", () => {
		const taken = snapshot();
		let now = taken.at - 5 * LOG_MS;
		const log = createDictationLog(() => now);
		log.note("start");
		now = taken.at - 2000;
		log.note("error", "no-speech");
		log.note("start refused", "InvalidStateError");
		const text = reportText({ ...facts, dictation: log.lines() }, taken);
		expect(text).toContain("Dictation, oldest first, in seconds before the report:\n  -300.0s start\n  -2.0s error no-speech\n  -2.0s start refused InvalidStateError\n");
		expect(reportText(facts, taken)).not.toContain("Dictation,");
	});

	test("keeps only the newest lines, and nothing that is not a code", () => {
		const log = createDictationLog(() => 0);
		log.note("error", "run the secret tests");
		log.note("error", "");
		expect(log.lines().map(line => line.what)).toEqual(["error (no code)", "error (no code)"]);
		for (let index = 0; index <= MAX_DICTATION_LINES; index += 1) log.note(`line ${index}`);
		expect([log.lines().length, log.lines()[0]!.what]).toEqual([MAX_DICTATION_LINES, "line 1"]);
	});
});
