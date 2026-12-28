// Recorded by tests/record.test.ts: the app's test page and the built phone page, in a real browser.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { openPhonePage, openSidebarPage } from "../browser";
import { phonePageFolder } from "../phone-page-build";

test("the sidebar is shown", async () => {
	const page = await openSidebarPage();
	expect(await page.evaluate<boolean>(`document.querySelector(".group-header") !== null`)).toBe(true);
	await page.reload();
	await page.close();
}, 60_000);

test("the phone page is shown", async () => {
	const folder = await phonePageFolder();
	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		async fetch(request) {
			const { pathname } = new URL(request.url);
			const file = Bun.file(join(folder, pathname === "/" ? "index.html" : pathname));
			return await file.exists() ? new Response(file) : new Response(null, { status: 404 });
		},
	});
	const phone = await openPhonePage(`http://127.0.0.1:${server.port}/`);
	await phone.until(`document.querySelector("#root *") !== null`, "the phone page drew itself");
	await phone.close();
	await server.stop(true);
}, 60_000);
