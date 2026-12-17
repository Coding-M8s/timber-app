import type { PhonePage } from "./browser";

/*
 * A press and hold on the phone page (issues 912 and 913), with a real touch: the finger goes down in the middle of an
 * element and stays still, so the page's own timer runs, and lifts once the page shows that the hold is over, however
 * long that takes. Kept apart from the page tests that use it.
 */

/** The middle of the first element that matches, in the page's coordinates. */
const middleOf = (phone: PhonePage, selector: string) => phone.evaluate<{ x: number; y: number }>(`(() => {
	const element = document.querySelector(${JSON.stringify(selector)});
	if (element === null) throw new Error("No element matches " + ${JSON.stringify(selector)});
	element.scrollIntoView({ block: "center" });
	const box = element.getBoundingClientRect();
	return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
})()`);

/** Put a finger down on an element and keep it there until it lifted what it is on, ready to be dragged. The finger is still down. Answers the point it pressed. */
export async function holdUntilLifted(phone: PhonePage, selector: string): Promise<{ x: number; y: number }> {
	const at = await middleOf(phone, selector);
	await phone.finger.down(at);
	await phone.until(`document.querySelector("[data-lifted]")`, "the press and hold lifted the thing");
	return at;
}

/**
 * A whole press and hold that moves nothing. The finger lifts once the hold is over: when the thing is lifted, whose
 * sheet then opens, or, on a button inside a row and on what has no other place to go, when the sheet opened already.
 */
export async function pressAndHold(phone: PhonePage, selector: string): Promise<void> {
	await phone.finger.down(await middleOf(phone, selector));
	await phone.until(`document.querySelector("[data-lifted], [data-sheet=color]")`, "the press and hold was heard");
	await phone.finger.up();
}
