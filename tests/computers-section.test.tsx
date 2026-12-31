import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ComputersSectionView, type ComputersSectionViewProps } from "../src/mainview/components/settings/ComputersSection";
import { NO_COMPUTERS, REMOVE_NOTE, describeReach } from "../src/mainview/computers-format";
import type { SavedComputer } from "../src/shared/computers";

const tower: SavedComputer = { id: "a", name: "tower", addresses: ["http://192.168.1.30:7420", "https://tower.tail1.ts.net:7420"] };

const view = (more: Partial<ComputersSectionViewProps> = {}) => renderToStaticMarkup(
	<ComputersSectionView list={{ computers: [], problem: null }} reach={{}} problem={null} adding={false} onAdd={async () => true} onRename={() => {}} onRemove={() => {}} onCheck={() => {}} {...more} />,
);

describe("Settings, Computers", () => {
	test("with none says so, and that Remove forgets a computer here only", () => {
		expect(view()).toContain(NO_COMPUTERS);
		expect(view()).toContain(REMOVE_NOTE);
	});

	test("gives each computer a card with its addresses, its buttons, and whether it can be reached", () => {
		const html = view({ list: { computers: [tower], problem: null }, reach: { a: { state: "unreachable" } } });
		expect(html).toContain("tower");
		for (const address of tower.addresses) expect(html).toContain(address);
		for (const name of ["Check tower again", "Rename tower", "Remove tower"]) expect(html).toContain(`aria-label="${name}"`);
		expect(html).toContain("Not reachable");
		expect(html).not.toContain(NO_COMPUTERS);
	});

	test("says why the list cannot be read, instead of that there are none", () => {
		const html = view({ list: { computers: [], problem: "The keyring is locked." } });
		expect(html).toContain("The keyring is locked.");
		expect(html).not.toContain(NO_COMPUTERS);
	});

	test("says each way a check ends", () => {
		expect(describeReach({ state: "checking" })).toContain("Checking");
		expect(describeReach({ state: "reachable", address: "http://x:1" })).toBe("Reachable at http://x:1");
		expect(describeReach({ state: "refused" })).toContain("no longer takes this computer");
		expect(describeReach({ state: "failed", message: "No answer." })).toBe("Could not check: No answer.");
	});
});
