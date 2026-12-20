import { expect, test } from "bun:test";
import { changedSinceOpened, forPhone, saveIfUnchanged, textDigest } from "../src/shared/phone/file-saves";
import type { Engine } from "../src/shared/engine";
import { type FileContent, countLines } from "../src/shared/worktree-files";

/*
 * A phone's save is written only over the text it started from (issues 823 and 1080), tested once here for the
 * desktop's saves (src/bun/phone-file-saves.ts, which asks `changedSinceOpened` with the file open) and the demo
 * (src/phone/demo-engine.ts, which saves through `saveIfUnchanged`).
 */

const asText = (text: string): FileContent => ({ kind: "text", text, lines: countLines(text) });
const place = { repository: "/app", worktree: "/app", path: "notes.md" };

test("a file that still holds the text the edit started from may be saved over", () => {
	expect(changedSinceOpened("notes.md", textDigest("# Notes\n"), asText("# Notes\n"))).toBeNull();
});

test("a file that changed, or is no longer text, refuses the save with why and what it holds now", () => {
	for (const now of [asText("# Theirs\n"), { kind: "binary" } as const]) {
		expect(changedSinceOpened("notes.md", textDigest("# Notes\n"), now)).toEqual({
			outcome: "changed", path: "notes.md", content: now, message: "notes.md changed on the desktop since it was opened. Nothing was saved.",
		});
	}
});

test("a phone hears a save without its text, and a path out of the worktree without where it leads", () => {
	expect(forPhone({ outcome: "saved", path: "a", content: asText("x") })).toEqual({ outcome: "saved", path: "a" });
	expect(forPhone({ outcome: "outside", path: "a", message: "/elsewhere/a is outside", target: "/elsewhere/a" })).toEqual({ outcome: "outside", path: "a", message: "a leads outside this worktree. Nothing was saved." });
	expect(forPhone({ outcome: "missing", path: "a", message: "gone" })).toEqual({ outcome: "missing", path: "a", message: "gone" });
});

/** A disk of one file, read and written as an engine does: a write over anything but `expected` is refused. */
function disk(text: string | null): Pick<Engine, "readWorktreeFile" | "writeWorktreeFile"> & { writes: string[] } {
	let held = text;
	const writes: string[] = [];
	return {
		writes,
		readWorktreeFile: async () => held === null ? { outcome: "missing", path: place.path, message: "Nothing is at notes.md." } : { outcome: "read", path: place.path, content: asText(held) },
		writeWorktreeFile: async request => {
			if (request.expected !== held) return { outcome: "changed", path: place.path, content: asText(held ?? ""), message: "changed under the write" };
			held = request.text;
			writes.push(request.text);
			return { outcome: "saved", path: place.path, content: asText(held) };
		},
	};
}

test("saveIfUnchanged writes over the text it started from, and writes nothing over another or a file that is gone", async () => {
	const same = disk("# Notes\n");
	expect(await saveIfUnchanged(same, { ...place, text: "# Mine\n", base: textDigest("# Notes\n") })).toEqual({ outcome: "saved", path: "notes.md" });
	expect(same.writes).toEqual(["# Mine\n"]);

	const changed = disk("# Theirs\n");
	expect(await saveIfUnchanged(changed, { ...place, text: "# Mine\n", base: textDigest("# Notes\n") })).toMatchObject({ outcome: "changed", content: { text: "# Theirs\n" } });
	expect(changed.writes).toEqual([]);

	expect(await saveIfUnchanged(disk(null), { ...place, text: "x", base: textDigest("") })).toEqual({ outcome: "missing", path: "notes.md", message: "Nothing is at notes.md." });

	// A write's answer reaches a phone as `forPhone` words it: a link out of the worktree does not say where it leads.
	const linked = { ...disk("x"), writeWorktreeFile: async () => ({ outcome: "outside", path: "notes.md", message: "/elsewhere", target: "/elsewhere" }) as const };
	expect(await saveIfUnchanged(linked, { ...place, text: "y", base: textDigest("x") })).toEqual({ outcome: "outside", path: "notes.md", message: "notes.md leads outside this worktree. Nothing was saved." });
});
