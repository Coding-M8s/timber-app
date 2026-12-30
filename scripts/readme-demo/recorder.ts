import type { BrowserPage } from "../../tests/support/browser";

/**
 * Films one scene of the README's demo (../record-readme-demo.ts). Each frame
 * is drawn, then taken, and says itself how long it shows, so the scene plays
 * the same however slow the machine is.
 */

export const WIDTH = 1200;
export const HEIGHT = 752;
/** The height of the caption over the window. */
export const CAPTION = 64;
/** Pixels drawn for each CSS pixel, so the text stays sharp on a dense screen. */
export const SCALE = 1.25;
/** Frames in a second. */
export const RATE = 30;
const FRAME = 1000 / RATE;
/** A still window is looked at once a turn of the app's spinners, which move six times a second. */
const TURN = RATE / 6;

/** A picture, and how many frames it shows for. */
export interface Frame { png: Uint8Array; count: number }
interface Point { x: number; y: number }
export type Recorder = Awaited<ReturnType<typeof createRecorder>>;

/** The pointer a headless browser does not draw, no scrollbars, no blinking caret, and a hairline around the window. */
const DRESS = `(() => {
	const style = document.createElement("style");
	style.textContent = "::-webkit-scrollbar { display: none } * { scrollbar-width: none !important; caret-color: transparent !important }";
	document.head.append(style);
	const layer = document.createElement("div");
	layer.id = "demo-layer";
	layer.popover = "manual";
	layer.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:none;pointer-events:none;overflow:hidden;box-shadow:inset 0 0 0 1px #3a3f47";
	layer.innerHTML = '<svg id="demo-pointer" width="24" height="24" viewBox="0 0 22 22" style="position:absolute;left:0;top:0;transform-origin:3px 2px"><path d="M3 2v15.5l4-3.7 2.6 6 2.7-1.2-2.6-5.8h5.6z" fill="#fff" stroke="#111" stroke-width="1.3" stroke-linejoin="round"/></svg>';
	document.body.append(layer);
	layer.showPopover();
})()`;

/** Step every animation on by hand: the page's own clock runs at the recorder's speed, not the viewer's. */
const step = (milliseconds: number) => `(() => {
	for (const animation of document.getAnimations()) {
		const { endTime } = animation.effect.getComputedTiming();
		const next = Number(animation.currentTime ?? 0) + ${milliseconds};
		if (next >= endTime) { animation.finish(); continue; }
		animation.pause();
		animation.currentTime = next;
	}
})()`;

/** Whether something moves that ends, such as a toast coming in, which needs every frame. */
const MOVING = `document.getAnimations().some(animation => animation.playState !== "finished" && Number.isFinite(animation.effect.getComputedTiming().endTime))`;

/** Slow at both ends. */
export const eased = (part: number) => part < 0.5 ? 4 * part ** 3 : 1 - (-2 * part + 2) ** 3 / 2;

