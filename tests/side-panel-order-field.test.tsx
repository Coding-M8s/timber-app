import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SidePanelOrderField } from "../src/mainview/components/settings/SidePanelOrderField";
import { createMockEngine } from "../src/mainview/engine/mock";
import { StoreProvider } from "../src/mainview/store/react";
import { createAppStore } from "../src/mainview/store/store";

/** "Side panel order" in Settings, Layout (issue 832), as drawn. Its clicks are in settings-layout-browser.test.ts. */

async function started() {
	const store = createAppStore(createMockEngine());
	store.start();
	await Bun.sleep(5);
	const markup = () => renderToStaticMarkup(<StoreProvider store={store}><SidePanelOrderField /></StoreProvider>);
	return { store, markup, listed: () => [...markup().matchAll(/data-order-view="([a-z]+)"/g)].map(match => match[1]) };
}

const held = (markup: string) => [...markup.matchAll(/aria-label="(Move [^"]+)"[^>]* aria-disabled="true"/g)].map(match => match[1]);

describe("Side panel order in Settings, Layout", () => {
	test("lists the rail's buttons in order, with the moves past an end held", async () => {
		const { store, markup, listed } = await started();
		expect(listed()).toEqual(["files", "changes", "chops", "bots", "workflows", "containers"]);
		expect(held(markup())).toEqual(["Move Files up", "Move Containers down"]);
		expect(markup()).toContain('aria-disabled="true">Reset to default');
		await store.arrangeSidePanel(["bots", "files", "changes", "chops", "workflows", "containers"]);
		expect(listed()).toEqual(["bots", "files", "changes", "chops", "workflows", "containers"]);
		expect(held(markup())).toEqual(["Move Bots up", "Move Containers down"]);
		expect(markup()).toContain('aria-disabled="false">Reset to default');
	});

	test("leaves Chops out while it is off, and says it keeps its place", async () => {
		const { store, markup, listed } = await started();
		expect(markup()).not.toContain("Chops is off");
		await store.savePreferences({ useChops: false });
		expect(listed()).toEqual(["files", "changes", "bots", "workflows", "containers"]);
		expect(markup()).toContain("Chops is off and keeps its place");
	});
});
