import {
  DEFAULT_SETTINGS,
  getSettings,
  getActivePasses,
  matchWatchedSite,
  updateDailyStats,
  normalizeDomain,
} from './shared.js';

const ALARM_PREFIX = 'pass-expiry:';

// In-memory lock to avoid duplicate redirects on simultaneous events for the same tab
const redirectingTabs = new Set();

async function getSessionMap(key) {
  const data = await chrome.storage.session.get({ [key]: {} });
  return data[key] || {};
}

async function setSessionMap(key, value) {
  await chrome.storage.session.set({ [key]: value });
}

async function getTabPasses() {
  return getSessionMap('tabPasses');
}

async function setTabPass(tabId, domain) {
  const tabPasses = await getTabPasses();
  tabPasses[String(tabId)] = { domain, grantedAt: Date.now() };
  await setSessionMap('tabPasses', tabPasses);
}

async function clearTabPass(tabId) {
  const tabPasses = await getTabPasses();
  if (Object.prototype.hasOwnProperty.call(tabPasses, String(tabId))) {
    delete tabPasses[String(tabId)];
    await setSessionMap('tabPasses', tabPasses);
  }
}

async function getLastSafeUrls() {
  return getSessionMap('lastSafeUrls');
}

async function recordSafeUrl(tabId, url) {
  if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) return;
  const map = await getLastSafeUrls();
  map[String(tabId)] = url;
  await setSessionMap('lastSafeUrls', map);
}

async function getSafeUrl(tabId) {
  const map = await getLastSafeUrls();
  return map[String(tabId)] || null;
}

async function clearSafeUrl(tabId) {
  const map = await getLastSafeUrls();
  if (Object.prototype.hasOwnProperty.call(map, String(tabId))) {
    delete map[String(tabId)];
    await setSessionMap('lastSafeUrls', map);
  }
}

function buildPromptUrl(targetUrl, domain) {
  const url = new URL(chrome.runtime.getURL('prompt.html'));
  url.searchParams.set('url', targetUrl);
  url.searchParams.set('site', domain);
  return url.toString();
}

async function hasValidPass(tabId, domain) {
  const passes = await getActivePasses();
  if (passes[domain] && passes[domain].expiresAt > Date.now()) {
    return true;
  }

  const tabPasses = await getTabPasses();
  const tabPass = tabPasses[String(tabId)];
  if (tabPass && tabPass.domain === domain) {
    return true;
  }

  return false;
}

async function evaluateNavigation(tabId, url) {
  if (tabId < 0 || !url) return;
  if (url.startsWith(chrome.runtime.getURL(''))) return;
  if (!url.startsWith('http://') && !url.startsWith('https://')) return;

  const settings = await getSettings();
  if (!settings.enabled) return;

  const matchedSite = matchWatchedSite(url, settings.sites);

  if (!matchedSite) {
    // Navigated to a non-watched site: remember it as safe fallback and clear any one-visit tab pass
    await recordSafeUrl(tabId, url);
    await clearTabPass(tabId);
    return;
  }

  if (await hasValidPass(tabId, matchedSite)) {
    return;
  }

  if (redirectingTabs.has(tabId)) {
    return;
  }

  redirectingTabs.add(tabId);
  try {
    const promptUrl = buildPromptUrl(url, matchedSite);
    await chrome.tabs.update(tabId, { url: promptUrl });
    await updateDailyStats({ paused: 1 });
  } catch {
    // Tab may be speculative/prerendered or already closed; ignore safely.
  } finally {
    setTimeout(() => redirectingTabs.delete(tabId), 400);
  }
}

// Initialize defaults on install without clobbering existing user data
chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.sync.get(null);
  const toSet = {};
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    if (existing[k] === undefined) {
      toSet[k] = v;
    }
  }
  if (Object.keys(toSet).length > 0) {
    await chrome.storage.sync.set(toSet);
  }
});

// Intercept main-frame navigations as early as possible
chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  if (details.frameId !== 0) return;
  if (details.documentLifecycle && details.documentLifecycle !== 'active') return;
  evaluateNavigation(details.tabId, details.url);
});

// Catch tab URL updates (including prerender swaps and address bar commits)
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url) {
    evaluateNavigation(tabId, changeInfo.url);
  }
});

