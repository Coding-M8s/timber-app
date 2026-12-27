import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { LaterScreen, drawLater } from "../src/phone/screens/LaterScreen";
import type { Status } from "../src/phone/screens/parts";
import type { LaterScreens } from "../src/phone/use-later-screens";

/* What stands where a screen loaded after the first draw will be (issue 1354). */

const draw = (failed: boolean, status: Status) => renderToStaticMarkup(<LaterScreen failed={failed} status={status} onBack={() => undefined} onReload={() => undefined} />);
const reloadButton = (markup: string) => /<button[^>]*>Reload<\/button>/.exec(markup)?.[0];

describe("the placeholder of a screen still to come", () => {
	test("says it is loading, with a way back and nothing to press besides", () => {
		const markup = draw(false, "connected");
		expect(markup).toContain("Loading…");
		expect(markup).toContain('aria-label="Back"');
		expect(reloadButton(markup)).toBeUndefined();
	});

	test("says it did not load, and offers to load the page again", () => {
		const markup = draw(true, "connected");
		expect(markup).toContain("This screen did not load. Reload the page to get it.");
		expect(reloadButton(markup)).not.toContain("disabled");
	});

	test("holds Reload while the desktop is away, since the page would not come back", () => {
		const markup = draw(true, "not-connected");
		expect(markup).toContain("once the desktop is connected again");
		expect(reloadButton(markup)).toContain("disabled");
	});
});

describe("a screen loaded after the first draw", () => {
	// A stand-in for the screens: nothing here loads them.
	const screens = {} as Exclude<LaterScreens, string>;
	const shown = (later: LaterScreens) => renderToStaticMarkup(<>{drawLater(later, "connected", () => undefined, got => <p>{got === screens ? "the screen" : "another"}</p>)}</>);

	test("is the loading placeholder until the screens are here", () => {
		expect(shown("loading")).toContain("Loading…");
	});

	test("is the failed placeholder when they did not load", () => {
		expect(shown("failed")).toContain("This screen did not load");
	});

	test("is the screen itself once they are here", () => {
		expect(shown(screens)).toBe("<p>the screen</p>");
	});
});
