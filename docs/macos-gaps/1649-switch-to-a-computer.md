# Switch to a computer and prompt it (issue 1649)

- **Try:** switch to a computer and back, prompt an agent there, open the
  command palette over its page, set the interface zoom to 150% and check that
  the page fills the space under the title bar, lose the network and get it
  back, and remove the computer.
- **Start at:** `src/mainview/computer-view.ts`, `src/bun/computer-views.ts`
- **Not looked at:** the web view itself was not tried on macOS by the spike of
  issue 1646 either.
