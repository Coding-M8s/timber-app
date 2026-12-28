import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Marked, markedRuns } from "../src/mainview/components/search-box-parts";

describe("the letters a search marks", () => {
	test("letters next to each other share one mark, and with none the text is as it was", () => {
		expect(renderToStaticMarkup(<Marked text="Deploy staging" positions={[0, 1, 7]} />)).toBe('<mark class="palette-mark">De</mark>ploy <mark class="palette-mark">s</mark>taging');
		expect(renderToStaticMarkup(<Marked text="Deploy" positions={[]} className="chop-mark" />)).toBe("Deploy");
		expect(markedRuns("", [])).toEqual([]);
	});

	test("a character of two units before them does not move the marks", () => {
		expect(markedRuns("🚀 go", [3, 4])).toEqual([{ text: "🚀 ", marked: false }, { text: "go", marked: true }]);
	});
});