export async function createRecorder(page: BrowserPage) {
	const frames: Frame[] = [];
	let pointer: Point = { x: 640, y: 640 };

	const place = (at: Point, pressed = false) => page.evaluate(`(() => {
		const layer = document.getElementById("demo-layer");
		// A dialog opened since is above it in the top layer.
		if (document.querySelector("dialog[open]")) { layer.hidePopover(); layer.showPopover(); }
		document.getElementById("demo-pointer").style.transform = "translate(${at.x - 3}px, ${at.y - 2}px) scale(${pressed ? 0.82 : 1})";
	})()`);
	await page.evaluate(DRESS);
	await place(pointer);

	/** Let `count` frames pass, and take the window as it is then. */
	async function take(count = 1): Promise<void> {
		await page.evaluate(step(count * FRAME));
		const png = await page.screenshot();
		const last = frames.at(-1);
		if (last && Buffer.compare(last.png, png) === 0) last.count += count;
		else frames.push({ png, count });
	}

	/** Let this much time pass on screen. */
	async function hold(milliseconds: number): Promise<void> {
		for (let left = Math.round(milliseconds / FRAME); left > 0;) {
			const count = Math.min(left, await page.evaluate<boolean>(MOVING) ? 1 : TURN);
			await take(count);
			left -= count;
		}
	}

	/** Draw every frame of something that goes from 0 to 1 in this time. */
	async function over(milliseconds: number, draw: (part: number) => Promise<unknown>): Promise<void> {
		const count = Math.round(milliseconds / FRAME);
		for (let index = 1; index <= count; index++) {
			await draw(eased(index / count));
			await take();
		}
	}

	async function moveTo(to: Point): Promise<void> {
		const from = pointer;
		const distance = Math.hypot(to.x - from.x, to.y - from.y);
		if (distance < 2) return;
		await over(Math.min(900, 380 + distance * 0.7), async part => {
			pointer = { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part };
			await place(pointer);
			await page.pointAt({ x: Math.round(pointer.x), y: Math.round(pointer.y) });
		});
	}

	/** Move to the element `expression` finds. */
	async function point(expression: string, what: string): Promise<void> {
		await page.until(`Boolean(${expression})`, `${what} is there`);
		await moveTo(await page.evaluate<Point>(`(() => { const box = (${expression}).getBoundingClientRect(); return { x: Math.round(box.left + Math.min(box.width / 2, 90)), y: Math.round(box.top + box.height / 2) }; })()`));
	}

	/** Move to the element `expression` finds, and press it. `settled` is true once the page has answered. */
	async function press(expression: string, settled: string, what: string): Promise<void> {
		await point(expression, what);
		await hold(170);
		await place(pointer, true);
		await take(4);
		await page.clickAt(pointer);
		await page.until(settled, what);
		await place(pointer);
	}

	/** Scroll the element `expression` finds to `top`, or to its end. */
	async function scroll(expression: string, top: number | "end"): Promise<void> {
		const [from, to] = await page.evaluate<[number, number]>(`(part => { const end = part.scrollHeight - part.clientHeight; return [part.scrollTop, Math.min(end, ${top === "end" ? "end" : top})]; })(${expression})`);
		if (from === to) return;
		await over(700, part => page.evaluate(`(${expression}).scrollTop = ${from + (to - from) * part}`));
	}

	async function type(text: string): Promise<void> {
		for (const letter of text) {
			await page.type(letter);
			await take(2);
		}
	}

	/**
	 * Open the select `expression` finds, and pick the option of this value. A
	 * headless browser draws no list for a select, so one with the select's own
	 * options is drawn where the browser puts it.
	 */
	async function pick(expression: string, value: string, what: string): Promise<void> {
		await point(expression, what);
		await hold(170);
		await place(pointer, true);
		await take(4);
		await place(pointer);
		await page.evaluate(`(() => {
			const field = ${expression};
			const box = field.getBoundingClientRect();
			const list = document.createElement("div");
			list.id = "demo-list";
			list.style.cssText = "position:absolute;box-sizing:border-box;padding:4px;border:1px solid #4a4f58;border-radius:6px;background:#1d1f24;color:#eceef1;box-shadow:0 10px 28px #000a;font:" + getComputedStyle(field).font + ";left:" + box.left + "px;top:" + (box.bottom + 3) + "px;width:" + box.width + "px";
			for (const option of field.options) {
				const row = document.createElement("div");
				row.textContent = option.textContent;
				row.dataset.value = option.value;
				row.style.cssText = "padding:6px 8px;border-radius:4px";
				list.append(row);
			}
			document.getElementById("demo-pointer").before(list);
		})()`);
		const row = `document.querySelector('#demo-list [data-value=${JSON.stringify(value)}]')`;
		await hold(700);
		const to = await page.evaluate<Point>(`(() => { const box = ${row}.getBoundingClientRect(); return { x: box.left + 70, y: box.top + box.height / 2 }; })()`);
		const from = pointer;
		await over(500, async part => {
			pointer = { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part };
			await place(pointer);
			await page.evaluate(`for (const row of document.getElementById("demo-list").children) { const box = row.getBoundingClientRect(); row.style.background = ${pointer.y} >= box.top && ${pointer.y} < box.bottom ? "#3b4252" : "none"; }`);
		});
		await hold(500);
		await place(pointer, true);
		await take(4);
		await page.evaluate(`(() => {
			document.getElementById("demo-list").remove();
			const field = ${expression};
			Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(field, ${JSON.stringify(value)});
			field.dispatchEvent(new Event("change", { bubbles: true }));
		})()`);
		await place(pointer);
	}

	/**
	 * Open the window as `change` leaves it in a growing circle over the window
	 * as it was. The edge is sharp, so no two colors are ever mixed.
	 */
	async function reveal(change: () => Promise<void>): Promise<void> {
		await page.evaluate(`document.getElementById("demo-pointer").style.visibility = "hidden"`);
		const before = Buffer.from(await page.screenshot()).toString("base64");
		await page.evaluate(`(async () => {
			const old = document.createElement("img");
			old.id = "demo-old";
			old.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
			old.src = "data:image/png;base64,${before}";
			await old.decode();
			document.getElementById("demo-pointer").before(old);
			document.getElementById("demo-pointer").style.visibility = "visible";
		})()`);
		await change();
		const reach = Math.hypot(WIDTH, HEIGHT) / 2 + 2;
		await over(800, part => page.evaluate(`document.getElementById("demo-old").style.maskImage = "radial-gradient(circle at 50% 50%, transparent ${part * reach}px, black ${part * reach + 1}px)"`));
		await page.evaluate(`document.getElementById("demo-old").remove()`);
	}

	return { page, frames, hold, point, press, pick, scroll, type, reveal };
}
