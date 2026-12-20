import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import type { CdpCommandSender } from '../debugger/cdp-command-sender'

const evaluation = lazyZodSchema(() =>
  z.object({
    result: z.object({
      objectId: z.string().optional(),
      deepSerializedValue: z.object({
        type: z.literal('array'),
        value: z
          .tuple([z.object({ type: z.literal('string'), value: z.string() })])
          .rest(z.unknown())
      })
    })
  })
)
const clearHost = lazyZodSchema(() =>
  z.object({ type: z.literal('node'), value: z.object({ shadowRoot: z.null() }) })
)

// Element.shadowRoot hides closed roots. CDP can certify their absence without traversing a shadow tree.
export async function sampleWithShadowCheck(
  send: CdpCommandSender,
  contextId: number,
  script: string
): Promise<{ sample: unknown; clear: boolean }> {
  const expression = `(() => {
    const sample = ${script};
    const result = [JSON.stringify(sample)];
    if (sample.inputState !== 'clear') return result;
    const hosts = document.querySelectorAll('article, aside, blockquote, body, div, footer, h1, h2, h3, h4, h5, h6, header, main, nav, p, section, span');
    if (hosts.length > 2048) return result;
    // Shallow node descriptors also carry attributes. Bound the batch before requesting it.
    let budget = 65536;
    for (const host of hosts) {
      for (const attr of host.attributes) {
        budget -= attr.name.length + attr.value.length;
        if (budget < 0) return result;
      }
    }
    return result.concat(Array.from(hosts));
  })()`
  const { result } = evaluation.parse(
    await send('Runtime.evaluate', {
      contextId,
      expression,
      serializationOptions: {
        serialization: 'deep',
        maxDepth: 2,
        additionalParameters: { maxNodeDepth: 0, includeShadowTree: 'none' }
      }
    })
  )
  if (result.objectId) {
    await send('Runtime.releaseObject', { objectId: result.objectId })
  }
  const [payload, ...hosts] = result.deepSerializedValue.value
  return {
    sample: JSON.parse(payload.value),
    clear: hosts.length > 0 && hosts.every((host) => clearHost.safeParse(host).success)
  }
}
