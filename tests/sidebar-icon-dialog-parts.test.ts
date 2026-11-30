import { describe, expect, test } from "bun:test";
import { afterIconChoice } from "../src/mainview/components/SidebarIconDialog";
import { emptyIcons } from "../src/shared/sidebar-icons";

describe("what the icon dialog does once a choice came back", () => {
	test("a refusal or a failure is said as it came", () => {
		expect(afterIconChoice({ outcome: "refused", message: "That file is not an image." })).toEqual({ problem: "That file is not an image." });
		expect(afterIconChoice({ outcome: "failed", message: "The disk is full." })).toEqual({ problem: "The disk is full." });
	});

	test("the development override says why nothing is saved", () => {
		expect(afterIconChoice({ outcome: "overridden" })).toEqual({ problem: "The repositories come from TIMBER_APP_REPOS, so no icon is saved." });
	});

	test("a repository or group that is gone closes the dialog", () => {
		expect(afterIconChoice({ outcome: "unknown" })).toBe("close");
	});

	test("a saved icon or a closed file picker leaves the dialog as it is", () => {
		expect(afterIconChoice({ outcome: "saved", icons: emptyIcons() })).toBeNull();
		expect(afterIconChoice({ outcome: "cancelled" })).toBeNull();
	});
});
