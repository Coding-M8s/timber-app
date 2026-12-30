import type { AppStore } from "./store/store";

/** Put `text` on the clipboard, and say in a toast that it is there, or that it could not be. */
export async function copyAndSay(store: Pick<AppStore, "copyText" | "showToast">, text: string): Promise<void> {
	const copied = await store.copyText(text);
	store.showToast(copied ? `Copied ${text}` : `Could not copy ${text}`, !copied);
}
