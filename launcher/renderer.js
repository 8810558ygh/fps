'use strict';

const gameList = document.getElementById('gameList');
const gameView = document.getElementById('gameView');
const catalogStatus = document.getElementById('catalogStatus');
const downloadBar = document.getElementById('downloadBar');
const downloadTitle = document.getElementById('downloadTitle');
const downloadDetail = document.getElementById('downloadDetail');
const downloadProgress = document.getElementById('downloadProgress');
const downloadCount = document.getElementById('downloadCount');
const downloadsNavBtn = document.getElementById('downloadsNavBtn');
const refreshBtn = document.getElementById('refreshBtn');
const launcherUpdateBtn = document.getElementById('launcherUpdateBtn');
const settingsBtn = document.getElementById('settingsBtn');
const homeBtn = document.getElementById('homeBtn');
const settingsPanel = document.getElementById('settingsPanel');
const settingsCloseBtn = document.getElementById('settingsCloseBtn');
const catalogUrlInput = document.getElementById('catalogUrlInput');
const keepOldSelect = document.getElementById('keepOldSelect');
const saveSettingsBtn = document.getElementById('saveSettingsBtn');
const cancelDownloadBtn = document.getElementById('cancelDownloadBtn');
const gameSearchInput = document.getElementById('gameSearchInput');
const libraryFilters = document.getElementById('libraryFilters');
const libraryCount = document.getElementById('libraryCount');
const toast = document.getElementById('toast');

let currentState = null;
let selectedGameId = null;
let activeFilter = 'all';
let searchQuery = '';
let toastTimer = 0;

function showToast(message, isError = false) {
  toast.textContent = String(message || '');
  toast.classList.toggle('error', !!isError);
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 3200);
}

