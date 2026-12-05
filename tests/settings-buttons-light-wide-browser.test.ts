import { DEFAULT_LIGHT_THEME } from "../src/shared/builtin-themes";
import { WIDE_WIDTHS, describeSettingsButtons, everySectionAt } from "./support/settings-buttons";

/**
 * In Timber Light, every section's buttons in Settings keep their labels on one
 * line inside their outlines (issue 310), at 720, 721, and 1040 px wide.
 * settings-buttons-light-browser.test.ts checks the narrower widths, the
 * settings-buttons-dark-*.test.ts files Timber Dark, and
 * settings-buttons-browser.test.ts the rest. They are five files so no one
 * file holds a CI shard up on its own (issues 580 and 584).
 */

describeSettingsButtons(DEFAULT_LIGHT_THEME, everySectionAt(WIDE_WIDTHS));
