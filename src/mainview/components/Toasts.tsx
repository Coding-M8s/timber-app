import { useAppState, useStore } from "../store/react";

/**
 * Short notes that an operation ended, in a corner of the window. One that
 * points at a failure has its own mark, never the check mark. Each goes
 * away on its own (the store times it) or when it is dismissed. One may
 * offer an action, such as Undo, which runs it and dismisses the toast. The region is
 * always there, so a screen reader announces a toast when it arrives.
 */
export function Toasts() {
	const store = useStore();
	const { toasts } = useAppState();
	return (
		<div className="toasts" aria-live="polite">
			{toasts.map(toast => (
				<div key={toast.id} className={toast.problem ? "toast problem" : "toast"}>
					<svg className="toast-mark" aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
						{toast.problem ? <path d="M6 2v5M6 9.5v.5" /> : <path d="M2.5 6.5 5 9l4.5-6" />}
					</svg>
					<span className="toast-text">{toast.text}</span>
					{toast.action && (
						<button
							type="button"
							className="text-button toast-action"
							title={toast.action.title}
							onClick={() => {
								store.dismissToast(toast.id);
								toast.action?.run();
							}}
						>
							{toast.action.label}
						</button>
					)}
					<button type="button" className="icon-button toast-dismiss" aria-label={`Dismiss: ${toast.text}`} onClick={() => store.dismissToast(toast.id)}>
						<svg aria-hidden="true" width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
							<path d="M2.5 2.5l6 6M8.5 2.5l-6 6" />
						</svg>
					</button>
				</div>
			))}
		</div>
	);
}
