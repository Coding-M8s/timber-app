import { describe, expect, test } from "bun:test";
import { browserPath } from "./support/browser";
import { timber, experiment, item, timberHead, clientsHeader, bridge, phone, screen, evaluate, openDemo, colorsMode, backgroundOf, tagOfRow, customProperty, setUpPhoneColors } from "./support/phone-colors";

/*
 * Issue 912: the Workspace list in the desktop's full colors or at the left edge only, and the setting that switches
 * them and keeps its choice. What it runs on: ./support/phone-colors.ts.
 */

setUpPhoneColors();

describe.skipIf(browserPath === null)("the Workspace list's colors on the phone page", () => {
	test("the rows and the colored headers are tinted in Full color with the desktop's tag colors, and Left edge only keeps the bar", async () => {
		await openDemo();
		expect(await colorsMode()).toBe("full");
		// The Experiment tag is the theme's color 3, drawn as --tag by the desktop's own tagStyle.
		expect(await customProperty(item(experiment.path), "--tag")).toBe("var(--tag-3)");
		expect(await tagOfRow(experiment.path)).toBe("tag-1");
		const tinted = await backgroundOf(item(experiment.path));
		expect(tinted).toContain("linear-gradient");
		// The tint is the color at the theme's strength, the desktop's own mix.
		const probe = await evaluate<string>(`(() => {
			const probe = document.createElement("div");
			probe.style.background = "color-mix(in srgb, var(--tag-3) var(--tag-tint, 16%), transparent)";
			document.body.append(probe);
			const color = getComputedStyle(probe).backgroundColor;
			probe.remove();
			return color;
		})()`);
		expect(tinted).toContain(probe);
		// A colored repository header and a colored group header have the tint too, and a bar.
		expect(await backgroundOf(timberHead)).toContain("linear-gradient");
		expect(await backgroundOf(clientsHeader)).toContain("linear-gradient");
		expect(await customProperty(timberHead, "--tag")).toBe("var(--tag-3)");
		expect(await customProperty(clientsHeader, "--tag")).toBe("var(--tag-2)");
		// A header with no color is as it was.
		expect(await evaluate(`document.querySelector("section[data-repository]:not([data-repository='${timber.path}']) .repository-head.colored")`)).toBeNull();
	});

	test("the setting on the Settings screen switches full color and the left edge at once, and is kept after a reload", async () => {
		await openDemo();
		await phone!.tap("[data-open=settings]");
		await screen("settings");
		expect(await evaluate(`document.querySelector("[data-colors-row] .push-title").textContent`)).toBe("Worktree colors");
		expect(await evaluate(`[...document.querySelectorAll("[data-colors-row] .mode-label")].map(label => label.textContent)`)).toEqual(["Full color", "Left edge only"]);
		expect(await evaluate(`document.querySelector("[data-colors-row] .push-note").textContent`)).toBe("Tap More (⋯) on a worktree or a header in the list to pick its tag or color, or press and hold it. This choice stays on this phone.");
		// The options are at least 44px high.
		expect(await evaluate<number>(`Math.min(...[...document.querySelectorAll("[data-colors-row] .mode-option")].map(option => option.getBoundingClientRect().height))`)).toBeGreaterThanOrEqual(44);
		await phone!.tap("[data-colors-row] .mode-option:nth-child(2)");
		expect(await evaluate(`localStorage.getItem("timber-phone-worktree-colors")`)).toBe("edge");
		await phone!.tap(".back");
		await screen("workspace");
		expect(await colorsMode()).toBe("edge");
		expect(await backgroundOf(item(experiment.path))).toBe("none");
		expect(await backgroundOf(timberHead)).toBe("none");
		// The stripe stays, and a colored header shows its bar alone.
		expect(await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(`${item(experiment.path)} .stripe`)})).width`)).toBe("3px");
		expect(await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(timberHead)}), "::before").width`)).toBe("3px");
		expect(await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(timberHead)}), "::before").backgroundColor`)).not.toBe("rgba(0, 0, 0, 0)");

		// Kept: a reload and the demo again, and the switch shows it too.
		await phone!.open(`http://127.0.0.1:${bridge!.port}/`);
		await screen("welcome");
		await phone!.tap(".button-second");
		await screen("workspace");
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
		expect(await colorsMode()).toBe("edge");
		await phone!.tap("[data-open=settings]");
		await screen("settings");
		expect(await evaluate(`[...document.querySelectorAll("[data-colors-row] .mode-radio")].map(radio => radio.checked)`)).toEqual([false, true]);
		await phone!.tap("[data-colors-row] .mode-option:nth-child(1)");
		await phone!.tap(".back");
		await screen("workspace");
		expect(await colorsMode()).toBe("full");
		expect(await backgroundOf(item(experiment.path))).toContain("linear-gradient");
		expect(await evaluate(`localStorage.getItem("timber-phone-worktree-colors")`)).toBe("full");
	});

	test("a value that is not a choice is Full color", async () => {
		await openDemo({ kept: "sepia" });
		expect(await colorsMode()).toBe("full");
	});
});
