import { ANSWER_NEW_MILLISECONDS } from "../../src/shared/answer-question";
import type { BrowserPage } from "./browser";

/** Longer than a new or moved card takes no press. */
const SETTLE = ANSWER_NEW_MILLISECONDS + 200;

/**
 * Press the button `selector` names, on a card that takes no press on buttons that moved a moment ago, until `done` is
 * true in the page. On a slow machine the buttons can move after the wait, so it is pressed again while it is there.
 */
export async function pressSettled(page: BrowserPage, selector: string, done: string, what: string): Promise<void> {
	const unheard = `!(${done}) && document.querySelector(${JSON.stringify(selector)})?.disabled === false`;
	for (let press = 0; press < 3 && await page.evaluate<boolean>(unheard); press += 1) {
		await page.middle(selector);
		await Bun.sleep(SETTLE);
		await page.clickAt(await page.middle(selector));
		await Bun.sleep(SETTLE);
	}
	await page.until(done, what);
}
