import type { BrowserScreenshotOptions } from '../../../../shared/rpc-contract/browser/browser-observation-params'
import type {
  BrowserScreenshotResult,
  BrowserCaptureStartResult,
  BrowserCaptureStopResult,
  BrowserConsoleResult,
  BrowserPdfResult,
  BrowserEvalResult
} from '../../../../shared/browser/runtime/runtime-browser-contracts'
import type {
  BrowserCommandTargetParams,
  RuntimeBrowserCommandHost
} from './browser-command-contracts'
import type { RuntimeBrowserCommandTargets } from './browser-command-targets'

import { readBrowserTabActionDocument } from '../../../browser/guest-lifecycle/navigation/browser-tab-action-document'
import { BrowserError } from '../../../browser/browser-error'
import { waitForTabFirstLoad } from '../../../ipc/browser/browser-tab-registration-wait'
import type { BrowserTabActionSnapshotResult } from '../../../../shared/browser/workspaces/browser-tab-action-snapshot'
import { untilAborted } from './browser-page-admission-cancel'

export class RuntimeBrowserCapture {
  constructor(
    private readonly targets: Pick<
      RuntimeBrowserCommandTargets,
      | 'requireAgentBrowserBridge'
      | 'resolveBrowserCommandTarget'
      | 'resolveBrowserPageWebContents'
      | 'withPageOperation'
    >,
    private readonly host: Pick<
      RuntimeBrowserCommandHost,
      'getRuntimeBrowserPageRegistry' | 'readBrowserTabBar' | 'serveBrowserTabs'
    >
  ) {}

  async browserScreenshot(
    params: BrowserScreenshotOptions & BrowserCommandTargetParams
  ): Promise<BrowserScreenshotResult> {
    const target = await this.targets.resolveBrowserCommandTarget(params)
    return this.targets
      .requireAgentBrowserBridge()
      .screenshot(params, target.worktreeId, target.browserPageId)
  }

  async browserPdf(params: BrowserCommandTargetParams): Promise<BrowserPdfResult> {
    const target = await this.targets.resolveBrowserCommandTarget(params)
    return this.targets.requireAgentBrowserBridge().pdf(target.worktreeId, target.browserPageId)
  }

  async browserFullScreenshot(
    params: {
      format?: 'png' | 'jpeg'
    } & BrowserCommandTargetParams
  ): Promise<BrowserScreenshotResult> {
    const target = await this.targets.resolveBrowserCommandTarget(params)
    return this.targets
      .requireAgentBrowserBridge()
      .fullPageScreenshot(params.format, target.worktreeId, target.browserPageId)
  }

  async browserCaptureStart(
    params: BrowserCommandTargetParams
  ): Promise<BrowserCaptureStartResult> {
    const target = await this.targets.resolveBrowserCommandTarget(params)
    return this.targets
      .requireAgentBrowserBridge()
      .captureStart(target.worktreeId, target.browserPageId)
  }

  async browserCaptureStop(params: BrowserCommandTargetParams): Promise<BrowserCaptureStopResult> {
    const target = await this.targets.resolveBrowserCommandTarget(params)
    return this.targets
      .requireAgentBrowserBridge()
      .captureStop(target.worktreeId, target.browserPageId)
  }

  async browserConsoleLog(
    params: { limit?: number } & BrowserCommandTargetParams
  ): Promise<BrowserConsoleResult> {
    const target = await this.targets.resolveBrowserCommandTarget(params)
    return this.targets
      .requireAgentBrowserBridge()
      .consoleLog(params.limit, target.worktreeId, target.browserPageId)
  }

  async browserEval(
    params: { expression: string } & BrowserCommandTargetParams,
    signal?: AbortSignal
  ): Promise<BrowserEvalResult> {
    const target = await this.targets.resolveBrowserCommandTarget(params)
    return this.targets
      .requireAgentBrowserBridge()
      .evaluate(params.expression, target.worktreeId, target.browserPageId, signal)
  }
  async browserTabActionSnapshot(
    params: BrowserCommandTargetParams & { loadUnloaded?: boolean },
    signal?: AbortSignal
  ): Promise<BrowserTabActionSnapshotResult> {
    const { worktreeId, browserPageId } = await this.targets.resolveBrowserCommandTarget(params, {
      passive: true
    })
    if (!browserPageId) {
      return null
    }
    let webContents: Electron.WebContents
    try {
      webContents = this.targets.resolveBrowserPageWebContents(
        worktreeId,
        browserPageId
      ).webContents
    } catch (error) {
      if (
        error instanceof BrowserError &&
        error.code === 'browser_tab_not_found' &&
        this.isSavedBrowserPage(worktreeId, browserPageId)
      ) {
        if (params.loadUnloaded && !signal?.aborted) {
          return this.targets.withPageOperation(
            { worktree: params.worktree, page: browserPageId },
            async (target) => {
              await untilAborted(waitForTabFirstLoad(browserPageId), signal)
              return this.browserTabActionSnapshot(target)
            },
            'ordinary',
            signal
          )
        }
        return { status: 'unloaded' }
      }
      throw error
    }
    const document = await readBrowserTabActionDocument(webContents)
    return this.targets.resolveBrowserPageWebContents(worktreeId, browserPageId).webContents ===
      webContents
      ? document
      : null
  }

  private isSavedBrowserPage(worktreeId: string | undefined, browserPageId: string): boolean {
    if (this.host.getRuntimeBrowserPageRegistry().getPage(browserPageId)) {
      return false
    }
    if (
      this.host.readBrowserTabBar?.(worktreeId).some((page) => page.browserPageId === browserPageId)
    ) {
      return true
    }
    const savedWorktree = this.host.serveBrowserTabs?.savedWorktreeOf(browserPageId)
    return savedWorktree !== undefined && (worktreeId === undefined || savedWorktree === worktreeId)
  }
}
