import { describe, expect, test } from "bun:test";
import { deviceCssSize, reportsDevicePixels } from "../src/mainview/webgl-canvas-size";

describe("the CSS size of a WebGL canvas (issue 1350)", () => {
	test.each([1.25, 1.5, 1.6, 1.75])("at a scale of %d it is the device size divided by the scale", scale => {
		const size = deviceCssSize({ width: 703, height: 297 }, scale)!;
		expect(size).toEqual({ width: `${703 / scale}px`, height: `${297 / scale}px` });
		expect(parseFloat(size.width) * scale).toBeCloseTo(703, 9);
		expect(parseFloat(size.height) * scale).toBeCloseTo(297, 9);
	});

	test.each([1, 2])("at a scale of %d xterm's size is left alone", scale => {
		expect(deviceCssSize({ width: 703, height: 297 }, scale)).toBeNull();
	});

	test("a web view that reports device pixel sizes is left to xterm.js", () => {
		class Reports {
			get devicePixelContentBoxSize() {
				return [];
			}
		}
		expect(reportsDevicePixels(Reports)).toBe(true);
		expect(reportsDevicePixels(class {})).toBe(false);
		expect(reportsDevicePixels(undefined)).toBe(false);
	});
});