function formatSize(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(2)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${value} B`;
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function actionButton(label, className, handler) {
  const button = makeElement('button', `button ${className || ''}`.trim(), label);
  button.type = 'button';
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      await handler();
    } catch (error) {
      showToast(error?.message || String(error), true);
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

function addCoverArt(container, game) {
  if (!game.iconUrl) {
    container.textContent = Array.from(game.name || '游')[0] || '游';
    return;
  }
  const image = document.createElement('img');
  image.src = game.iconUrl;
  image.alt = '';
  image.addEventListener('error', () => {
    image.remove();
    container.textContent = Array.from(game.name || '游')[0] || '游';
  });
  container.appendChild(image);
}

function gameStateInfo(game) {
  if (game.running) {
    return { label: '运行中', detail: `正在运行 ${game.selectedVersion || ''}`, tone: 'running' };
  }
  if (game.updateAvailable && game.latestVersion) {
    return {
      label: '有可用更新',
      detail: `已安装 ${game.selectedVersion || ''} · 最新 ${game.latestVersion}`,
      tone: 'update',
    };
  }
  if (game.installed) {
    return { label: '已安装', detail: `版本 ${game.selectedVersion || '未知'}`, tone: 'installed' };
  }
  return {
    label: '未安装',
    detail: game.latestVersion ? `可安装 ${game.latestVersion}` : '等待目录信息',
    tone: 'not-installed',
  };
}

function gamesWithRuntimeState() {
  return (currentState?.games || []).map(game => ({
    ...game,
    running: currentState.runningGame?.gameId === game.id,
  }));
}

function chooseInitialGame(games) {
  if (selectedGameId && games.some(game => game.id === selectedGameId)) {
    return selectedGameId;
  }
  const preferred = games.find(game => game.running)
    || games.find(game => game.updateAvailable)
    || games.find(game => game.installed)
    || games[0];
  selectedGameId = preferred?.id || null;
  return selectedGameId;
}

function matchesLibraryFilter(game) {
  const query = searchQuery.trim().toLowerCase();
  if (query) {
    const haystack = `${game.name || ''} ${game.description || ''}`.toLowerCase();
    if (!haystack.includes(query)) return false;
  }
  if (activeFilter === 'installed') return !!game.installed;
  if (activeFilter === 'updates') return !!game.updateAvailable;
  return true;
}

function renderLibrarySidebar(games) {
  const visibleGames = games.filter(matchesLibraryFilter);
  libraryCount.textContent = String(visibleGames.length);
  libraryFilters.querySelectorAll('.filter-chip').forEach(button => {
    button.classList.toggle('active', button.dataset.filter === activeFilter);
  });

  gameList.replaceChildren();
  if (!visibleGames.length) {
    let message = '游戏目录里暂时没有游戏。';
    if (searchQuery.trim()) message = '没有找到匹配的游戏。';
    else if (activeFilter === 'installed') message = '还没有安装任何游戏。';
    else if (activeFilter === 'updates') message = '当前没有可更新的游戏。';
    gameList.appendChild(makeElement('div', 'sidebar-empty', message));
    return;
  }

  for (const game of visibleGames) {
    const info = gameStateInfo(game);
    const item = makeElement(
      'button',
      `library-game${game.id === selectedGameId ? ' active' : ''}`
    );
    item.type = 'button';
    item.dataset.gameId = game.id;
    item.setAttribute('aria-pressed', String(game.id === selectedGameId));

    const cover = makeElement('span', 'mini-cover');
    addCoverArt(cover, game);

    const copy = makeElement('span', 'library-game-copy');
    copy.append(
      makeElement('strong', '', game.name || game.id),
      makeElement('small', '', info.detail)
    );

    const stateDot = makeElement('span', `library-game-state ${info.tone}`);
    stateDot.title = info.label;
    item.append(cover, copy, stateDot);
    item.addEventListener('click', () => {
      selectedGameId = game.id;
      render();
    });
    gameList.appendChild(item);
  }
}

function appendPrimaryActions(container, game, busy) {
  if (game.running) {
    container.appendChild(actionButton(
      '停止游戏',
      'danger primary-action',
      () => window.launcherAPI.stop()
    ));
    return;
  }

  if (!game.installed && game.latestVersion) {
    const install = actionButton(
      `安装游戏${game.latestVersion ? ` · ${game.latestVersion}` : ''}`,
      'primary primary-action',
      () => window.launcherAPI.install(game.id, game.latestVersion)
    );
    install.disabled = busy;
    container.appendChild(install);
    return;
  }

  if (!game.installed) return;

  const launch = actionButton(
    `开始游戏${game.selectedVersion ? ` · ${game.selectedVersion}` : ''}`,
    'primary primary-action',
    () => window.launcherAPI.launch(game.id)
  );
  launch.disabled = !!currentState?.runningGame;
  container.appendChild(launch);

  if (game.updateAvailable && game.latestVersion) {
    const update = actionButton(
      `更新到 ${game.latestVersion}`,
      'blue',
      () => window.launcherAPI.install(game.id, game.latestVersion)
    );
    update.disabled = busy;
    container.appendChild(update);
  }
}

function renderVersionList(game) {
  const wrapper = makeElement('div', 'version-list');
  if (!game.installedVersions?.length) {
    wrapper.appendChild(makeElement('div', 'about-text', '尚未安装任何版本。'));
    return wrapper;
  }

  for (const installed of game.installedVersions) {
    const row = makeElement(
      'div',
      `version-row${installed.selected ? ' selected' : ''}`
    );
    row.appendChild(makeElement(
      'span',
      '',
      `v${installed.version} · ${formatSize(installed.sizeOnDisk)}`
    ));
    if (installed.selected) {
      row.appendChild(makeElement('span', 'version-current', '当前'));
    } else {
      const select = actionButton(
        '切换',
        'secondary',
        () => window.launcherAPI.selectVersion(game.id, installed.version)
      );
      select.disabled = !!game.running;
      row.appendChild(select);
    }
    const remove = actionButton(
      '卸载',
      'danger',
      () => window.launcherAPI.uninstallVersion(game.id, installed.version)
    );
    remove.disabled = !!game.running;
    row.appendChild(remove);
    wrapper.appendChild(row);
  }
  return wrapper;
}

function renderGameDetails(game) {
  gameView.replaceChildren();
  if (!game) {
    gameView.appendChild(makeElement(
      'div',
      'detail-empty',
      currentState?.catalogError
        ? '无法读取游戏目录，请检查网络或设置。'
        : '游戏目录里暂时没有游戏。'
    ));
    return;
  }

  const info = gameStateInfo(game);
  const latest = game.latestRelease;
  const busy = !!currentState?.activeDownload;
  const card = makeElement('article', 'game-card');

  const hero = makeElement('section', 'game-hero');
  const statusRow = makeElement('div', 'hero-status-row');
  statusRow.appendChild(makeElement('span', `status-pill ${info.tone}`, info.label));
  if (game.selectedVersion) {
    statusRow.appendChild(makeElement('span', 'status-pill', `当前版本 ${game.selectedVersion}`));
  }
  hero.appendChild(statusRow);

  const heroContent = makeElement('div', 'hero-content');
  const cover = makeElement('div', 'hero-cover');
  addCoverArt(cover, game);
  const heroCopy = makeElement('div', 'hero-copy');
  heroCopy.appendChild(makeElement('h1', '', game.name || game.id));
  heroCopy.appendChild(makeElement(
    'p',
    '',
    game.description || '这个游戏暂时没有填写介绍。'
  ));

  const meta = makeElement('div', 'hero-meta');
  meta.appendChild(makeElement(
    'span',
    '',
    `最新版本 ${game.latestVersion || '未知'}`
  ));
  if (latest?.size) meta.appendChild(makeElement('span', '', `游戏包 ${formatSize(latest.size)}`));
  if (installedSize(game) > 0) {
    meta.appendChild(makeElement('span', '', `本地占用 ${formatSize(installedSize(game))}`));
  }
  heroCopy.appendChild(meta);
  heroContent.append(cover, heroCopy);
  hero.appendChild(heroContent);
  card.appendChild(hero);

  const toolbar = makeElement('section', 'detail-toolbar');
  const actions = makeElement('div', 'action-row');
  appendPrimaryActions(actions, game, busy);
  const facts = makeElement('div', 'toolbar-facts');
  facts.appendChild(makeFact('最新版本', game.latestVersion || '—'));
  facts.appendChild(makeFact('当前版本', game.selectedVersion || '未安装'));
  facts.appendChild(makeFact('更新包', latest?.size ? formatSize(latest.size) : '—'));
  toolbar.append(actions, facts);
  card.appendChild(toolbar);

  const detailGrid = makeElement('div', 'detail-grid');
  const about = makeElement('section', 'about-panel');
  const aboutHeading = makeElement('div', 'panel-heading');
  aboutHeading.appendChild(makeElement('h2', '', '最新动态'));
  aboutHeading.appendChild(makeElement(
    'span',
    'release-label',
    game.latestVersion ? `VERSION ${game.latestVersion}` : 'RELEASE NOTES'
  ));
  about.appendChild(aboutHeading);
  about.appendChild(makeElement(
    'p',
    'about-text',
    game.description || '这个游戏暂时没有填写介绍。'
  ));
  const notes = makeElement('ul', 'release-notes');
  for (const note of latest?.releaseNotes || []) {
    notes.appendChild(makeElement('li', '', note));
  }
  about.appendChild(notes);

  const management = makeElement('aside', 'management-panel');
  management.appendChild(makeElement('h2', '', '版本管理'));
  management.appendChild(makeElement('div', 'installed-heading', '已安装版本'));
  management.appendChild(renderVersionList(game));

  const managementActions = makeElement('div', 'management-actions');
  if (game.previousVersion && game.previousVersion !== game.selectedVersion) {
    const rollback = actionButton(
      `回退到 ${game.previousVersion}`,
      'secondary',
      () => window.launcherAPI.rollback(game.id)
    );
    rollback.disabled = !!game.running;
    managementActions.appendChild(rollback);
  }
  managementActions.appendChild(actionButton(
    '打开游戏目录',
    'secondary',
    async () => {
      const result = await window.launcherAPI.openFolder('games');
      if (!result?.ok) throw new Error(result?.message || '无法打开游戏目录');
    }
  ));
  management.appendChild(managementActions);

  detailGrid.append(about, management);
  card.appendChild(detailGrid);
  gameView.appendChild(card);
}

function installedSize(game) {
  return (game.installedVersions || []).reduce(
    (total, item) => total + (Number(item.sizeOnDisk) || 0),
    0
  );
}

function makeFact(label, value) {
  const fact = makeElement('div', 'fact');
  fact.append(makeElement('span', '', label), makeElement('strong', '', value));
  return fact;
}

function renderDownloadBar() {
  const active = currentState?.activeDownload;
  downloadBar.hidden = !active;
  downloadCount.hidden = !active;
  downloadCount.textContent = active ? '1' : '0';
  if (!active) return;

  const game = currentState.games.find(item => item.id === active.gameId);
  downloadTitle.textContent = active.kind === 'launcher'
    ? `ygh启动器 ${active.version || ''}`
    : (active.gameId
      ? `${game?.name || active.gameId} ${active.version || ''}`
      : active.runtimeId || 'Electron 运行时');
  downloadDetail.textContent = `${active.message || '正在下载'} · `
    + `${formatSize(active.received)} / ${formatSize(active.total)} · `
    + `${Number(active.percent || 0).toFixed(1)}%`;
  downloadProgress.style.width = `${Math.max(0, Math.min(100, Number(active.percent) || 0))}%`;
}

function render() {
  if (!currentState) return;
  const status = currentState.catalogError
    ? `目录更新失败：${currentState.catalogError}`
    : (currentState.catalogUpdatedAt
      ? `目录已刷新 · 启动器 ${currentState.launcherVersion}`
      : `启动器 ${currentState.launcherVersion}`);
  catalogStatus.textContent = status;
  catalogUrlInput.value = currentState.catalogUrl || '';
  keepOldSelect.value = String(currentState.settings?.keepOldVersions || 0);

  const games = gamesWithRuntimeState();
  chooseInitialGame(games);
  const selected = games.find(game => game.id === selectedGameId) || null;
  renderLibrarySidebar(games);
  renderGameDetails(selected);
  renderDownloadBar();

  const active = currentState.activeDownload;
  refreshBtn.disabled = !!active;
  const launcherUpdate = currentState.launcherUpdate;
  launcherUpdateBtn.hidden = !launcherUpdate?.available;
  launcherUpdateBtn.textContent = launcherUpdate?.available
    ? `更新到 ${launcherUpdate.version}`
    : '启动器更新';
}

gameSearchInput.addEventListener('input', () => {
  searchQuery = gameSearchInput.value;
  render();
});

libraryFilters.addEventListener('click', event => {
  const button = event.target.closest('.filter-chip');
  if (!button) return;
  activeFilter = button.dataset.filter || 'all';
  render();
});

downloadsNavBtn.addEventListener('click', () => {
  const active = currentState?.activeDownload;
  if (!active) {
    showToast('当前没有下载任务');
    return;
  }
  showToast(`${downloadTitle.textContent} · ${Number(active.percent || 0).toFixed(1)}%`);
});

homeBtn.addEventListener('click', () => {
  const games = gamesWithRuntimeState();
  selectedGameId = games.find(game => game.running)?.id
    || games.find(game => game.installed)?.id
    || games[0]?.id
    || null;
  closeSettings();
  render();
});

refreshBtn.addEventListener('click', async () => {
  refreshBtn.disabled = true;
  try {
    currentState = await window.launcherAPI.refresh();
    render();
    showToast('游戏目录已更新');
  } catch (error) {
    showToast(error?.message || String(error), true);
  } finally {
    refreshBtn.disabled = false;
  }
});

launcherUpdateBtn.addEventListener('click', async () => {
  launcherUpdateBtn.disabled = true;
  try {
    const result = await window.launcherAPI.downloadLauncherUpdate();
    showToast(result.opened
      ? '启动器安装程序已打开'
      : `安装程序已下载：${result.path}`);
  } catch (error) {
    showToast(error?.message || String(error), true);
  } finally {
    launcherUpdateBtn.disabled = false;
  }
});

function openSettings() {
  settingsPanel.hidden = false;
  settingsCloseBtn.focus();
}

function closeSettings() {
  settingsPanel.hidden = true;
}

settingsBtn.addEventListener('click', openSettings);
settingsCloseBtn.addEventListener('click', closeSettings);
settingsPanel.querySelector('[data-close-settings]')?.addEventListener('click', closeSettings);

saveSettingsBtn.addEventListener('click', async () => {
  try {
    await window.launcherAPI.updateSettings({
      catalogUrl: catalogUrlInput.value.trim(),
      keepOldVersions: Number(keepOldSelect.value),
    });
    showToast('设置已保存');
    closeSettings();
  } catch (error) {
    showToast(error?.message || String(error), true);
  }
});

cancelDownloadBtn.addEventListener('click', () => {
  window.launcherAPI.cancelDownload();
});

document.querySelectorAll('.open-folder').forEach(button => {
  button.addEventListener('click', async () => {
    const result = await window.launcherAPI.openFolder(button.dataset.folder);
    if (!result?.ok) showToast(result?.message || '无法打开目录', true);
  });
});

window.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !settingsPanel.hidden) closeSettings();
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
    event.preventDefault();
    gameSearchInput.focus();
    gameSearchInput.select();
  }
});

window.launcherAPI.onState(state => {
  currentState = state;
  render();
});

window.launcherAPI.onGameExit(payload => {
  if (payload?.code) {
    showToast(
      payload.canRollback
        ? `游戏异常退出（${payload.code}），可在版本管理中回退`
        : `游戏已退出（代码 ${payload.code}）`,
      true
    );
  } else {
    showToast('游戏已退出');
  }
});

window.launcherAPI.onGameError(payload => {
  showToast(payload?.message || '游戏启动失败', true);
});

window.launcherAPI.getState().then(state => {
  currentState = state;
  render();
});
