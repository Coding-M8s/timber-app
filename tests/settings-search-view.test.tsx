import { describe, expect, test } from "bun:test";
import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SettingsSearchField, SettingsSearchResults } from "../src/mainview/components/settings/SettingsSearch";
import { settingsSearch } from "../src/mainview/settings-search-format";

/** The Settings search's field and results as drawn (issue 660). Keys, picking, and focus are in tests/settings-search-browser.test.ts. */

const nothing = () => {};
const field = (text: string, mac = false, active = 0) => renderToStaticMarkup(
	<SettingsSearchField inputRef={createRef()} idPrefix="s" text={text} results={settingsSearch(text)} active={active} mac={mac} onText={nothing} onActive={nothing} onPick={nothing} />,
);
const results = (text: string, blocked = false, active = 0) => renderToStaticMarkup(
	<SettingsSearchResults idPrefix="s" results={settingsSearch(text)!} active={active} blocked={() => blocked} onActive={nothing} onPick={nothing} />,
);

describe("the Settings search field", () => {
	test("is a closed combobox with the key that focuses it while empty, and an empty status", () => {
		const markup = field("");
		expect(markup).toContain('placeholder="Search settings"');
		expect(markup).toContain('role="combobox"');
		expect(markup).toContain('aria-expanded="false"');
		expect(markup).not.toContain("aria-controls");
		expect(markup).not.toContain("aria-activedescendant");
		expect(markup).toContain('aria-keyshortcuts="Control+F"');
		expect(markup).toContain('<kbd class="settings-search-key" aria-hidden="true">Ctrl F</kbd>');
		expect(markup).toContain('<span class="visually-hidden" role="status"></span>');
	});

	test("names the results, the active one, and how many, once something is typed", () => {
		const markup = field("fetch", false, 2);
		expect(markup).toContain('aria-expanded="true"');
		expect(markup).toContain('aria-controls="s-results"');
		expect(markup).toContain('aria-activedescendant="s-result-fetch-1"');
		expect(markup).toContain(">Esc</kbd>");
		expect(markup).toContain('role="status">4 results</span>');
	});

	test("says nothing matches, with no results to point at, and shows Cmd+F on macOS", () => {
		const markup = field("zebra");
		expect(markup).toContain('aria-expanded="false"');
		expect(markup).toContain('role="status">No settings match</span>');
		expect(field("", true)).toContain(">⌘F</kbd>");
		expect(field("", true)).toContain('aria-keyshortcuts="Meta+F"');
	});
});

describe("the Settings search results", () => {
	test("count, then a row each with its icon, marked label, and place, the active one selected", () => {
		const markup = results("minutes");
		expect(markup).toContain('<p class="settings-search-count" aria-hidden="true">1 result</p>');
		expect(markup).toContain('<div id="s-results" role="listbox" aria-label="Settings found">');
		expect(markup).toContain('id="s-result-fetch-2" role="option" class="settings-search-result active" aria-selected="true"');
		expect(markup).toContain('<mark class="settings-search-mark">Minutes</mark> between fetches');
		expect(markup).toContain('<span class="settings-search-place">Activity › Fetching › Background fetching</span>');
		expect(markup).toContain('class="settings-nav-icon"');
		expect(markup).not.toContain("aria-disabled");
	});

	test("draws About, which has no place, without a place line", () => {
		expect(results("about")).not.toContain("settings-search-place");
	});

	test("marks a blocked result, with why, and an inactive one as not selected", () => {
		const markup = results("fetch", true, 1);
		expect(markup).toContain('class="settings-search-result" aria-selected="false" aria-disabled="true" title="Another section is saving"');
	});

	test("says nothing matches, with no list", () => {
		const markup = results("zebra");
		expect(markup).toContain('<p class="settings-search-empty" aria-hidden="true">No settings match</p>');
		expect(markup).not.toContain('role="listbox"');
	});
});
