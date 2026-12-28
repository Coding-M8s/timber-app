/**
 * The macOS menu bar (issue 1056).
 *
 * Without a menu, the bar shows only the app name, and the usual keys do
 * nothing in a text field: Cmd+A, Cmd+C, and Cmd+V. A terminal already
 * handles Cmd+C, Cmd+V, and Cmd+A itself. The Edit menu uses the native
 * editing roles, so those keys keep working in both places. Quit uses the
 * quit role, which asks Electrobun to quit, and the quit guard asks the
 * same question as closing the window. Linux and Windows get no menu.
 */

export type AppMenuItem =
	| { type: "divider" }
	| {
			type?: "normal";
			label?: string;
			role?: string;
			accelerator?: string;
			submenu?: AppMenuItem[];
	  };

/** The app, Edit, and Window menus. Roles supply the native action and, where macOS expects one, the key. */
export const MAC_APP_MENU: AppMenuItem[] = [
	{
		label: "Timber",
		submenu: [
			{ label: "About Timber", role: "about" },
			{ type: "divider" },
			{ role: "hide", accelerator: "Command+H" },
			{ role: "hideOthers", accelerator: "Command+Alt+H" },
			{ role: "showAll" },
			{ type: "divider" },
			{ label: "Quit Timber", role: "quit", accelerator: "Command+Q" },
		],
	},
	{
		label: "Edit",
		submenu: [
			{ role: "undo", accelerator: "Command+Z" },
			{ role: "redo", accelerator: "Command+Shift+Z" },
			{ type: "divider" },
			{ role: "cut", accelerator: "Command+X" },
			{ role: "copy", accelerator: "Command+C" },
			{ role: "paste", accelerator: "Command+V" },
			{ role: "selectAll", accelerator: "Command+A" },
		],
	},
	{
		label: "Window",
		submenu: [
			{ role: "minimize", accelerator: "Command+M" },
			{ role: "zoom" },
			{ type: "divider" },
			{ role: "close", accelerator: "Command+W" },
		],
	},
];

/** Sets the macOS menu bar. Any other platform is left as it is. */
export function installMacAppMenu(platform: string, setMenu: (menu: AppMenuItem[]) => void): void {
	if (platform !== "darwin") return;
	setMenu(MAC_APP_MENU);
}
