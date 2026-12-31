import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { computerName } from "../src/phone/phone-format";
import { ConfirmScreen, type ConfirmScreenProps } from "../src/phone/screens/ConfirmScreen";

/* Confirm for a computer's link (issue 1647): the Name field and what it starts with. Typing one and pairing is in tests/phone-page-browser.test.ts. */

const noop = () => {};
const view = (more: Partial<ConfirmScreenProps> = {}) => renderToStaticMarkup(
	<ConfirmScreen desktopName="desk" address="10.0.0.2:7420" fingerprint="7K3Q · M9XD · 2RT8" busy={false} reason={null} onPair={noop} onCancel={noop} {...more} />,
);

describe("Confirm", () => {
	test("has a Name field only for a computer, filled in, and says computer", () => {
		expect(view()).not.toContain("<input");
		expect(view()).toContain("Connect a phone");
		const computer = view({ computer: { name: "Linux computer", fallback: "Linux computer" } });
		expect(computer).toContain('<label for="device-name">Name of this computer</label><input id="device-name" type="text" maxLength="40" value="Linux computer"/>');
		expect(computer).toContain("between this computer and the desktop");
		expect(computer).toContain("Connect a computer");
		expect(computer).not.toContain("Connect a phone");
	});

	test("a computer is called by its system, which is all a browser says", () => {
		expect(computerName("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("Windows computer");
		expect(computerName("Mozilla/5.0 (X11; Linux x86_64)")).toBe("Linux computer");
		expect(computerName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe("Mac");
		expect(computerName("Mozilla/5.0 (Linux; Android 14; Pixel 8)")).toBe("Computer");
		expect(computerName("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBe("Computer");
	});
});
