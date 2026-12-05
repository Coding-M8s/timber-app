import { DEFAULT_DARK_THEME } from "../src/shared/builtin-themes";
import { NARROW_WIDTHS, describeSettingsButtons, everySectionAt } from "./support/settings-buttons";

/**
 * In Timber Dark, every section's buttons in Settings keep their labels on one
 * line inside their outlines (issue 310), from the app's narrowest window to 561 px wide.
 * settings-buttons-dark-wide-browser.test.ts checks the wider widths, the
 * settings-buttons-light-*.test.ts files Timber Light, and
 * settings-buttons-browser.test.ts the rest. They are five files so no one
 * file holds a CI shard up on its own (issues 580 and 584).
 */

describeSettingsButtons(DEFAULT_DARK_THEME, everySectionAt(NARROW_WIDTHS));
