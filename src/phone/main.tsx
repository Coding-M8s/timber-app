import { createRoot } from "react-dom/client";
import { App, showAppearance } from "./App";
import { readAppearance } from "./appearance";
import { choosePlatform } from "./native-platform";
import { browserPlatform } from "./platform";
import "./styles.css";
import "../mainview/status-colors.css";
import "../mainview/review-chip.css";

// Timber Light or Timber Dark, through the desktop's own theme variables, as the saved choice says, before the first draw.
const platform = choosePlatform(window, browserPlatform);
// Welcome, with no header, shows until a token is saved, the address brings one, or the demo starts.
showAppearance(readAppearance(platform.appearance.get()), __PHONE_DEMO__ || platform.secret.get() !== null || location.hash.length > 1);

createRoot(document.getElementById("root")!).render(<App platform={platform} build={__PHONE_BUILD__} startInDemo={__PHONE_DEMO__} />);
