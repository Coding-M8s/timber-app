import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { NO_KEYBOARD, type PageMeasures, hasTextFocus, keyboardInset, viewportReader, visiblePart, watchKeyboard } from "../src/phone/keyboard";
import { SettingsScreen } from "../src/phone/screens/SettingsScreen";
import { type PageSize, type TurnPage, TURN_HELP, leftShort, pageSize, turnHelp, watchTurns, withoutFit } from "../src/phone/turn-repair";

/* Issue 1159: an iPhone's home-screen app after a turn, as webkit.org/b/322083, 259902 and 336381 say it reads, and what Settings says of a screen that does not turn. No iPhone was used. */

const GOOD: PageSize = { innerWidth: 867, innerHeight: 669, clientHeight: 669, pageTop: 0, scale: 1 };
const BAD: PageSize = { innerWidth: 867, innerHeight: 669, clientHeight: 587, pageTop: -82, scale: 1 };
/* Upright, as measured on a page that fills the screen (issue 1187): `clientHeight` stays short. */
const UPRIGHT: PageSize = { innerWidth: 430, innerHeight: 932, clientHeight: 873, pageTop: 0, scale: 1 };
const CONTENT = "width=device-width, initial-scale=1, viewport-fit=cover";
const SHORTER = "width=device-width, initial-scale=1";

test("a page is short when it is less high than its window or starts below its top, and never while pinch zoomed", () => {
	expect([GOOD, BAD, { ...GOOD, clientHeight: 587 }, { ...GOOD, pageTop: -82 }, { ...BAD, scale: 1.5 }].map(leftShort)).toEqual([false, true, true, true, false]);
	expect(withoutFit(CONTENT)).toBe(SHORTER);
});

test("upright, a short clientHeight says nothing, but a page starting below its top still does (issue 1187)", () => {
	expect([UPRIGHT, { ...UPRIGHT, pageTop: -59 }].map(leftShort)).toEqual([false, true]);
});

test("the page's size is read from the window, with or without a visual viewport", () => {
	const window = { innerWidth: 867, innerHeight: 669, scrollY: 0, document: { documentElement: { clientHeight: 587 } } };
	expect(pageSize({ ...window, visualViewport: { pageTop: -82, scale: 1 } })).toEqual(BAD);
	expect(pageSize({ ...window, scrollY: -82, visualViewport: null })).toEqual(BAD);
});

/** A page whose time passes only when told, and every value its viewport tag was given. */
function standIn(size: PageSize) {
	const page = { size, typing: false, touched: false, visibilityState: "visible" };
	const written: string[] = [];
	const waiting = new Set<{ at: number; act: () => void }>();
	let now = 0;
	let content = CONTENT;
	const window = new EventTarget();
	const document = Object.defineProperty(new EventTarget(), "visibilityState", { get: () => page.visibilityState }) as TurnPage["document"];
	const turnPage: TurnPage = {
		window, document,
		size: () => page.size,
		typing: () => page.typing,
		touched: () => page.touched,
		tag: {
			get content() { return content; },
			set content(value) {
				content = value;
				written.push(value);
			},
		},
		after(ms, act) {
			const entry = { at: now + ms, act };
			waiting.add(entry);
			return () => void waiting.delete(entry);
		},
	};
	const pass = (ms: number) => {
		const end = now + ms;
		for (;;) {
			const next = [...waiting].filter(entry => entry.at <= end).sort((a, b) => a.at - b.at)[0];
			if (next === undefined) break;
			waiting.delete(next);
			now = next.at;
			next.act();
		}
		now = end;
	};
	const stop = watchTurns(turnPage);
	return {
		page, written, waiting, pass, stop,
		turn: () => window.dispatchEvent(new Event("orientationchange")),
		say: (name: string) => document.dispatchEvent(new Event(name)),
	};
}

describe("the repair after a turn", () => {
	test("writes the viewport tag again when two looks found the page short, and puts it back", () => {
		const { page, written, pass, turn, waiting } = standIn(GOOD);
		pass(10_000);
		expect([written, waiting.size]).toEqual([[], 0]);
		turn();
		page.size = BAD;
		pass(999);
		expect(written).toEqual([]);
		pass(1);
		expect(written).toEqual([SHORTER]);
		page.size = GOOD;
		pass(10_000);
		expect([written, waiting.size]).toEqual([[SHORTER, CONTENT], 0]);
	});

	test("never writes the tag of an upright page whose clientHeight alone is short (issue 1187)", () => {
		const { written, pass, say, turn } = standIn(UPRIGHT);
		pass(10_000);
		turn();
		pass(10_000);
		say("visibilitychange");
		pass(10_000);
		say("focusout");
		pass(10_000);
		expect(written).toEqual([]);
	});

	test("gives up after two repairs, until the next turn", () => {
		const { written, pass, turn } = standIn(BAD);
		pass(60_000);
		expect(written).toEqual([SHORTER, CONTENT, SHORTER, CONTENT]);
		turn();
		pass(60_000);
		expect(written).toHaveLength(8);
	});

	test("leaves a page alone that only bounces", () => {
		const { page, written, pass } = standIn({ ...GOOD, pageTop: -30 });
		pass(500);
		page.size = { ...GOOD, pageTop: -12 };
		pass(500);
		page.size = GOOD;
		pass(10_000);
		expect(written).toEqual([]);
	});

	test("waits while a finger is down, and while a text field has the focus until it is left", () => {
		const { page, written, pass, say, turn } = standIn(BAD);
		page.touched = true;
		pass(10_000);
		expect(written).toEqual([]);
		page.touched = false;
		page.typing = true;
		turn();
		pass(10_000);
		expect(written).toEqual([]);
		page.typing = false;
		say("focusout");
		pass(1_050);
		expect(written).toEqual([SHORTER, CONTENT]);
	});

	test("looks again when the app comes back, and never leaves the tag changed when it goes away or is stopped", () => {
		const { page, written, pass, say, stop, turn, waiting } = standIn(GOOD);
		pass(10_000);
		page.size = BAD;
		say("visibilitychange");
		pass(1_000);
		expect(written).toEqual([SHORTER]);
		page.visibilityState = "hidden";
		say("visibilitychange");
		expect([written, waiting.size]).toEqual([[SHORTER, CONTENT], 0]);
		stop();
		turn();
		expect(waiting.size).toBe(0);
	});
});

