import { expect, test } from "bun:test";
import { clearsFilter } from "../src/mainview/components/SidePanelStates";

test("Escape clears a filter with something typed, unless the view took the key", () => {
	const key = (key: string, defaultPrevented = false) => ({ key, defaultPrevented });
	expect(clearsFilter(key("Escape"), "dep")).toBe(true);
	expect(clearsFilter(key("Escape"), "")).toBe(false);
	expect(clearsFilter(key("Escape", true), "dep")).toBe(false);
	expect(clearsFilter(key("Enter"), "dep")).toBe(false);
});
