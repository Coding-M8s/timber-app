# Group and sort worktrees (issue 1635)

Not tried on Windows. It should work: it is window and phone code with no
platform condition of its own.

- **Try:** Choose each combination of Group by tag and Sort by, in the sidebar
  and in Settings, Layout, with issues linked from GitHub and one of Jira or
  Linear. Restart the app and see both kept. In Issue and Name, check that no
  row can be dragged, on the desktop or on a phone.
- **Start at:** `src/shared/row-sort.ts`,
  `src/mainview/row-sort-format.ts`
- **Tests that skip Windows:** `tests/sidebar-arrange-browser.test.ts`
