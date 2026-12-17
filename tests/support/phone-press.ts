import type { PhonePage } from "./browser";

/*
 * A press and hold on the phone page (issue 912), with a real touch: the finger goes down in the middle of an
 * element and stays still, so the page's own timer runs, and lifts once the sheet it opens is there, however long
 * that takes. Kept apart from the page tests that use it.
 */

/** The middle of the first element that matches, in the page's coordinates. */
const middleOf = (phone: PhonePage, selector: string) => phone.evaluate<{ x: number; y: number }>(`(() => {
	const element = document.querySelector(${JSON.stringify(selector)});
	if (element === null) throw new Error("No element matches " + ${JSON.stringify(selector)});
	element.scrollIntoView({ block: "center" });
	const box = element.getBoundingClientRect();
	return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
})()`);

/** Put a finger down on an element and keep it there until the sheet opened. The finger is still down. Answers the point it pressed. */
export async function holdUntilSheet(phone: PhonePage, selector: string): Promise<{ x: number; y: number }> {
	const at = await middleOf(phone, selector);
	await phone.finger.down(at);
	await phone.until(`document.querySelector("[data-sheet=color]")`, "the press and hold opened the sheet");
	return at;
}

/** A whole press and hold: the finger lifts once the sheet opened. */
export async function pressAndHold(phone: PhonePage, selector: string): Promise<void> {
	await holdUntilSheet(phone, selector);
	await phone.finger.up();
}
