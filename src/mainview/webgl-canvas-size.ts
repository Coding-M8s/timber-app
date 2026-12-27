/**
 * Shows each canvas of a terminal's WebGL drawing at its own size in device
 * pixels (issue 1350).
 *
 * xterm.js sets a canvas's CSS size in whole CSS pixels. At a fractional scale
 * that is a fraction of a device pixel off the canvas's size at some pane
 * sizes, and the web view resamples it, which softens the text. Where the web
 * view reports device pixel sizes, xterm.js corrects the canvas itself.
 * WebKitGTK does not, so the CSS size is set here after each time xterm.js
 * sets it.
 */

/**
 * The CSS size that shows a canvas at its own device size at this scale, or
 * null to leave xterm's: at a whole scale nothing is changed.
 */
export function deviceCssSize(canvas: { width: number; height: number }, scale: number): { width: string; height: string } | null {
	if (Number.isInteger(scale)) return null;
	return { width: `${canvas.width / scale}px`, height: `${canvas.height / scale}px` };
}

/** Whether the web view reports device pixel sizes, which xterm.js then corrects its canvas by. */
export function reportsDevicePixels(entry: { prototype: object } | undefined = globalThis.ResizeObserverEntry): boolean {
	return entry !== undefined && "devicePixelContentBoxSize" in entry.prototype;
}

function sizeToDevice(canvas: HTMLCanvasElement): void {
	const size = deviceCssSize(canvas, window.devicePixelRatio);
	if (size !== null) Object.assign(canvas.style, size);
}

/**
 * Keeps the canvases of the WebGL drawing in `host` at their device size for
 * as long as they live: nothing has to stop it, as it goes with them. The
 * scale is read at each change, so a zoom while they show counts too.
 */
export function keepCanvasesOnDevicePixels(host: ParentNode): void {
	if (reportsDevicePixels()) return;
	for (const canvas of host.querySelectorAll<HTMLCanvasElement>(".xterm-screen > canvas")) {
		const observer = new MutationObserver(() => {
			sizeToDevice(canvas);
			// Its own change is not one to answer.
			observer.takeRecords();
		});
		// A new size in device pixels, or xterm.js setting the CSS size again.
		observer.observe(canvas, { attributeFilter: ["width", "height", "style"] });
		sizeToDevice(canvas);
	}
}
