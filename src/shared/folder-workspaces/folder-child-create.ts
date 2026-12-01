export type RequiredFolderParent = {
  folderWorkspaceId: string
  projectGroupId: string
  repoPath: string
  requestId: string
}

export const FOLDER_CHILD_CREATE_REFUSED = 'folder_child_create_refused'

export class FolderChildCreateRefusedError extends Error {
  readonly code = FOLDER_CHILD_CREATE_REFUSED

  constructor(message: string, options?: ErrorOptions) {
    super(`${message}\n${FOLDER_CHILD_CREATE_REFUSED}`, options)
  }
}
