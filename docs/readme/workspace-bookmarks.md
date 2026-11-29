# Bookmarks and workspace information

Open **Global Bookmarks** from the bookmark button in the workspace sidebar. Search by title or URL, add a bookmark manually, or organize bookmarks in folders. From an Orca browser tab, choose **Browser menu → Save this page** and select Global Bookmarks, the current Group, or the registered Project. A bookmark link opens in the current workspace and can select a matching browser tab there.

Choose **Group Info** or **Project Info** from the corresponding sidebar header menu. Both panels let you add a description, scoped links, references to Global Bookmarks, and Slack channel references with a purpose. Edit a shared bookmark in Global Bookmarks to update its title or URL everywhere. **Remove from Info** removes that scope's link. A link saved directly to a Group or Project stays in that scope. Project Info belongs to the registered Project and is shared by its worktrees.

To include a link in Agent context, open its **Link actions** menu, choose **Review for Agent context**, and confirm the displayed title, URL and purpose. Approval belongs to that Info scope. Editing any of those fields requires another review. Browser captures and links saved before source tracking stay available as ordinary bookmarks until you include them. Reviewed links keep their original source in the context, including Chrome and Orca browser captures and references to Global Bookmarks.

In either Info panel, expand **Agent startup context for [workspace name]** to see the included text and its sources. A Git workspace uses its registered Project and its resolved Group. A folder workspace uses its Group. The context includes those scopes' descriptions, reviewed links and Slack channel references that fit. The Agent can open links or read Slack through the tools already available to it.

A fresh desktop Chat launch with a task includes the context with the task. Opening a fresh Chat without a task prepares an editable draft. An existing-workspace CLI terminal launch includes context when it submits an explicit prompt. A CLI launch without a prompt starts the Agent with no startup message.

The library is stored in the active Orca desktop profile. For Chrome capture, see [Send to Orca](../../resources/send-to-orca/README.md).
