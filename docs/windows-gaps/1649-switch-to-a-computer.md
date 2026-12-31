# Switch to a computer and prompt it (issue 1649)

The web view itself was tried on Windows by the spike of issue 1646. What was
built on it was not.

- **Try:** switch to a computer and back, prompt an agent there, open the
  command palette over its page, set the interface zoom to 150% and check that
  the page fills the space under the title bar, lose the network and get it
  back, and remove the computer.
- **Removal:** deleting the view's folders knows only WebKitGTK's layout, so on
  Windows it relies on Electrobun's `clearStorageData` alone. Check that the
  page's `localStorage` is gone after removing a computer.
- **Start at:** `src/mainview/computer-view.ts`, `src/bun/computer-views.ts`
- **Tests that skip Windows:** `tests/computer-switch-browser.test.ts`
