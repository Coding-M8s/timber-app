import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChopCardLine, ChopsPanelRow } from "../src/mainview/chops-panel-format";
import type { PlacedChop } from "../src/mainview/chops-panel-layout";
import { ChopGroupHeading } from "../src/mainview/components/ChopGroupHeading";
import { ChopCard } from "../src/mainview/components/ChopCard";
import type { HoverCardParts } from "../src/mainview/components/HoverCard";
import type { ListedChop } from "../src/shared/chops";

/** A chop's card as drawn (issue 1451). What opens and closes it is in chops-card-browser.test.ts. */

const chop: ListedChop = { name: "Dev", kind: "command", text: "bun run dev\nbun run watch", description: "Serve it", agent: null, source: "personal-every", sound: null };
const row = (change: Partial<ListedChop> = {}, more: Partial<ChopsPanelRow> = {}): ChopsPanelRow => ({ chop: { ...chop, ...change }, favorite: false, match: null, action: "run", word: "Run", label: "Run Dev", blocked: null, running: null, runBlocked: null, ...more });
const parts = (by: "pointer" | "keys"): HoverCardParts => ({ shown: "Dev", by, describedBy: "card-text", row: () => null!, card: null!, rest: () => {}, open: () => {}, close: () => {}, focusQuietly: () => {} });
const lines: ChopCardLine[] = [{ term: "Runs in", text: "a new terminal, in main", note: null }, { term: "From", text: "Shared in .timber/chops.json", note: "Asks before its first run" }];
const draw = (which: ChopsPanelRow, by: "pointer" | "keys" = "pointer", editBlocked: string | null = null) => renderToStaticMarkup(
	<ChopCard row={which} lines={lines} editBlocked={editBlocked} parts={parts(by)} actions={{ onFavorite: () => {}, onCopy: () => {}, onOpen: () => {}, onRun: () => {} }} />,
);

describe("a chop's card", () => {
	test("has its name, description, whole text, lines with their notes, and its buttons", () => {
		const card = draw(row());
		expect(card).toContain('aria-label="Details of Dev"');
		expect(card).toContain("Serve it");
		expect(card).toContain("bun run dev\nbun run watch</pre>");
		expect(card).toContain("Asks before its first run");
		for (const label of ["Add to Favorites", "Copy command", "Edit", "Run Dev"]) expect(card).toContain(`aria-label="${label}"`);
		expect(card).not.toContain("↵");
	});

	test("without a description has no empty line for it; opened by the keys, Run names its key", () => {
		expect(draw(row({ description: "" }))).not.toContain("<p>");
		expect(draw(row(), "keys")).toContain("↵");
	});

	test("a favorite's star takes it out, and a file chop has View, which stays on while yours cannot change", () => {
		const card = draw(row({ source: "repository-file" }, { favorite: true }), "pointer", "Unread settings.");
		expect(card).toMatch(/aria-label="Remove from Favorites" aria-pressed="true" aria-disabled="true" title="Unread settings."/);
		expect(card).toMatch(/aria-label="View"[^>]*aria-disabled="false"/);
		expect(draw(row(), "pointer", "Unread settings.")).toMatch(/aria-label="Edit"[^>]*aria-disabled="true"/);
	});

	test("a chop that cannot run says why on Run", () => {
		expect(draw(row({}, { blocked: "Select a worktree first." }))).toMatch(/aria-disabled="true"[^>]*title="Select a worktree first."[^>]*>Run/);
	});
});

describe("a group's heading (issue 1455)", () => {
	const placed = (more: Partial<ChopsPanelRow>, key: string): PlacedChop => ({ key, row: row({}, more), part: "group", shared: 0 } as PlacedChop);
	const heading = (open: boolean, running: ChopsPanelRow["running"]) => renderToStaticMarkup(
		<ChopGroupHeading
			group={{ key: "group\ntest", id: "test", word: "test", open, chops: [placed({}, "a"), placed({ running }, "b")] }}
			rowsId="rows" current focusTarget={false} onFocus={() => {}} onKeyDown={() => {}} onToggle={() => {}}
		/>,
	);

	test("says that one of its chops runs while it is closed, and leaves it to the row while it is open", () => {
		const session = { id: "s1", name: "Test" };
		expect(heading(false, session)).toContain('role="img" aria-label="Running"');
		expect(heading(false, null)).not.toContain("chop-running-dot");
		expect(heading(true, session)).not.toContain("chop-running-dot");
	});
});
