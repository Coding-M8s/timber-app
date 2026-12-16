import { createRoot } from "react-dom/client";
import { App, showAppearance } from "../../src/phone/App";
import { readAppearance } from "../../src/phone/appearance";
import { browserPlatform } from "../../src/phone/platform";
import "../../src/phone/styles.css";
import "../../src/mainview/status-colors.css";
import "../../src/mainview/review-chip.css";

/**
 * The phone page in its demo, on the mock engine's sample repositories, as
 * `bun run dev:phone` opens it, for the browser tests that need the phone's
 * screens and no desktop (see ./browser.ts, `openPhoneTestPage`). It does what
 * src/phone/main.tsx does, with the demo always on: the test page build
 * defines `__PHONE_DEMO__` as true (./test-pages.ts), so the page also behaves
 * as the demo where it reads that, as in offering no notifications.
 */
const platform = browserPlatform();
showAppearance(readAppearance(platform.appearance.get()), true);
createRoot(document.getElementById("root")!).render(<App platform={platform} build="test" startInDemo />);
