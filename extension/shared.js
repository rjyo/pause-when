export const DEFAULT_SETTINGS = {
  enabled: true,
  focusTopic: '',
  sites: ['x.com'],
  siteTopics: {}, // { [domain]: string }
  theme: 'auto', // 'auto' | 'dark' | 'light'
  repromptOnExpiry: true,
};

export const ILLUSTRATIONS = [
  { file: 'illustrations/01-threshold.jpg', alt: 'Tangled lines unwinding through a quiet pause doorway' },
  { file: 'illustrations/02-hourglass.jpg', alt: 'Hand-drawn glass hourglass resting on two books' },
  { file: 'illustrations/03-origami-bird.jpg', alt: 'Origami crane rising from an open sketchbook' },
  { file: 'illustrations/04-desk-pause.jpg', alt: 'Quiet desk corner with coffee, notebook, and pause bars' },
];

export const PASS_DURATIONS = [
  { id: '5m', label: '5 min', ms: 5 * 60 * 1000 },
  { id: '15m', label: '15 min', ms: 15 * 60 * 1000 },
  { id: '30m', label: '30 min', ms: 30 * 60 * 1000 },
  { id: 'once', label: 'This visit', ms: 0 },
];

/**
 * Normalize user-entered site strings into a clean lowercase bare hostname.
 * Examples:
 *   "https://www.x.com/home?foo=1" -> "x.com"
 *   "*.reddit.com"                 -> "reddit.com"
 *   "  YouTube.com/watch "         -> "youtube.com"
 * Returns null if invalid.
 */
export function normalizeDomain(input) {
  if (typeof input !== 'string') return null;
  let value = input.trim().toLowerCase();
  if (!value) return null;

  // Strip wildcard prefix like *.example.com
  value = value.replace(/^\*\./, '');

  // Prepend protocol if missing so URL parsing works reliably
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    value = `https://${value}`;
  }

  let hostname;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    hostname = parsed.hostname.toLowerCase();
  } catch {
    return null;
  }

  // Strip leading www.
  hostname = hostname.replace(/^www\./, '').replace(/\.$/, '');

  // Basic domain validation: must contain a dot (or localhost) and valid chars
  if (!hostname || (hostname !== 'localhost' && !hostname.includes('.'))) {
    return null;
  }
  if (!/^[a-z0-9.-]+$/.test(hostname) || hostname.includes('..')) {
    return null;
  }

  return hostname;
}

/**
 * Extract normalized hostname from a full http(s) URL, or null for non-web URLs.
 */
export function getHostnameFromUrl(urlString) {
  if (typeof urlString !== 'string') return null;
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

/**
 * Find the matching watched domain for a URL, or null if none matches.
 * Matches exact domain or any subdomain (e.g., mobile.x.com matches x.com).
 */
export function matchWatchedSite(urlString, sites) {
  const host = getHostnameFromUrl(urlString);
  if (!host || !Array.isArray(sites)) return null;

  for (const rawSite of sites) {
    const site = normalizeDomain(rawSite);
    if (!site) continue;
    if (host === site || host.endsWith(`.${site}`)) {
      return site;
    }
  }
  return null;
}

export function getTodayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatRemaining(ms) {
  if (ms <= 0) return '0s';
  const totalSec = Math.ceil(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hrs}h ${remMins}m`;
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${secs}s`;
}

export function getTopicForSite(settings, domain) {
  const normalized = normalizeDomain(domain);
  const siteTopic = normalized && settings?.siteTopics?.[normalized]
    ? String(settings.siteTopics[normalized]).trim()
    : '';
  if (siteTopic) {
    return { topic: siteTopic, isSiteSpecific: true };
  }
  const fallback = typeof settings?.focusTopic === 'string' ? settings.focusTopic.trim() : '';
  return { topic: fallback, isSiteSpecific: false };
}

export async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  const sites = Array.isArray(stored.sites)
    ? [...new Set(stored.sites.map(normalizeDomain).filter(Boolean))]
    : DEFAULT_SETTINGS.sites;

  const rawSiteTopics =
    stored.siteTopics && typeof stored.siteTopics === 'object' ? stored.siteTopics : {};
  const siteTopics = {};
  for (const [key, val] of Object.entries(rawSiteTopics)) {
    const norm = normalizeDomain(key);
    if (norm && typeof val === 'string' && val.trim()) {
      siteTopics[norm] = val.trim();
    }
  }

  return {
    enabled: Boolean(stored.enabled),
    focusTopic: typeof stored.focusTopic === 'string' ? stored.focusTopic : '',
    sites,
    siteTopics,
    theme: ['auto', 'dark', 'light'].includes(stored.theme) ? stored.theme : 'auto',
    repromptOnExpiry: stored.repromptOnExpiry !== false,
  };
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial };
  if (Array.isArray(next.sites)) {
    next.sites = [...new Set(next.sites.map(normalizeDomain).filter(Boolean))];
  }
  if (next.siteTopics && typeof next.siteTopics === 'object') {
    const cleaned = {};
    for (const [key, val] of Object.entries(next.siteTopics)) {
      const norm = normalizeDomain(key);
      if (norm && typeof val === 'string' && val.trim()) {
        cleaned[norm] = val.trim();
      }
    }
    next.siteTopics = cleaned;
  }
  await chrome.storage.sync.set(next);
  return next;
}

export async function getActivePasses() {
  const { passes = {} } = await chrome.storage.local.get({ passes: {} });
  const now = Date.now();
  const cleaned = {};
  let changed = false;

  for (const [domain, info] of Object.entries(passes)) {
    if (info && typeof info.expiresAt === 'number' && info.expiresAt > now) {
      cleaned[domain] = info;
    } else {
      changed = true;
    }
  }

  if (changed) {
    await chrome.storage.local.set({ passes: cleaned });
  }
  return cleaned;
}

export async function getDailyStats() {
  const today = getTodayKey();
  const { dailyStats = {} } = await chrome.storage.local.get({ dailyStats: {} });
  if (dailyStats.date !== today) {
    return { date: today, paused: 0, proceeded: 0 };
  }
  return {
    date: today,
    paused: Number(dailyStats.paused) || 0,
    proceeded: Number(dailyStats.proceeded) || 0,
  };
}

export async function updateDailyStats(deltas = {}) {
  const stats = await getDailyStats();
  if (typeof deltas.paused === 'number') {
    stats.paused = Math.max(0, stats.paused + deltas.paused);
  }
  if (typeof deltas.proceeded === 'number') {
    stats.proceeded = Math.max(0, stats.proceeded + deltas.proceeded);
  }
  await chrome.storage.local.set({ dailyStats: stats });
  return stats;
}

export async function incrementStat(field) {
  return updateDailyStats({ [field]: 1 });
}

export function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'dark' || theme === 'light') {
    root.dataset.theme = theme;
  } else {
    delete root.dataset.theme;
  }
}
