import { type SidebarIcons, repositoryIcon } from "../../shared/sidebar-icons";
import { SidebarIconView } from "./SidebarIcon";

/** What a repository's header starts with, in both of the sidebar's lists: the fold's arrow, its icon, and its name. */
export function SectionTitle({ open, icons, path, name }: { open: boolean; icons: SidebarIcons; path: string; name: string }) {
	return (
		<>
			<svg className={open ? "chevron open" : "chevron"} aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
				<path d="M3.5 2 6.5 5 3.5 8" />
			</svg>
			<SidebarIconView icon={repositoryIcon(icons, path)} />
			<span className="group-name">{name}</span>
		</>
	);
}
