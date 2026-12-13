import { describe, expect, test } from "bun:test";
import { changedFolds, openFolded, readFolded, serializeFolded, toggleFolded } from "../src/phone/folded";

describe("the repositories the phone's Workspace list has folded", () => {
	test("nothing saved, broken JSON, and the wrong shapes all read as none folded", () => {
		expect(readFolded(null)).toEqual([]);
		for (const text of ["", "{", "not json", "null", "7", "\"/a\"", "{\"/a\":true}", "[1]", "[\"/a\", 2]", "[null]", "[[\"/a\"]]"]) expect(readFolded(text)).toEqual([]);
	});

	test("a saved list reads back in its order, and a repeated path counts once", () => {
		expect(readFolded("[]")).toEqual([]);
		expect(readFolded(serializeFolded(["/work/b", "/work/a"]))).toEqual(["/work/b", "/work/a"]);
		expect(readFolded("[\"/work/a\", \"/work/b\", \"/work/a\"]")).toEqual(["/work/a", "/work/b"]);
	});

	test("a tap folds an open repository and opens a folded one, and leaves the others as they were", () => {
		const folded = toggleFolded(["/work/a"], "/work/b");
		expect(folded).toEqual(["/work/a", "/work/b"]);
		expect(toggleFolded(folded, "/work/a")).toEqual(["/work/b"]);
		expect(toggleFolded(toggleFolded(folded, "/work/b"), "/work/b")).toEqual(["/work/a", "/work/b"]);
		// The list it was given is not changed.
		expect(folded).toEqual(["/work/a", "/work/b"]);
	});

	test("opening takes a repository out of the list, and an unknown repository is already open, so the same list comes back", () => {
		const folded = ["/work/a", "/work/b"];
		expect(openFolded(folded, "/work/a")).toEqual(["/work/b"]);
		expect(openFolded(folded, "/work/unknown")).toBe(folded);
		expect(openFolded([], "/work/a")).toEqual([]);
	});

	test("a change on a paired phone touches the saved list only, and says what to save", () => {
		const folds = { saved: ["/work/a"], demo: ["/demo/a"] };
		expect(changedFolds(folds, false, paths => toggleFolded(paths, "/work/b"))).toEqual({ folds: { saved: ["/work/a", "/work/b"] }, save: "[\"/work/a\",\"/work/b\"]" });
	});

	test("a change in the demo touches the demo's list only, and saves nothing", () => {
		const folds = { saved: ["/work/a"], demo: ["/demo/a"] };
		expect(changedFolds(folds, true, paths => toggleFolded(paths, "/demo/a"))).toEqual({ folds: { demo: [] }, save: null });
	});

	test("opening a repository that is already open changes and saves nothing", () => {
		const folds = { saved: ["/work/a"], demo: [] };
		expect(changedFolds(folds, false, paths => openFolded(paths, "/work/b"))).toBeNull();
		expect(changedFolds(folds, true, paths => openFolded(paths, "/work/a"))).toBeNull();
	});
});
