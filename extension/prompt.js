import {
  ILLUSTRATIONS,
  PASS_DURATIONS,
  getSettings,
  saveSettings,
  getTopicForSite,
  getDailyStats,
  applyTheme,
  normalizeDomain,
} from './shared.js';

const params = new URLSearchParams(window.location.search);
const targetUrl = params.get('url') || '';
const rawSite = params.get('site') || 'x.com';
const site = normalizeDomain(rawSite) || rawSite;

const shellEl = document.getElementById('shell');
const artSpotBtnEl = document.getElementById('artSpotBtn');
const artSpotImgEl = document.getElementById('artSpotImg');
const siteBadgeEl = document.getElementById('siteBadge');
const siteNameEl = document.getElementById('siteName');
const topicTriggerEl = document.getElementById('topicTrigger');
const topicEditorWrapEl = document.getElementById('topicEditorWrap');
const topicFormEl = document.getElementById('topicForm');
const topicScopeBadgeEl = document.getElementById('topicScopeBadge');
const topicInputEl = document.getElementById('topicInput');
const editTopicLinkEl = document.getElementById('editTopicLink');
const editHintSiteEl = document.getElementById('editHintSite');
const editHintEl = document.getElementById('editHint');
const refocusBtnEl = document.getElementById('refocusBtn');
const refocusLabelEl = document.getElementById('refocusLabel');
const proceedToggleEl = document.getElementById('proceedToggle');
const proceedLabelEl = document.getElementById('proceedLabel');
const durationRowEl = document.getElementById('durationRow');
const statTextEl = document.getElementById('statText');
const targetPreviewEl = document.getElementById('targetPreview');
const themeBtnEl = document.getElementById('themeBtn');

let currentSettings = null;
let currentArtIndex = 0;
let isEditingTopic = false;
let isBusy = false;

function showIllustration(index, animate = false) {
  if (!ILLUSTRATIONS.length) return;
  currentArtIndex = ((index % ILLUSTRATIONS.length) + ILLUSTRATIONS.length) % ILLUSTRATIONS.length;
  const item = ILLUSTRATIONS[currentArtIndex];
  const src = typeof chrome !== 'undefined' && chrome.runtime?.getURL
    ? chrome.runtime.getURL(item.file)
    : item.file;

  if (!animate) {
    artSpotImgEl.src = src;
    artSpotImgEl.alt = item.alt;
    return;
  }

  artSpotImgEl.classList.add('fading');
  setTimeout(() => {
    artSpotImgEl.src = src;
    artSpotImgEl.alt = item.alt;
    artSpotImgEl.classList.remove('fading');
  }, 160);
}

async function pickInitialIllustration() {
  if (!ILLUSTRATIONS.length) return;
  try {
    const { lastIllustrationIndex = -1 } = await chrome.storage.local.get({ lastIllustrationIndex: -1 });
    let nextIndex = Math.floor(Math.random() * ILLUSTRATIONS.length);
    if (ILLUSTRATIONS.length > 1 && nextIndex === lastIllustrationIndex) {
      nextIndex = (nextIndex + 1) % ILLUSTRATIONS.length;
    }
    showIllustration(nextIndex, false);
    await chrome.storage.local.set({ lastIllustrationIndex: nextIndex });
  } catch {
    showIllustration(0, false);
  }
}

function renderTopic(settings) {
  const { topic } = getTopicForSite(settings, site);
  if (topic) {
    topicTriggerEl.textContent = topic;
    topicTriggerEl.classList.remove('empty');
  } else {
    topicTriggerEl.textContent = 'what matters most';
    topicTriggerEl.classList.add('empty');
  }
}

function renderStats(stats) {
  if (!stats || stats.paused === 0) {
    statTextEl.textContent = 'Every pause is a quiet win';
    return;
  }
  const noun = stats.paused === 1 ? 'mindful pause' : 'mindful pauses';
  statTextEl.textContent = `${stats.paused} ${noun} today`;
}

function openTopicEditor() {
  isEditingTopic = true;
  topicEditorWrapEl.classList.add('open');
  editHintEl.style.visibility = 'hidden';
  const siteOverride = currentSettings?.siteTopics?.[site] || '';
  topicInputEl.value = siteOverride;
  topicInputEl.placeholder = currentSettings?.focusTopic
    ? `Default: ${currentSettings.focusTopic}`
    : `Instead of ${site}, think about…`;
  topicInputEl.focus();
  topicInputEl.select();
}

function closeTopicEditor() {
  isEditingTopic = false;
  topicEditorWrapEl.classList.remove('open');
  editHintEl.style.visibility = 'visible';
}

async function handleSaveTopic(event) {
  event.preventDefault();
  const value = topicInputEl.value.trim();
  const nextSiteTopics = { ...(currentSettings?.siteTopics || {}) };
  if (value) {
    nextSiteTopics[site] = value;
  } else {
    delete nextSiteTopics[site];
  }
  currentSettings = await saveSettings({ siteTopics: nextSiteTopics });
  renderTopic(currentSettings);
  closeTopicEditor();
}

