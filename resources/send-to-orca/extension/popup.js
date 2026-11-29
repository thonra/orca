const host = 'com.thonra.orca_capture'
const unconfirmed = 'Orca did not confirm the action. Check the destination before retrying.'
const select = document.querySelector('#destination')
const send = document.querySelector('#send')
const selectedDestination = document.querySelector('#selected-destination')
const status = document.querySelector('#status')
const preferenceStatus = document.querySelector('#preference-status')
const pageLabel = document.querySelector('#page')
const key = (target) => `${target.kind}:${target.id ?? ''}`

async function request(message) {
  let reply
  try {
    reply = await chrome.runtime.sendNativeMessage(host, { version: 1, ...message })
  } catch {
    throw new Error(
      message.type === 'capture'
        ? unconfirmed
        : 'The Orca receiver is unavailable. Open Orca and check the native host installation.'
    )
  }
  if (reply?.ok !== true) {
    const invalidReply =
      message.type === 'capture' ? unconfirmed : 'The Orca receiver returned an invalid reply.'
    throw new Error(typeof reply?.error === 'string' ? reply.error : invalidReply)
  }
  return reply.result
}

function showError(error) {
  status.textContent = error.message
}

function reportPreferenceFailure() {
  preferenceStatus.textContent = 'Chrome could not remember this destination.'
}

async function rememberDestination(destination) {
  try {
    await chrome.storage.local.set({ destination })
    preferenceStatus.textContent = ''
  } catch {
    reportPreferenceFailure()
  }
}

async function start() {
  const [initialTab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!initialTab?.url || !/^https?:\/\//i.test(initialTab.url)) {
    status.textContent = 'Open a web page to send it to Orca.'
    return
  }
  pageLabel.textContent = initialTab.title || initialTab.url
  pageLabel.title = initialTab.url
  const { destination } = await chrome.storage.local.get('destination').catch(() => {
    reportPreferenceFailure()
    return {}
  })
  if (destination) {
    select.add(new Option(destination.label, key(destination.target)))
  }
  status.textContent = 'Connecting to Orca…'
  let destinations = []
  const selection = () => destinations.find(({ target }) => key(target) === select.value)

  function updateSelection() {
    const selected = selection()
    selectedDestination.textContent = selected?.target.id ? selected.label : ''
    send.disabled = !selected
    return selected
  }

  function clearCatalog() {
    destinations = []
    select.replaceChildren()
    selectedDestination.textContent = ''
  }

  async function refresh(preferred, requireChoice = false) {
    const catalog = await request({ type: 'destinations' })
    destinations = catalog.destinations
    select.replaceChildren()
    const available =
      preferred && destinations.some(({ target }) => key(target) === key(preferred.target))
    if (requireChoice || (preferred && !available)) {
      const missing = new Option(`${preferred.label} (unavailable)`, '')
      missing.disabled = true
      select.add(missing)
    }
    for (const { target, label } of destinations) {
      select.add(new Option(label, key(target)))
    }
    select.value = requireChoice
      ? ''
      : preferred
        ? available
          ? key(preferred.target)
          : ''
        : 'open:'
    status.textContent = select.value ? '' : 'Choose an available destination.'
    select.disabled = false
    updateSelection()
  }
  await refresh(destination)
  select.addEventListener('change', () => {
    const selected = updateSelection()
    status.textContent = ''
    if (selected) {
      void rememberDestination(selected)
    }
  })
  send.addEventListener('click', async () => {
    const selected = selection()
    if (!selected) {
      return
    }
    send.disabled = true
    select.disabled = true
    status.textContent = 'Sending…'
    let captureRequested = false
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      if (tab?.id !== initialTab.id || tab.url !== initialTab.url) {
        throw new Error('The active page changed. Reopen Send to Orca to use the current page.')
      }
      captureRequested = true
      const result = await request({
        type: 'capture',
        destination: selected.target,
        page: { url: tab.url, title: (tab.title || tab.url).slice(0, 256) }
      })
      switch (result?.outcome) {
        case 'destination-unavailable':
          clearCatalog()
          await refresh(selected, true)
          select.focus()
          return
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
          throw new Error(unconfirmed)
      }
      void rememberDestination(selected)
    } catch (error) {
      if (captureRequested) {
        clearCatalog()
        status.textContent = `${error.message} Reopen Send to Orca to reconnect.`
      } else {
        showError(error)
      }
    } finally {
      select.disabled = destinations.length === 0
      updateSelection()
    }
  })
}

void start().catch(showError)
