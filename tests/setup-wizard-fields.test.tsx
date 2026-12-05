import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { GitFields, LauncherFields, ScriptsFields, TrackingFields } from "../src/mainview/components/settings/TimberSections";
import { draftsOf } from "../src/mainview/timber-settings-format";
import type { TimberCredentialStates, TimberValues } from "../src/shared/timber-config";

/**
 * The fields the setup wizard shares with Settings, drawn as the wizard
 * draws them (issue 603). Settings draws them in groups and cards; the
 * wizard must look as before, so their markup here is pinned to what it was
 * before that change, recorded in tests/fixtures/setup-wizard-fields. The
 * one change allowed is the provider headings' class, `wizard-subtitle`, in
 * place of `timber-subtitle`, which Settings no longer has. React's ids
 * are compared by where they first show, as their spelling follows the
 * shape of the component tree, not what is drawn.
 */

const FIXTURE = `${import.meta.dir}/fixtures/setup-wizard-fields/markup.json`;
const noop = () => {};
const VALUES: TimberValues = {
	base_branch: "main",
	editor: { command: "code", args: ["--new-window"], enabled: true },
	agent: { command: "claude", args: [], enabled: false },
	hooks: { post_create: ["bun install"], pre_delete: ["echo done"] },
	jira: { site_url: "https://example.atlassian.net", board: 12, project: "TIM" },
	github: { project: "acme/3" },
	linear: { team: "ENG" },
};
const MACHINE: TimberValues = { remote: "upstream", jira: { site_url: "https://machine.atlassian.net", board: 7 }, linear: { team: "OPS" } };
const CREDENTIALS: TimberCredentialStates = {
	jira: { configured: true, state: "saved", environmentOverride: false },
	linear: { state: "saved", environmentOverride: false },
	bitbucket: { state: "none", environmentOverride: false },
};

/** The markup with each React id renamed by the order it first shows in. */
function sameIds(markup: string): string {
	const seen = new Map<string, string>();
	return markup.replace(/_R_[0-9a-zA-Z]+_(H\d+_)?/g, id => {
		if (!seen.has(id)) seen.set(id, `id-${seen.size}`);
		return seen.get(id)!;
	});
}

function wizardFields(): Record<string, string> {
	const drafts = draftsOf(VALUES);
	const props = { scope: "repository" as const, machine: MACHINE, messages: [] as string[], onChange: noop };
	const shown: Record<string, ReactElement> = {
		editor: <LauncherFields kind="editor" {...props} draft={drafts.editor} />,
		agent: <LauncherFields kind="agent" {...props} draft={drafts.agent} />,
		git: <GitFields {...props} draft={drafts.git} />,
		scripts: <ScriptsFields {...props} draft={drafts.scripts} />,
		tracking: <TrackingFields {...props} draft={drafts.tracking} values={VALUES} credentials={CREDENTIALS} checks={{}} onCheck={noop} busy={false} />,
		trackingInherited: <TrackingFields {...props} draft={draftsOf({}).tracking} values={{}} credentials={CREDENTIALS} checks={{}} onCheck={noop} busy={false} />,
	};
	return Object.fromEntries(Object.entries(shown).map(([name, element]) => [name, renderToStaticMarkup(element)]));
}

describe("the setup wizard's fields", () => {
	test("draw as they did before Settings put them in groups and cards", async () => {
		const pinned = await Bun.file(FIXTURE).json() as Record<string, string>;
		const allowed = (markup: string) => markup.replaceAll('class="timber-subtitle"', 'class="wizard-subtitle"');
		const now = wizardFields();
		expect(Object.keys(now)).toEqual(Object.keys(pinned));
		for (const [name, markup] of Object.entries(pinned)) expect(sameIds(now[name]!)).toBe(sameIds(allowed(markup)));
	});
});