// Clean up per-tab session data when tabs close
chrome.tabs.onRemoved.addListener((tabId) => {
  redirectingTabs.delete(tabId);
  clearTabPass(tabId);
  clearSafeUrl(tabId);
});

// Re-prompt open tabs when a timed pass expires (if enabled)
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (!alarm.name.startsWith(ALARM_PREFIX)) return;
  const domain = alarm.name.slice(ALARM_PREFIX.length);

  // Prune expired passes
  await getActivePasses();

  const settings = await getSettings();
  if (!settings.enabled || !settings.repromptOnExpiry) return;
  if (!settings.sites.includes(domain)) return;

  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.id || !tab.url) continue;
    const matched = matchWatchedSite(tab.url, [domain]);
    if (matched === domain) {
      await evaluateNavigation(tab.id, tab.url);
    }
  }
});

// Message handling for prompt.html and popup.html
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: err?.message || 'Unknown error' }));
  return true;
});

async function handleMessage(message, sender) {
  switch (message?.type) {
    case 'GRANT_PASS': {
      const domain = normalizeDomain(message.domain);
      const durationMs = Number(message.durationMs) || 0;
      const tabId = message.tabId ?? sender?.tab?.id;

      if (!domain) return { ok: false, error: 'Invalid domain' };

      if (durationMs > 0) {
        const passes = await getActivePasses();
        const expiresAt = Date.now() + durationMs;
        passes[domain] = { expiresAt, durationMs };
        await chrome.storage.local.set({ passes });
        await chrome.alarms.create(`${ALARM_PREFIX}${domain}`, { when: expiresAt });
      } else if (typeof tabId === 'number' && tabId >= 0) {
        await setTabPass(tabId, domain);
      }

      const stats = await updateDailyStats({ paused: -1, proceeded: 1 });
      return { ok: true, stats };
    }

    case 'REVOKE_PASS': {
      const domain = normalizeDomain(message.domain);
      if (!domain) return { ok: false, error: 'Invalid domain' };

      const passes = await getActivePasses();
      delete passes[domain];
      await chrome.storage.local.set({ passes });
      await chrome.alarms.clear(`${ALARM_PREFIX}${domain}`);

      // Also clear any per-tab passes for this domain
      const tabPasses = await getTabPasses();
      let tabChanged = false;
      for (const [tid, info] of Object.entries(tabPasses)) {
        if (info?.domain === domain) {
          delete tabPasses[tid];
          tabChanged = true;
        }
      }
      if (tabChanged) {
        await setSessionMap('tabPasses', tabPasses);
      }

      // Immediately re-prompt any open tab on this domain
      const settings = await getSettings();
      if (settings.enabled && settings.sites.includes(domain)) {
        const tabs = await chrome.tabs.query({});
        for (const tab of tabs) {
          if (tab.id && tab.url && matchWatchedSite(tab.url, [domain]) === domain) {
            await evaluateNavigation(tab.id, tab.url);
          }
        }
      }

      return { ok: true };
    }

    case 'REFOCUS_TAB': {
      const tabId = sender?.tab?.id;
      const windowId = sender?.tab?.windowId;

      if (typeof tabId !== 'number') {
        return { ok: true };
      }

      // If this tab previously held a non-blocked page, return there cleanly
      const previousSafeUrl = await getSafeUrl(tabId);
      if (previousSafeUrl) {
        await clearSafeUrl(tabId);
        await chrome.tabs.update(tabId, { url: previousSafeUrl });
        return { ok: true, action: 'back' };
      }

      // Otherwise close the tab unless it's the only tab in the window
      const windowTabs =
        typeof windowId === 'number'
          ? await chrome.tabs.query({ windowId })
          : await chrome.tabs.query({ currentWindow: true });

      if (windowTabs.length > 1) {
        await chrome.tabs.remove(tabId);
        return { ok: true, action: 'closed' };
      }

      await chrome.tabs.update(tabId, { url: 'chrome://newtab' });
      return { ok: true, action: 'newtab' };
    }

    case 'GET_TAB_CONTEXT': {
      const tabId = sender?.tab?.id;
      const previousSafeUrl = typeof tabId === 'number' ? await getSafeUrl(tabId) : null;
      return { ok: true, hasPreviousPage: Boolean(previousSafeUrl), previousSafeUrl };
    }

    default:
      return { ok: false, error: 'Unknown message type' };
  }
}
