import { describe, expect, test } from "bun:test";
import { SAMPLE_AVATAR_PNG, SAMPLE_ICON_FILE_PNG, bundledIcon, fileIcon, remoteIcon, type MockRemoteIcon } from "../src/mainview/engine/mock-sidebar-icons";
import { MAX_ICON_BYTES, fromBase64 } from "../src/shared/sidebar-icons";

const github = { host: "github", owner: "acme", name: "acme/timber", url: "https://github.com/acme.png?size=64" } as const;
const remotes = new Map<string, MockRemoteIcon | null>([
	["/work/timber", { source: github, image: fromBase64(SAMPLE_AVATAR_PNG)! }],
	["/work/broken", { source: github, failure: { outcome: "failed", message: "GitHub did not answer." } }],
	["/work/text", { source: github, image: new TextEncoder().encode("not an image") }],
	["/work/none", null],
]);

describe("the mock sidebar icons' parts", () => {
	test("a bundled icon is one the app has", () => {
		expect(bundledIcon("star")).toEqual({ ok: true, icon: { kind: "bundled", name: "star" } });
		expect(bundledIcon("nope")).toEqual({ outcome: "failed", message: "The request for an icon is not complete." });
	});

	test("a file is cancelled, refused when too big or not an image, or becomes the icon", () => {
		expect(fileIcon(null)).toEqual({ outcome: "cancelled" });
		expect(fileIcon(new Uint8Array(MAX_ICON_BYTES + 1))).toMatchObject({ outcome: "refused", message: expect.stringContaining("An icon can be at most") });
		expect(fileIcon(new TextEncoder().encode("text"))).toMatchObject({ outcome: "refused" });
		expect(fileIcon(fromBase64(SAMPLE_ICON_FILE_PNG)!)).toMatchObject({ ok: true, icon: { kind: "image", source: "file", type: "image/png" } });
	});

	test("only a repository with a remote that answers an image takes its icon", () => {
		expect(remoteIcon({ kind: "group", id: "g" } as never, remotes)).toEqual({ outcome: "refused", message: "Only a repository can take its icon from a remote." });
		expect(remoteIcon({ kind: "repository", path: "/work/none" }, remotes)).toMatchObject({ outcome: "refused", message: expect.stringContaining("no GitHub or Bitbucket remote") });
		expect(remoteIcon({ kind: "repository", path: "/work/other" }, remotes)).toMatchObject({ outcome: "refused" });
		expect(remoteIcon({ kind: "repository", path: "/work/broken" }, remotes)).toEqual({ outcome: "failed", message: "GitHub did not answer. The icon was not changed." });
		expect(remoteIcon({ kind: "repository", path: "/work/text" }, remotes)).toMatchObject({ outcome: "refused", message: expect.stringContaining("The icon was not changed.") });
		expect(remoteIcon({ kind: "repository", path: "/work/timber" }, remotes)).toMatchObject({ ok: true, icon: { kind: "image", source: "github" } });
	});
});
