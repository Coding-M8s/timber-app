import type { AppStore } from "../store/store";

/** Copy a port's address, and say so. */
export function copyAddress(store: AppStore, address: string): void {
	void store.copyText(address);
	store.showToast(`Copied ${address}`);
}

/** A port's two buttons, in the header's Ports list and the Containers view: open its address in the browser, and copy it. `small` for a narrow list. */
export function PortButtons({ address, onOpen, onCopy, small = false }: { address: string; onOpen: (address: string) => void; onCopy: (address: string) => void; small?: boolean }) {
	const className = small ? "button quiet small" : "button quiet";
	return (
		<>
			<button type="button" className={className} title={`Open ${address}`} onClick={() => onOpen(address)}>Open in browser</button>
			<button type="button" className={className} title={`Copy ${address}`} onClick={() => onCopy(address)}>Copy</button>
		</>
	);
}
