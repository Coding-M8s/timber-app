import { DEFAULT_LIGHT_THEME } from "../src/shared/builtin-themes";
import { describeSettingsButtons, everySectionAtEveryWidth } from "./support/settings-buttons";

/**
 * In Timber Light, every section's buttons in Settings keep their labels on one
 * line inside their outlines (issue 310), from the app's narrowest window up.
 * settings-buttons-dark-browser.test.ts checks the other built-in theme,
 * and settings-buttons-browser.test.ts the rest; they are three files so no
 * one file holds a CI shard up on its own (issue 580).
 */

describeSettingsButtons(DEFAULT_LIGHT_THEME, everySectionAtEveryWidth);
