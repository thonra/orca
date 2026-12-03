import type { BrowserScreenshotOptions } from '../../../../shared/rpc-contract/browser/browser-observation-params'
import type {
  BrowserScreenshotResult,
  BrowserCaptureStartResult,
  BrowserCaptureStopResult,
  BrowserConsoleResult,
  BrowserPdfResult,
  BrowserEvalResult
} from '../../../../shared/browser/runtime/runtime-browser-contracts'
import type { BrowserCommandTargetParams } from './browser-command-contracts'
import type { RuntimeBrowserCommandTargets } from './browser-command-targets'

import { readBrowserTabActionDocument } from '../../../browser/guest-lifecycle/navigation/browser-tab-action-document'
import type { BrowserTabActionDocument } from '../../../../shared/browser/workspaces/browser-tab-action-snapshot'

export class RuntimeBrowserCapture {
  constructor(
    private readonly targets: Pick<
      RuntimeBrowserCommandTargets,
      'requireAgentBrowserBridge' | 'resolveBrowserCommandTarget' | 'resolveBrowserPageWebContents'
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
    params: BrowserCommandTargetParams
  ): Promise<BrowserTabActionDocument | null> {
    const target = await this.targets.resolveBrowserCommandTarget(params, { passive: true })
    if (!target.browserPageId || !target.worktreeId) {
      return null
    }
    const { webContents } = this.targets.resolveBrowserPageWebContents(
      target.worktreeId,
      target.browserPageId
    )
    const document = await readBrowserTabActionDocument(webContents)
    return this.targets.resolveBrowserPageWebContents(target.worktreeId, target.browserPageId)
      .webContents === webContents
      ? document
      : null
  }
}
