import { FFIType, dlopen, ptr } from "bun:ffi";

/**
 * Moves and clicks the mouse of the X display in DISPLAY through the XTEST
 * extension, for the desktop tests (docs/architecture.md, "The desktop
 * test"): the web view gets the events a real mouse gives, not ones made by
 * script in the page. Only for a display of the test's own.
 */
export interface Point {
	x: number;
	y: number;
}

export interface Pointer {
	click(at: Point, button?: "left" | "right"): Promise<void>;
	/** Press at `from`, move to `to` in steps, and let go there. */
	drag(from: Point, to: Point): Promise<void>;
	close(): void;
}

const BUTTONS = { left: 1, right: 3 } as const;
/** Between two events, so the web view handles each as it comes from a hand. */
const PAUSE = 25;
const DRAG_STEPS = 12;
/** Xlib's RevertToParent. */
const REVERT_TO_PARENT = 2;

export function openPointer(): Pointer {
	const x11 = dlopen("libX11.so.6", {
		XOpenDisplay: { args: [FFIType.ptr], returns: FFIType.ptr },
		XSync: { args: [FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
		XDefaultRootWindow: { args: [FFIType.ptr], returns: FFIType.u64 },
		XQueryPointer: { args: Array<FFIType>(9).fill(FFIType.ptr).with(1, FFIType.u64), returns: FFIType.i32 },
		XSetInputFocus: { args: [FFIType.ptr, FFIType.u64, FFIType.i32, FFIType.u64], returns: FFIType.i32 },
		XCloseDisplay: { args: [FFIType.ptr], returns: FFIType.i32 },
	});
	const xtst = dlopen("libXtst.so.6", {
		XTestFakeMotionEvent: { args: [FFIType.ptr, FFIType.i32, FFIType.i32, FFIType.i32, FFIType.u64], returns: FFIType.i32 },
		XTestFakeButtonEvent: { args: [FFIType.ptr, FFIType.u32, FFIType.i32, FFIType.u64], returns: FFIType.i32 },
	});
	const display = x11.symbols.XOpenDisplay(null);
	if (display === null) throw new Error("The X display in DISPLAY could not be opened.");

	const sent = async () => {
		x11.symbols.XSync(display, 0);
		await Bun.sleep(PAUSE);
	};
	const move = async ({ x, y }: Point) => {
		xtst.symbols.XTestFakeMotionEvent(display, -1, Math.round(x), Math.round(y), 0);
		await sent();
	};
	const button = async (which: number, down: boolean) => {
		xtst.symbols.XTestFakeButtonEvent(display, which, down ? 1 : 0, 0);
		await sent();
	};

	/** Give the keyboard to the window under the mouse, as a window manager does on a press. The test's display has none. */
	const focusUnder = async () => {
		const child = new BigUint64Array(1);
		const unused = new BigUint64Array(6);
		const at = (index: number) => ptr(unused, index * 8);
		x11.symbols.XQueryPointer(display, x11.symbols.XDefaultRootWindow(display), at(0), ptr(child), at(1), at(2), at(3), at(4), at(5));
		if (child[0] === 0n) throw new Error("No window is under the mouse.");
		x11.symbols.XSetInputFocus(display, child[0]!, REVERT_TO_PARENT, 0);
		await sent();
	};

	return {
		async click(at, which = "left") {
			await move(at);
			await focusUnder();
			await button(BUTTONS[which], true);
			await button(BUTTONS[which], false);
		},
		async drag(from, to) {
			await move(from);
			await focusUnder();
			await button(BUTTONS.left, true);
			for (let step = 1; step <= DRAG_STEPS; step++) {
				await move({ x: from.x + ((to.x - from.x) * step) / DRAG_STEPS, y: from.y + ((to.y - from.y) * step) / DRAG_STEPS });
			}
			await button(BUTTONS.left, false);
		},
		close() {
			x11.symbols.XCloseDisplay(display);
			x11.close();
			xtst.close();
		},
	};
}