describe("the keyboard in the home-screen app", () => {
	const field = { matches: () => true };
	const pageOf = (activeElement: { matches(): boolean } | null): PageMeasures => ({ innerWidth: 390, innerHeight: 844, document: { documentElement: { clientWidth: 390, clientHeight: 844 }, activeElement } });

	test("is closed while no text field has the focus, whatever height iOS kept and whatever was read before", () => {
		const page = pageOf(field);
		const viewport = { height: 500, offsetTop: 0, scale: 1 };
		const read = viewportReader(page, viewport, true);
		expect(keyboardInset(read(), 0)).toBe(344);
		const open = visiblePart(read(), { width: 390, tallest: 926, part: NO_KEYBOARD.part });
		expect(open.part).toEqual({ top: 0, height: 500, open: true });
		page.document.activeElement = null;
		expect(keyboardInset(read(), 344)).toBe(0);
		// 926 was seen in the middle of a turn: it would still say "open".
		expect(visiblePart(read(), open)).toEqual({ width: 390, tallest: 844, part: NO_KEYBOARD.part });
		// Also zoomed, as iOS says after some turns with no pinch.
		viewport.scale = 1.159;
		expect(keyboardInset(read(), 344)).toBe(0);
	});

	test("elsewhere the reading stands without a focus, as before", () => {
		expect(keyboardInset(viewportReader(pageOf(null), { height: 500, offsetTop: 0, scale: 1 })(), 0)).toBe(344);
	});

	test("a height below zero is no reading, zoomed or not, in a field or not", () => {
		for (const scale of [1, 1.159]) for (const ownApp of [true, false]) {
			const reading = viewportReader(pageOf(field), { height: -33554432, offsetTop: 0, scale }, ownApp)();
			expect(keyboardInset(reading, 300)).toBe(0);
			expect(visiblePart(reading, NO_KEYBOARD).part).toEqual(NO_KEYBOARD.part);
		}
	});

	test("a field is one that takes text", () => {
		const asked: string[] = [];
		expect(hasTextFocus({ document: { ...pageOf(null).document, activeElement: { matches: (selector: string) => asked.push(selector) > 0 } } })).toBe(true);
		expect(asked[0]).toContain("textarea");
		expect(hasTextFocus(pageOf(null))).toBe(false);
	});

	test("is read again when a field is entered or left, but not between two fields, and only there", async () => {
		const viewport = new EventTarget() as VisualViewport;
		const fields = new EventTarget();
		let heard = 0;
		const count = () => void (heard += 1);
		watchKeyboard(viewport, fields, false, count)();
		fields.dispatchEvent(new Event("focusin"));
		expect(heard).toBe(1);
		let again = () => {};
		const read = new Promise<void>(resolve => { again = resolve; });
		heard = 0;
		const stop = watchKeyboard(viewport, fields, true, () => {
			count();
			if (heard === 3) again();
		});
		fields.dispatchEvent(new Event("focusout"));
		fields.dispatchEvent(new Event("focusin"));
		expect(heard).toBe(2);
		fields.dispatchEvent(new Event("focusout"));
		expect(heard).toBe(2);
		await read;
		stop();
		fields.dispatchEvent(new Event("focusin"));
		expect(heard).toBe(3);
	});
});

describe("what Settings says of a screen that does not turn", () => {
	const phone = (apple: boolean, ownApp: boolean) => ({ apple: () => apple, ownApp: () => ownApp });
	const ignore = () => undefined;
	const settings = (turning: ReturnType<typeof turnHelp>) => renderToStaticMarkup(<SettingsScreen orchestration={{ on: false, desktop: null, change: ignore }} status="connected" push={null} colors="full" turning={turning} onChangeColors={ignore} onBack={ignore} onDisconnect={ignore} />);

	test("an iPhone's tab hears of the rotation lock, its app also of Safari, and another phone nothing", () => {
		expect(turnHelp(phone(false, false))).toBeNull();
		expect(turnHelp(phone(true, false))).toEqual({ title: TURN_HELP.title, note: TURN_HELP.tab });
		expect(turnHelp(phone(true, true))).toEqual({ title: TURN_HELP.title, note: TURN_HELP.app });
		expect(TURN_HELP.app).toContain("use Timber in Safari");
	});

	test("it is a row with no switch, and no row at all on another phone", () => {
		expect(settings(turnHelp(phone(true, true)))).toContain(TURN_HELP.app);
		expect(settings(null)).not.toContain("data-note=\"turning\"");
	});
});
