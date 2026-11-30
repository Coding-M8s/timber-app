import { describe, expect, test } from "bun:test";
import { isRedirect, joinChunks, missingIconMessage, redirectTarget, remoteImageRefusal } from "../src/bun/sidebar-icons";
import { NOT_AN_IMAGE, type RemoteIconSource } from "../src/shared/sidebar-icons";

const github: RemoteIconSource = { host: "github", owner: "octo", name: "octo/app", url: "https://github.com/octo.png?size=64" };
const bitbucket: RemoteIconSource = { host: "bitbucket", name: "team/app", url: "https://bitbucket.org/team/app/avatar/64" };

describe("the parts of fetching a remote's icon", () => {
	test("a 3xx other than 304 is a redirect", () => {
		for (const status of [301, 302, 303, 307, 308, 399]) expect(isRedirect(status)).toBe(true);
		for (const status of [200, 204, 299, 304, 400, 404, 500]) expect(isRedirect(status)).toBe(false);
	});

	test("a redirect's target is read against the address that sent it", () => {
		expect(redirectTarget("https://cdn.example/a.png", "https://github.com/octo.png")?.href).toBe("https://cdn.example/a.png");
		expect(redirectTarget("/b.png", "https://github.com/octo.png")?.href).toBe("https://github.com/b.png");
		expect(redirectTarget("http://cdn.example/a.png", "https://github.com/")?.protocol).toBe("http:");
	});

	test("a missing or unreadable Location has no target", () => {
		expect(redirectTarget(null, "https://github.com/")).toBeNull();
		expect(redirectTarget("http://[bad", "https://github.com/")).toBeNull();
	});

	test("a 404 is said in the words of the remote's host", () => {
		expect(missingIconMessage(github)).toBe("GitHub has no avatar for octo.");
		expect(missingIconMessage(bitbucket)).toBe("Bitbucket shows no icon for team/app without a login. The repository may be private, or gone.");
	});

	test("chunks are joined end to end", () => {
		expect(joinChunks([Uint8Array.of(1, 2), Uint8Array.of(3), Uint8Array.of(4, 5, 6)], 6)).toEqual(Uint8Array.of(1, 2, 3, 4, 5, 6));
		expect(joinChunks([], 0)).toEqual(new Uint8Array(0));
	});

	test("bytes that make no icon are said in the words of the remote's host", () => {
		expect(remoteImageRefusal(github, NOT_AN_IMAGE)).toBe("GitHub sent something that is not a PNG, JPEG, or WebP image.");
		expect(remoteImageRefusal(bitbucket, "It is too wide.")).toBe("Bitbucket sent an icon that cannot be used: It is too wide.");
	});
});
