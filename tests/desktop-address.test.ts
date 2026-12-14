import { describe, expect, test } from "bun:test";
import { isOwnMachine, linkStepFor } from "../src/shared/desktop-address";

describe("where a link from the desktop's terminal leads on the phone (issue 812)", () => {
	test("a web address opens as it is, and anything else opens nothing", () => {
		expect(linkStepFor("https://example.com/a?b=1#c", "desk.ts.net")).toEqual({ kind: "open", url: "https://example.com/a?b=1#c" });
		expect(linkStepFor("http://192.168.1.5:3000/", "desk.ts.net")).toEqual({ kind: "open", url: "http://192.168.1.5:3000/" });
		for (const address of ["javascript:alert(1)", "file:///etc/passwd", "src/app.ts", "http://a b/"]) expect(linkStepFor(address, "desk.ts.net")).toEqual({ kind: "none" });
	});

	test("an address on the desktop itself is offered under the page's host, with its port, path, and query", () => {
		for (const host of ["localhost", "LOCALHOST", "localhost.", "127.0.0.1", "127.1", "0.0.0.0", "[::1]", "[::]", "[::ffff:127.0.0.1]"]) {
			const step = linkStepFor(`http://${host}:5173/a?b=1#c`, "desk.ts.net");
			expect(step).toMatchObject({ kind: "desktop", reach: "http://desk.ts.net:5173/a?b=1#c" });
		}
		expect(linkStepFor("https://localhost/x", "[fd7a::1]")).toMatchObject({ reach: "https://[fd7a::1]/x" });
	});

	test("an address shown as other text, also as another address, is shown first", () => {
		const url = "https://example.com/";
		for (const shown of ["the report", "https://github.com/", "example.com", ""]) expect(linkStepFor(url, "desk.ts.net", shown)).toEqual({ kind: "hidden", url });
		for (const shown of ["https://example.com", "https://example.com/ "]) expect(linkStepFor(url, "desk.ts.net", shown)).toEqual({ kind: "open", url });
		expect(linkStepFor("http://localhost:1/", "desk.ts.net", "the report").kind).toBe("desktop");
	});

	test("a name under localhost is on the desktop, with no other address to offer", () => {
		expect(linkStepFor("http://app.localhost:3000/", "desk.ts.net")).toEqual({ kind: "desktop", url: "http://app.localhost:3000/", reach: null });
	});

	test("a page that is on this machine itself opens it as it is", () => {
		expect(linkStepFor("http://localhost:5173/", "127.0.0.1")).toEqual({ kind: "open", url: "http://localhost:5173/" });
	});

	test("a host that only looks local is not", () => {
		for (const host of ["localhost.example.com", "notlocalhost", "127.example.com", "10.0.0.1"]) expect(isOwnMachine(host)).toBe(false);
	});
});
