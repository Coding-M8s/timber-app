import { describe, expect, test } from "bun:test";
import { headerName } from "../src/mainview/components/header-target";
import type { Repository } from "../src/shared/model";

const state = {
	repositories: [{ path: "/code/timber", name: "timber" }] as Repository[],
	repositoryGroups: {
		groups: [
			{ id: "clients", name: "Clients" },
			{ id: "acme", name: "Acme", parent: "clients" },
		],
		membership: {},
	},
	arenas: {},
};

describe("the header a color or icon dialog is for", () => {
	test("is named as the sidebar names it: a repository by its name, a group with the groups around it", () => {
		expect(headerName(state, { kind: "repository", path: "/code/timber" })).toBe("timber");
		expect(headerName(state, { kind: "group", id: "clients" })).toBe("Clients");
		expect(headerName(state, { kind: "group", id: "acme" })).toContain("Acme");
		expect(headerName(state, { kind: "group", id: "acme" })).toContain("Clients");
	});

	test("has no name once its repository or group has left the list, so the dialog closes", () => {
		expect(headerName(state, { kind: "repository", path: "/code/gone" })).toBeNull();
		expect(headerName(state, { kind: "group", id: "gone" })).toBeNull();
	});
});
