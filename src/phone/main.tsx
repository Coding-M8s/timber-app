import { createRoot } from "react-dom/client";
import { DEFAULT_DARK_THEME } from "../shared/builtin-themes";
import { THEME_STYLE_ID, themeStyleSheet } from "../shared/theme";
import { App } from "./App";
import { browserPlatform } from "./platform";
import "./styles.css";
import "../mainview/status-colors.css";

// Timber Dark, through the desktop's own theme variables, so a later issue can add Timber Light the same way.
const style = document.createElement("style");
style.id = THEME_STYLE_ID;
style.textContent = themeStyleSheet({ mode: "fixed", theme: DEFAULT_DARK_THEME.id });
document.head.append(style);

createRoot(document.getElementById("root")!).render(<App platform={browserPlatform()} build={__PHONE_BUILD__} startInDemo={__PHONE_DEMO__} />);
