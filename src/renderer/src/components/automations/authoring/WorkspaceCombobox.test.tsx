// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { WorkspaceCombobox } from './WorkspaceCombobox'

afterEach(cleanup)

it('keeps a cut-off workspace name readable on the closed field', () => {
  const name = 'Investigate the nightly export that drops its last page'
  render(
    <WorkspaceCombobox
      worktrees={[makeWorktree({ id: 'w', repoId: 'app', displayName: name })]}
      value="w"
      onValueChange={() => {}}
    />
  )
  expect(screen.getByRole('combobox').querySelector('[title]')?.getAttribute('title')).toBe(name)
})
