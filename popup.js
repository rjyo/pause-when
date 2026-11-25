import {
  getSettings,
  saveSettings,
  getActivePasses,
  getDailyStats,
  normalizeDomain,
  getHostnameFromUrl,
  formatRemaining,
  applyTheme,
} from './shared.js';

const enabledToggleEl = document.getElementById('enabledToggle');
const enabledTextEl = document.getElementById('enabledText');
const disabledBannerEl = document.getElementById('disabledBanner');
const focusInputEl = document.getElementById('focusInput');
const saveStatusEl = document.getElementById('saveStatus');
const addSiteFormEl = document.getElementById('addSiteForm');
const siteInputEl = document.getElementById('siteInput');
const errorMsgEl = document.getElementById('errorMsg');
const currentSiteBtnEl = document.getElementById('currentSiteBtn');
const currentSiteTextEl = document.getElementById('currentSiteText');
const siteListEl = document.getElementById('siteList');
const siteCountEl = document.getElementById('siteCount');
const statLabelEl = document.getElementById('statLabel');
const themeSegEl = document.getElementById('themeSeg');

let state = null;
let activePasses = {};
let currentTabDomain = null;
let saveTimer = null;
const siteSaveTimers = new Map();
let savedHideTimer = null;
let countdownInterval = null;

function showError(msg) {
  if (!msg) {
    errorMsgEl.textContent = '';
    errorMsgEl.classList.remove('visible');
    return;
  }
  errorMsgEl.textContent = msg;
  errorMsgEl.classList.add('visible');
}

function flashSaved() {
  saveStatusEl.classList.add('visible');
  clearTimeout(savedHideTimer);
  savedHideTimer = setTimeout(() => {
    saveStatusEl.classList.remove('visible');
  }, 1400);
}

function renderThemeButtons(theme) {
  for (const btn of themeSegEl.querySelectorAll('button')) {
    btn.classList.toggle('active', btn.dataset.theme === theme);
  }
}

function renderEnabledState(enabled) {
  enabledToggleEl.checked = enabled;
  enabledTextEl.textContent = enabled ? 'Active' : 'Snoozed';
  disabledBannerEl.classList.toggle('visible', !enabled);
}

function renderCurrentSiteOffer() {
  if (currentTabDomain && !state.sites.includes(currentTabDomain)) {
    currentSiteTextEl.textContent = `+ Watch ${currentTabDomain}`;
    currentSiteBtnEl.classList.add('visible');
  } else {
    currentSiteBtnEl.classList.remove('visible');
  }
}

function getSitePlaceholder(domain) {
  const def = state?.focusTopic?.trim();
  if (def) return `uses default (${def})`;
  return `custom focus for ${domain}…`;
}

function updateSitePlaceholders() {
  for (const input of siteListEl.querySelectorAll('.site-topic-input')) {
    input.placeholder = getSitePlaceholder(input.dataset.domain);
  }
}

async function saveSiteTopic(domain, rawValue) {
  const value = rawValue.trim();
  const nextSiteTopics = { ...(state.siteTopics || {}) };
  if (value) {
    nextSiteTopics[domain] = value;
  } else {
    delete nextSiteTopics[domain];
  }
  state = await saveSettings({ siteTopics: nextSiteTopics });
  flashSaved();
}

function renderSiteList() {
  siteCountEl.textContent = String(state.sites.length);
  siteListEl.innerHTML = '';

  if (state.sites.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty-state';
    empty.textContent = 'No sites watched yet. Add a domain above.';
    siteListEl.appendChild(empty);
    return;
  }

  const now = Date.now();

  for (const domain of state.sites) {
    const li = document.createElement('li');
    li.className = 'site-item';

    const topRow = document.createElement('div');
    topRow.className = 'site-row-top';

    const left = document.createElement('div');
    left.className = 'site-left';

    const monogram = document.createElement('div');
    monogram.className = 'site-monogram';
    monogram.textContent = domain[0] || '·';

    const label = document.createElement('span');
    label.className = 'site-domain';
    label.textContent = domain;
    label.title = domain;

    left.append(monogram, label);

    const right = document.createElement('div');
    right.className = 'site-right';

    const pass = activePasses[domain];
    if (pass && pass.expiresAt > now) {
      const badge = document.createElement('button');
      badge.type = 'button';
      badge.className = 'pass-badge';
      badge.dataset.domain = domain;
      badge.title = 'Click to end pass early and re-lock';
      badge.textContent = `${formatRemaining(pass.expiresAt - now)} ×`;
      badge.addEventListener('click', async () => {
        await chrome.runtime.sendMessage({ type: 'REVOKE_PASS', domain });
        activePasses = await getActivePasses();
        renderSiteList();
      });
      right.appendChild(badge);
    }

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'remove-btn';
    removeBtn.setAttribute('aria-label', `Remove ${domain}`);
    removeBtn.title = `Remove ${domain}`;
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', async () => {
      const nextSites = state.sites.filter((s) => s !== domain);
      const nextSiteTopics = { ...(state.siteTopics || {}) };
      delete nextSiteTopics[domain];
      state = await saveSettings({ sites: nextSites, siteTopics: nextSiteTopics });
      renderSiteList();
      renderCurrentSiteOffer();
    });

    right.appendChild(removeBtn);
    topRow.append(left, right);

    const topicRow = document.createElement('div');
    topicRow.className = 'site-topic-row';

    const prefix = document.createElement('span');
    prefix.className = 'site-topic-prefix';
    prefix.textContent = 'instead of';

    const topicInput = document.createElement('input');
    topicInput.type = 'text';
    topicInput.className = 'site-topic-input';
    topicInput.maxLength = 120;
    topicInput.autocomplete = 'off';
    topicInput.dataset.domain = domain;
    topicInput.value = state.siteTopics?.[domain] || '';
    topicInput.placeholder = getSitePlaceholder(domain);
    topicInput.setAttribute('aria-label', `Instead of thinking about for ${domain}`);

    topicInput.addEventListener('input', () => {
      clearTimeout(siteSaveTimers.get(domain));
      const timer = setTimeout(() => saveSiteTopic(domain, topicInput.value), 260);
      siteSaveTimers.set(domain, timer);
    });

    topicInput.addEventListener('blur', () => {
      clearTimeout(siteSaveTimers.get(domain));
      const currentSaved = state.siteTopics?.[domain] || '';
      if (topicInput.value.trim() !== currentSaved) {
        saveSiteTopic(domain, topicInput.value);
      }
    });

    topicInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        topicInput.blur();
      }
    });

    topicRow.append(prefix, topicInput);
    li.append(topRow, topicRow);
    siteListEl.appendChild(li);
  }
}

