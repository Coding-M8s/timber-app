import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SettingsCard, SettingsGroup, SettingsRows, SettingsSection } from "../src/mainview/components/settings/SettingsSection";

/** The shared parts of a Settings section's layout (issue 588), as drawn. */
describe("a Settings group", () => {
	test("is a group named by its heading and described by its line", () => {
		const markup = renderToStaticMarkup(<SettingsGroup title="Sessions" description="What happens to agent sessions left alone."><p>Field</p></SettingsGroup>);
		const group = markup.match(/<div role="group" class="settings-group" aria-labelledby="([^"]+)" aria-describedby="([^"]+)">/);
		expect(group).not.toBeNull();
		expect(markup).toContain(`<h4 id="${group![1]}" class="settings-group-title">Sessions</h4>`);
		expect(markup).toContain(`<p id="${group![2]}" class="settings-group-text">What happens to agent sessions left alone.</p>`);
		expect(markup.endsWith("<p>Field</p></div>")).toBe(true);
	});

	test("without a description is described by nothing, and takes a class of its own", () => {
		const markup = renderToStaticMarkup(<SettingsGroup title="Plan limits" className="extra"><p>Field</p></SettingsGroup>);
		expect(markup).toContain('class="settings-group extra"');
		expect(markup).not.toContain("aria-describedby");
		expect(markup).not.toContain("settings-group-text");
	});

	test("sets its rows in a panel", () => {
		expect(renderToStaticMarkup(<SettingsRows><p>One</p><p>Two</p></SettingsRows>)).toBe('<div class="settings-rows"><p>One</p><p>Two</p></div>');
	});
});

describe("a Settings card", () => {
	test("has its fields on top and its status below", () => {
		expect(renderToStaticMarkup(<SettingsCard fields={<input />} status={<p>Found</p>} />))
			.toBe('<li class="settings-card"><div class="settings-card-fields"><input/></div><div class="settings-card-status"><p>Found</p></div></li>');
	});

	test("without a status has no status part", () => {
		expect(renderToStaticMarkup(<SettingsCard fields={<input />} />)).toBe('<li class="settings-card"><div class="settings-card-fields"><input/></div></li>');
	});
});

describe("a Settings section with groups that save on their own", () => {
	const section = (more: Partial<Parameters<typeof SettingsSection>[0]>) => renderToStaticMarkup(
		<SettingsSection title="Any" description="Any section." save={{ state: "idle" }} canSave={false} onSave={() => {}} {...more}><p>Field</p></SettingsSection>,
	);

	test("draws them after the form its Save belongs to, and says what that Save covers", () => {
		const markup = section({ covers: "Saves the field.", after: <form className="own" /> });
		expect(markup).toStartWith('<section class="settings-section"');
		expect(markup.indexOf("</form>")).toBeLessThan(markup.indexOf('<form class="own"'));
		const covers = /<p id="([^"]+)" class="settings-section-covers">Saves the field\.<\/p>/.exec(markup);
		expect(markup).toMatch(new RegExp(`<button type="submit"[^>]*aria-describedby="${covers![1]}"`));
	});

	test("without them is one form, as before", () => {
		const markup = section({});
		expect(markup).toStartWith('<form class="settings-section"');
		expect(markup).not.toContain("settings-section-covers");
	});
});
