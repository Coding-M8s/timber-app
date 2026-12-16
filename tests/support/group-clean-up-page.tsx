import { createMockEngine, sampleMergedAdminRepository, sampleMergedRepository, sampleRepositories, sampleUnavailableRepository } from "../../src/mainview/engine/mock";
import { defaultPreferences } from "../../src/shared/preferences";
import { emptySidebarTags } from "../../src/shared/worktree-tags";
import { mountTestApp } from "./mount-test-app";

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
await mountTestApp(engine);