async function handleRefocus() {
  if (isBusy) return;
  isBusy = true;
  shellEl.classList.add('leaving');

  setTimeout(async () => {
    try {
      await chrome.runtime.sendMessage({ type: 'REFOCUS_TAB' });
    } catch {
      window.close();
    }
  }, 190);
}

async function handleProceed(durationMs) {
  if (isBusy || !targetUrl) return;
  isBusy = true;
  shellEl.classList.add('leaving');

  try {
    await chrome.runtime.sendMessage({
      type: 'GRANT_PASS',
      domain: site,
      durationMs,
    });
  } catch {
    // Proceed anyway if message fails
  }

  setTimeout(() => {
    window.location.replace(targetUrl);
  }, 150);
}

function buildDurationButtons() {
  for (const option of PASS_DURATIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'duration-pill';
    btn.textContent = option.label;
    btn.addEventListener('click', () => handleProceed(option.ms));
    durationRowEl.appendChild(btn);
  }
}

async function cycleTheme() {
  const order = ['auto', 'dark', 'light'];
  const current = currentSettings?.theme || 'auto';
  const next = order[(order.indexOf(current) + 1) % order.length];
  currentSettings = await saveSettings({ theme: next });
  applyTheme(next);
  themeBtnEl.title = `Theme: ${next}`;
}

async function init() {
  document.title = `Pause — ${site}`;
  siteBadgeEl.textContent = site;
  siteNameEl.textContent = site;
  topicScopeBadgeEl.textContent = site;
  editHintSiteEl.textContent = site;
  proceedLabelEl.textContent = `Continue to ${site} anyway`;

  if (targetUrl) {
    try {
      const parsed = new URL(targetUrl);
      const displayPath = parsed.pathname === '/' ? '' : parsed.pathname;
      targetPreviewEl.textContent = `${parsed.hostname}${displayPath}`;
    } catch {
      targetPreviewEl.textContent = targetUrl;
    }
  } else {
    proceedToggleEl.style.display = 'none';
  }

  buildDurationButtons();
  pickInitialIllustration();

  const [settings, stats, tabContext] = await Promise.all([
    getSettings(),
    getDailyStats(),
    chrome.runtime.sendMessage({ type: 'GET_TAB_CONTEXT' }).catch(() => ({ hasPreviousPage: false })),
  ]);

  currentSettings = settings;
  applyTheme(settings.theme);
  themeBtnEl.title = `Theme: ${settings.theme}`;
  renderTopic(settings);
  renderStats(stats);

  if (tabContext?.hasPreviousPage) {
    refocusLabelEl.textContent = 'Go back & refocus';
  }

  // If neither a site-specific nor default focus topic is set yet, open the editor gently
  if (!getTopicForSite(settings, site).topic) {
    openTopicEditor();
  }
}

artSpotBtnEl.addEventListener('click', async () => {
  showIllustration(currentArtIndex + 1, true);
  try {
    await chrome.storage.local.set({ lastIllustrationIndex: currentArtIndex });
  } catch {
    // ignore
  }
});

topicTriggerEl.addEventListener('click', openTopicEditor);
editTopicLinkEl.addEventListener('click', openTopicEditor);
topicFormEl.addEventListener('submit', handleSaveTopic);
refocusBtnEl.addEventListener('click', handleRefocus);
themeBtnEl.addEventListener('click', cycleTheme);

proceedToggleEl.addEventListener('click', () => {
  const isOpen = durationRowEl.classList.toggle('open');
  proceedToggleEl.setAttribute('aria-expanded', String(isOpen));
});

// Keyboard shortcuts: Enter/Escape to refocus when not typing
document.addEventListener('keydown', (e) => {
  if (isEditingTopic) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeTopicEditor();
    }
    return;
  }

  if (e.key === 'Escape') {
    e.preventDefault();
    handleRefocus();
  } else if (e.key === 'Enter' && document.activeElement === document.body) {
    e.preventDefault();
    handleRefocus();
  }
});

// Sync live if settings or stats change while prompt is open
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.dailyStats?.newValue) {
    renderStats(changes.dailyStats.newValue);
    return;
  }
  if (area !== 'sync') return;
  if (changes.focusTopic || changes.siteTopics) {
    if (currentSettings) {
      if (changes.focusTopic) currentSettings.focusTopic = changes.focusTopic.newValue || '';
      if (changes.siteTopics) currentSettings.siteTopics = changes.siteTopics.newValue || {};
    }
    if (!isEditingTopic && currentSettings) {
      renderTopic(currentSettings);
    }
  }
  if (changes.theme) {
    if (currentSettings) currentSettings.theme = changes.theme.newValue || 'auto';
    applyTheme(changes.theme.newValue || 'auto');
  }
});

init();
