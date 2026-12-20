import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { RetiredHookBanner } from "../src/mainview/components/RetiredHookBanner";
import { createMockEngine } from "../src/mainview/engine/mock";
import { describeRetiredHookDialog, retiredHookBannerText } from "../src/mainview/retired-hook-format";
import { StoreProvider } from "../src/mainview/store/react";
import { createAppStore } from "../src/mainview/store/store";
import type { RetiredHookView } from "../src/shared/status-hooks";

/**
 * The entries an earlier version added to Gemini CLI's settings file, whose
 * status hook the app no longer offers (issue 1061): a banner at start, and
 * a dialog that shows exactly what goes before Remove writes.
 */

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};

const SCRIPT = "/home/you/.config/timber-app/status-hook";
const own = (event: string) => ({ hooks: [{ type: "command", name: "timber-app-status", command: `'${SCRIPT}' gemini ${event} 2>/dev/null || true`, timeout: 5000 }] });
const SETTINGS = { ui: { theme: "Default" }, hooks: { BeforeTool: [{ hooks: [{ type: "command", command: "other-tool check" }] }] } };
const WITH_OWN = { ...SETTINGS, hooks: { ...SETTINGS.hooks, BeforeAgent: [own("BeforeAgent")], AfterAgent: [own("AfterAgent")] } };
const VIEW: RetiredHookView = { file: "~/.gemini/settings.json", present: ['"AfterAgent": {"hooks":[]}'], byHand: null, token: "t" };

describe("the retired hook's words", () => {
	test("the banner shows only while entries are there, until Later", () => {
		expect(retiredHookBannerText(null, false)).toBeNull();
		expect(retiredHookBannerText(VIEW, true)).toBeNull();
		expect(retiredHookBannerText(VIEW, false)).toBe("Gemini CLI is deprecated, and the app no longer offers its status hook. The entries an earlier version added are still in ~/.gemini/settings.json.");
	});

	test("the dialog shows the file and exactly the entries that go, before Remove", () => {
		expect(describeRetiredHookDialog(VIEW)).toEqual({
			title: "Remove the old Gemini CLI entries",
			lead: "Takes these entries out of ~/.gemini/settings.json. Everything else in the file stays as it is, and a file left with nothing in it is deleted.",
			entries: '"AfterAgent": {"hooks":[]}',
			confirm: "Remove",
			cancel: "Cancel",
		});
	});

	test("a file the app does not write is left to the person, with the entries to take out", () => {
		const model = describeRetiredHookDialog({ ...VIEW, byHand: "~/.gemini/settings.json holds comments, which the app would drop if it wrote the file." });
		expect(model.confirm).toBeNull();
		expect(model.cancel).toBe("Close");
		expect(model.lead).toBe("~/.gemini/settings.json holds comments, which the app would drop if it wrote the file. Take these entries out of ~/.gemini/settings.json yourself; everything else in it can stay.");
	});
});

describe("the retired hook in the store and the window", () => {
	test("with no entries, no banner", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		expect(store.getState().retiredHook).toBeNull();
		expect(renderToStaticMarkup(<StoreProvider store={store}><RetiredHookBanner /></StoreProvider>)).toBe("");
	});

	test("found at start, shown in a banner; Remove takes out only the app's entries, once; Later hides it for the run", async () => {
		const engine = createMockEngine();
		engine.setRetiredHookFile({ text: JSON.stringify(WITH_OWN, null, 2) });
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		const shown = store.getState().retiredHook!;
		expect(shown).toMatchObject({ file: "~/.gemini/settings.json", byHand: null });
		expect(shown.present).toHaveLength(2);
		const markup = renderToStaticMarkup(<StoreProvider store={store}><RetiredHookBanner /></StoreProvider>);
		expect(markup).toContain("Gemini CLI is deprecated");
		expect(markup).toContain(">Remove…</button>");
		expect(markup).toContain(">Later</button>");

		// A file that changed since it was shown is not written.
		engine.setRetiredHookFile({ text: JSON.stringify({ ...WITH_OWN, added: true }) });
		expect(await store.removeRetiredHook({ token: shown.token })).toMatchObject({ outcome: "changed-since" });
		const again = store.getState().retiredHook!;
		const result = await store.removeRetiredHook({ token: again.token });
		expect(result).toMatchObject({ outcome: "done", message: "The app's Gemini CLI entries were taken out of ~/.gemini/settings.json.", retired: null });
		expect(JSON.parse(engine.retiredHookFile().text!)).toEqual({ ...SETTINGS, added: true });
		expect(store.getState().retiredHook).toBeNull();
		expect(renderToStaticMarkup(<StoreProvider store={store}><RetiredHookBanner /></StoreProvider>)).toBe("");

		// Later, in a run that still has them, hides the banner and writes nothing.
		engine.setRetiredHookFile({ text: JSON.stringify(WITH_OWN) });
		await store.loadRetiredHook();
		store.retiredHookLater();
		expect(renderToStaticMarkup(<StoreProvider store={store}><RetiredHookBanner /></StoreProvider>)).toBe("");
		expect(engine.retiredHookFile().text).toBe(JSON.stringify(WITH_OWN));
	});
});
