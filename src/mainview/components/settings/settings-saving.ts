import { createContext } from "react";

/** How a section tells the dialog that it is saving, so the dialog keeps itself open until the answer is in. */
export const SettingsSavingContext = createContext<{ reportSaving(started: boolean): void }>({ reportSaving: () => {} });