function updateCountdowns() {
  const now = Date.now();
  let needsFullRender = false;
  for (const badge of siteListEl.querySelectorAll('.pass-badge')) {
    const domain = badge.dataset.domain;
    const pass = activePasses[domain];
    if (!pass || pass.expiresAt <= now) {
      needsFullRender = true;
    } else {
      badge.textContent = `${formatRemaining(pass.expiresAt - now)} ×`;
    }
  }
  if (needsFullRender) {
    getActivePasses().then((passes) => {
      activePasses = passes;
      renderSiteList();
    });
  }
}

async function addDomain(raw) {
  showError('');
  const normalized = normalizeDomain(raw);
  if (!normalized) {
    showError('Enter a valid domain like x.com or reddit.com');
    return false;
  }
  if (state.sites.includes(normalized)) {
    showError(`${normalized} is already on your list`);
    return false;
  }

  state = await saveSettings({ sites: [normalized, ...state.sites] });
  siteInputEl.value = '';
  renderSiteList();
  renderCurrentSiteOffer();
  return true;
}

enabledToggleEl.addEventListener('change', async () => {
  state = await saveSettings({ enabled: enabledToggleEl.checked });
  renderEnabledState(state.enabled);
});

focusInputEl.addEventListener('input', () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    state = await saveSettings({ focusTopic: focusInputEl.value.trim() });
    updateSitePlaceholders();
    flashSaved();
  }, 260);
});

focusInputEl.addEventListener('blur', async () => {
  clearTimeout(saveTimer);
  const trimmed = focusInputEl.value.trim();
  if (state && trimmed !== state.focusTopic) {
    state = await saveSettings({ focusTopic: trimmed });
    updateSitePlaceholders();
    flashSaved();
  }
});

addSiteFormEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  await addDomain(siteInputEl.value);
});

siteInputEl.addEventListener('input', () => {
  if (errorMsgEl.classList.contains('visible')) {
    showError('');
  }
});

currentSiteBtnEl.addEventListener('click', async () => {
  if (currentTabDomain) {
    await addDomain(currentTabDomain);
  }
});

themeSegEl.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-theme]');
  if (!btn) return;
  const theme = btn.dataset.theme;
  state = await saveSettings({ theme });
  applyTheme(theme);
  renderThemeButtons(theme);
});

async function init() {
  const [settings, passes, stats, tabs] = await Promise.all([
    getSettings(),
    getActivePasses(),
    getDailyStats(),
    chrome.tabs.query({ active: true, currentWindow: true }),
  ]);

  state = settings;
  activePasses = passes;

  const activeTab = tabs[0];
  if (activeTab?.url) {
    currentTabDomain = getHostnameFromUrl(activeTab.url);
  }

  applyTheme(state.theme);
  renderThemeButtons(state.theme);
  renderEnabledState(state.enabled);
  focusInputEl.value = state.focusTopic;
  renderSiteList();
  renderCurrentSiteOffer();

  renderStatLabel(stats);

  countdownInterval = setInterval(updateCountdowns, 1000);
}

function renderStatLabel(stats) {
  const paused = Number(stats?.paused) || 0;
  const noun = paused === 1 ? 'pause' : 'pauses';
  statLabelEl.textContent = `${paused} ${noun} today`;
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.dailyStats?.newValue) {
    renderStatLabel(changes.dailyStats.newValue);
  }
});

window.addEventListener('unload', () => {
  clearInterval(countdownInterval);
});

init();
