import { useEffect, useState, useSyncExternalStore } from "react";
import type { PhoneUploads } from "../shared/phone/uploads";
import { type AttachmentPage, createAttachmentStore } from "./attachment-store";
import { preparedFile } from "./photo";

const browserPage: AttachmentPage = {
	prepared: file => preparedFile(file),
	address: file => URL.createObjectURL(file),
	release: address => URL.revokeObjectURL(address),
};

/**
 * The files attached to the Terminal screen's message (issue 866), from `attachment-store.ts`, which has every rule.
 * The screen stays mounted through a reconnect, so the store is told of each new engine. Leaving the screen drops
 * every file not sent.
 */
export function useAttachments({ engine, live }: { engine: PhoneUploads; live: boolean }) {
	const [store] = useState(() => createAttachmentStore(browserPage, engine, live));
	const [choosing, choose] = useState(false);
	const view = useSyncExternalStore(store.onChange, store.view, store.view);
	useEffect(() => store.connect(engine, live), [store, engine, live]);
	useEffect(() => () => store.leave(), [store]);
	return { ...view, choosing, choose, add: store.add, remove: store.remove, retry: store.retry, send: store.send };
}

export type Attachments = ReturnType<typeof useAttachments>;
