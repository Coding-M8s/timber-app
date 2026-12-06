import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../../src/mainview/App";
import { createMockEngine, sampleMergedAdminRepository, sampleMergedRepository, sampleRepositories, sampleUnavailableRepository } from "../../src/mainview/engine/mock";
import { createAppStore } from "../../src/mainview/store/store";
import { defaultPreferences } from "../../src/shared/preferences";
import { emptySidebarTags } from "../../src/shared/worktree-tags";
import "../../src/mainview/stylesheets";

/**
 * The app over the mock engine with two repositories of merged pull requests
 * in one group, for Clean up merged across a group (issue 690): Shop holds
 * timber, which has none, storefront, and a repository whose folder is gone,
 * and its subgroup Admin holds storefront-admin. Otherwise as
 * ./sidebar-page.tsx.
 */
const engine = createMockEngine([...sampleRepositories, sampleMergedRepository, sampleMergedAdminRepository, sampleUnavailableRepository], undefined, {
	sidebar: {
		tags: defaultPreferences().tags,
		sidebarTags: emptySidebarTags(),
		groups: [{ id: "shop", name: "Shop" }, { id: "admin", name: "Admin", parent: "shop" }],
		membership: {
			"/work/timber": "shop",
			[sampleMergedRepository.path]: "shop",
			[sampleUnavailableRepository.path]: "shop",
			[sampleMergedAdminRepository.path]: "admin",
		},
	},
});
const store = createAppStore(engine);
store.start();
Object.assign(window, { timberTestStore: store, timberTestEngine: engine });
createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<App store={store} />
	</StrictMode>,
);
