const host = 'com.thonra.orca_capture'
const select = document.querySelector('#destination')
const send = document.querySelector('#send')
const status = document.querySelector('#status')
const pageLabel = document.querySelector('#page')
const key = (target) => `${target.kind}:${target.id ?? ''}`

async function request(message) {
  let reply
  try {
    reply = await chrome.runtime.sendNativeMessage(host, { version: 1, ...message })
  } catch {
    throw new Error(
      'The Orca receiver is unavailable. Open Orca and check the native host installation.'
    )
  }
  if (reply?.ok !== true) {
    throw new Error(reply?.error ?? 'The Orca receiver returned an invalid reply.')
  }
  return reply.result
}

function showError(error) {
  status.textContent = error.message
}

async function start() {
  const [initialTab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!initialTab?.url || !/^https?:\/\//i.test(initialTab.url)) {
    status.textContent = 'Open a web page to send it to Orca.'
    return
  }
  pageLabel.textContent = initialTab.title || initialTab.url
  pageLabel.title = initialTab.url
  const { destination } = await chrome.storage.local.get('destination')
  if (destination) {
    select.add(new Option(destination.label, key(destination.target)))
  }
  status.textContent = 'Connecting to Orca…'
  const { destinations } = await request({ type: 'destinations' })
  select.replaceChildren()
  if (destination && !destinations.some(({ target }) => key(target) === key(destination.target))) {
    const missing = new Option(`${destination.label} (unavailable)`, '')
    missing.disabled = true
    select.add(missing)
  }
  for (const { target, label } of destinations) {
    select.add(new Option(label, key(target)))
  }
  select.value = destination
    ? destinations.some(({ target }) => key(target) === key(destination.target))
      ? key(destination.target)
      : ''
    : 'open:'
  status.textContent = select.value ? '' : 'Choose an available destination.'
  select.disabled = false
  send.disabled = !select.value
  select.addEventListener('change', () => {
    const selected = destinations.find(({ target }) => key(target) === select.value)
    send.disabled = !selected
    status.textContent = ''
    if (selected) {
      void chrome.storage.local.set({ destination: selected }).catch(showError)
    }
  })
  send.addEventListener('click', async () => {
    const selected = destinations.find(({ target }) => key(target) === select.value)
    if (!selected) {
      return
    }
    send.disabled = true
    select.disabled = true
    status.textContent = 'Sending…'
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      if (tab?.id !== initialTab.id || tab.url !== initialTab.url) {
        throw new Error('The active page changed. Reopen Send to Orca to use the current page.')
      }
      const result = await request({
        type: 'capture',
        destination: selected.target,
        page: { url: tab.url, title: (tab.title || tab.url).slice(0, 256) }
      })
      switch (result.outcome) {
        case 'saved':
          status.textContent = `Saved to ${result.label}.`
          break
        case 'already-saved':
          status.textContent = `Already saved in ${result.label}.`
          break
        case 'opened':
          status.textContent = 'Opened in the current Orca workspace.'
          break
        case 'reused':
          status.textContent = 'Selected the existing Orca tab.'
          break
        default:
          throw new Error('Orca did not confirm the action. Check Orca before retrying.')
      }
      await chrome.storage.local.set({ destination: selected })
    } catch (error) {
      showError(error)
    } finally {
      send.disabled = false
      select.disabled = false
    }
  })
}

void start().catch(showError)
