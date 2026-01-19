// State
let sessionId = null;
let ws = null;
let isGenerating = false;
let isPaused = false;
let keywords = [];
let customPrompt = '';
let currentDirectionId = null;

// Tinder-style state
let nameQueue = [];          // Queue of names to show
let currentName = null;      // Currently displayed name
let gemerktList = [];        // "Remembered" names (intermediate)
let selectedGemerktIndex = -1; // Selected item in gemerkt list
let ratedCount = 0;          // Number of names rated in this session
let undoStack = [];          // Stack of recently dismissed names for undo

// Review system state
let namesSinceLastReview = 0;
const REVIEW_PROBABILITY = 0.18;
const REVIEW_COOLDOWN = 5;
const MIN_GEMERKT_FOR_REVIEW = 3;

// Token usage state
let totalTokens = 0;

// DOM Elements
const keywordInput = document.getElementById('keyword-input');
const keywordsList = document.getElementById('keywords-list');
const keywordsToggle = document.getElementById('keywords-toggle');
const keywordsExpanded = document.getElementById('keywords-expanded');
const keywordsCountEl = document.getElementById('keywords-count');
const promptToggle = document.getElementById('prompt-toggle');
const promptSection = document.getElementById('prompt-section');
const customPromptEl = document.getElementById('custom-prompt');
const promptSaveBtn = document.getElementById('prompt-save-btn');
const pauseBtn = document.getElementById('pause-btn');
const statusIndicator = document.getElementById('status-indicator');
const directionModal = document.getElementById('direction-modal');
const directionText = document.getElementById('direction-text');
const acceptDirectionBtn = document.getElementById('accept-direction-btn');
const rejectDirectionBtn = document.getElementById('reject-direction-btn');
const continueBtn = document.getElementById('continue-btn');
const researchSection = document.getElementById('research-section');
const researchResults = document.getElementById('research-results');

// Tinder-style elements
const nameCard = document.getElementById('name-card');
const loadingIndicator = document.getElementById('loading-indicator');
const currentNameContent = document.getElementById('current-name-content');
const currentNameEl = document.getElementById('current-name');
const currentReasoningEl = document.getElementById('current-reasoning');
const rejectBtn = document.getElementById('reject-btn');
const acceptBtn = document.getElementById('accept-btn');
const gemerktList_el = document.getElementById('gemerkt-list');
const favoritesList = document.getElementById('favorites-list');
const gemerktCount = document.getElementById('gemerkt-count');
const favoritenCount = document.getElementById('favoriten-count');
const progressFill = document.getElementById('progress-fill');
const progressText = document.getElementById('progress-text');
const tokenCountEl = document.getElementById('token-count');

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
  await initSession();
  await migrateGemerktToDatabase();
  await loadGemerktFromServer();
  loadCustomPrompt();
  loadTokenUsage();
  connectWebSocket();
  setupEventListeners();
  setupKeyboardNavigation();
});

// Session Management
async function initSession() {
  const storedSessionId = localStorage.getItem('sessionId');

  if (storedSessionId) {
    const response = await fetch(`/api/sessions/${storedSessionId}`);
    if (response.ok) {
      const session = await response.json();
      sessionId = session.id;
      keywords = session.context_keywords || [];
      customPrompt = session.custom_prompt || '';
      renderKeywords();
      await loadFavorites();
      return;
    }
  }

  const response = await fetch('/api/sessions', { method: 'POST' });
  const session = await response.json();
  sessionId = session.id;
  localStorage.setItem('sessionId', sessionId);
}

async function loadFavorites() {
  const response = await fetch(`/api/sessions/${sessionId}/favorites`);
  const favorites = await response.json();
  renderFavorites(favorites);
}

// Token Usage
async function loadTokenUsage() {
  if (!sessionId) return;
  try {
    const response = await fetch(`/api/sessions/${sessionId}/tokens`);
    const data = await response.json();
    totalTokens = data.total?.total_tokens || 0;
    updateTokenDisplay();
  } catch (e) {
    console.error('Failed to load token usage:', e);
  }
}

function updateTokenDisplay() {
  tokenCountEl.textContent = formatTokenCount(totalTokens);
}

function formatTokenCount(count) {
  if (count >= 1000000) {
    return (count / 1000000).toFixed(1) + 'M';
  } else if (count >= 1000) {
    return (count / 1000).toFixed(1) + 'K';
  }
  return count.toString();
}

// Gemerkt Migration and API
async function migrateGemerktToDatabase() {
  const localData = localStorage.getItem(`gemerkt_${sessionId}`);
  if (!localData) return;

  let items;
  try {
    items = JSON.parse(localData);
  } catch (e) {
    return;
  }

  if (!items || items.length === 0) return;

  // Check if DB already has items (already migrated)
  try {
    const response = await fetch(`/api/sessions/${sessionId}/gemerkt`);
    const dbItems = await response.json();
    if (dbItems.length > 0) return; // Already migrated
  } catch (e) {
    console.error('Failed to check existing gemerkt items:', e);
    return;
  }

  // Migrate items to DB
  for (const item of items) {
    try {
      await fetch(`/api/sessions/${sessionId}/gemerkt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: item.name,
          reasoning: item.reasoning,
          score: item.score || 0
        })
      });
    } catch (e) {
      console.error('Failed to migrate gemerkt item:', e);
    }
  }

  // localStorage remains as backup (not deleted)
  console.log(`Migrated ${items.length} gemerkt items to database`);
}

async function loadGemerktFromServer() {
  try {
    const response = await fetch(`/api/sessions/${sessionId}/gemerkt`);
    const items = await response.json();
    gemerktList = items;
    renderGemerktList();
    return items;
  } catch (e) {
    console.error('Failed to load gemerkt from server:', e);
    gemerktList = [];
    renderGemerktList();
    return [];
  }
}

async function addGemerktToServer(name, reasoning) {
  try {
    const response = await fetch(`/api/sessions/${sessionId}/gemerkt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, reasoning, score: 0 })
    });
    const item = await response.json();
    return item;
  } catch (e) {
    console.error('Failed to add gemerkt to server:', e);
    return null;
  }
}

async function updateGemerktOnServer(id, score, permanent) {
  try {
    const response = await fetch(`/api/gemerkt/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ score, permanent })
    });
    return await response.json();
  } catch (e) {
    console.error('Failed to update gemerkt on server:', e);
    return null;
  }
}

async function deleteGemerktFromServer(id) {
  try {
    await fetch(`/api/gemerkt/${id}`, { method: 'DELETE' });
    return true;
  } catch (e) {
    console.error('Failed to delete gemerkt from server:', e);
    return false;
  }
}

// Backup to localStorage (called after server operations)
function saveGemerktToStorage() {
  localStorage.setItem(`gemerkt_${sessionId}`, JSON.stringify(gemerktList));
}

// WebSocket
function connectWebSocket() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${protocol}//${window.location.host}`);

  ws.onopen = () => {
    ws.send(JSON.stringify({ type: 'join_session', sessionId }));
    // Auto-start generation
    setTimeout(() => {
      if (!isGenerating && !isPaused) {
        startGeneration();
      }
    }, 500);
  };

  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    handleWebSocketMessage(message);
  };

  ws.onclose = () => {
    setTimeout(connectWebSocket, 3000);
  };
}

function handleWebSocketMessage(message) {
  switch (message.type) {
    case 'joined':
      console.log('Connected to session:', message.data.sessionId);
      break;

    case 'names_generated':
      const { names } = message.data;
      names.forEach(n => nameQueue.push({ type: 'name', name: n.name, reasoning: n.reasoning }));
      requestPending = false;
      // Show first name if none is displayed
      if (!currentName) {
        showNextName();
      }
      break;

    case 'direction_card':
      // Add direction as swipable card in queue
      nameQueue.push({
        type: 'direction',
        id: message.data.id,
        name: 'NEUE RICHTUNG?',
        reasoning: message.data.suggestion
      });
      // Show immediately if nothing displayed
      if (!currentName) {
        showNextName();
      }
      break;

    case 'direction_suggested':
      // Legacy modal - ignore now
      break;

    case 'token_update':
      totalTokens = message.data.totalTokens || 0;
      updateTokenDisplay();
      break;

    case 'error':
      console.error('Server error:', message.data.message);
      setStatus('ERROR', '');
      break;
  }
}

// Event Listeners
function setupEventListeners() {
  // Keywords - add on Enter
  keywordInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addKeyword();
    }
  });

  // Keywords toggle
  keywordsToggle.addEventListener('click', toggleKeywords);

  // Prompt toggle and save
  promptToggle.addEventListener('click', togglePrompt);
  promptSaveBtn.addEventListener('click', saveCustomPrompt);

  // Pause/Resume
  pauseBtn.addEventListener('click', togglePause);

  // Direction modal
  acceptDirectionBtn.addEventListener('click', () => respondToDirection(true));
  rejectDirectionBtn.addEventListener('click', () => respondToDirection(false));
  continueBtn.addEventListener('click', continueGeneration);

  // Tinder buttons
  rejectBtn.addEventListener('click', () => rejectCurrentName());
  acceptBtn.addEventListener('click', () => acceptCurrentName());
}

// Keyboard Navigation
function setupKeyboardNavigation() {
  document.addEventListener('keydown', (e) => {
    // Ignore if typing in input
    if (e.target.tagName === 'INPUT') {
      // K opens keyword input
      if (e.key === 'Escape') {
        e.target.blur();
      }
      return;
    }

    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        rejectCurrentName();
        break;

      case 'ArrowRight':
        e.preventDefault();
        acceptCurrentName();
        break;

      case 'ArrowUp':
        e.preventDefault();
        navigateGemerktList(-1);
        break;

      case 'ArrowDown':
        e.preventDefault();
        navigateGemerktList(1);
        break;

      case 'Enter':
        e.preventDefault();
        promoteSelectedToFavorite();
        break;

      case 'Backspace':
        e.preventDefault();
        removeSelectedFromGemerkt();
        break;

      case 'k':
      case 'K':
        e.preventDefault();
        if (keywordsCollapsed) {
          toggleKeywords();
        } else {
          keywordInput.focus();
        }
        break;

      case 'z':
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          undoLastDismiss();
        }
        break;
    }
  });
}

// Name Display (Tinder-style)
let requestPending = false;

function showNextName() {
  // Check for review card injection
  const reviewCandidate = getReviewCandidate();
  if (reviewCandidate) {
    currentName = reviewCandidate;
    namesSinceLastReview = 0;
    displayCurrentName();
    return;
  }

  if (nameQueue.length === 0) {
    currentName = null;
    showLoading();
    // Request more names if not already pending
    if (!requestPending && isGenerating && !isPaused) {
      requestPending = true;
      requestMoreNames();
      // Retry after timeout if still empty
      setTimeout(() => {
        requestPending = false;
        if (nameQueue.length === 0 && !currentName && isGenerating && !isPaused) {
          showNextName();
        }
      }, 3000);
    }
    return;
  }

  namesSinceLastReview++;
  currentName = nameQueue.shift();
  displayCurrentName();
}

// Review system: select a candidate for re-rating
function getReviewCandidate() {
  // Get non-permanent items
  const reviewableItems = gemerktList.filter(item => !item.permanent);

  // Conditions for showing a review card
  if (reviewableItems.length < MIN_GEMERKT_FOR_REVIEW) return null;
  if (namesSinceLastReview < REVIEW_COOLDOWN) return null;
  if (Math.random() > REVIEW_PROBABILITY) return null;

  // Select item: prefer lower scores and older items
  // Sort by score (ascending), then by created_at (ascending = older first)
  const sorted = [...reviewableItems].sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    return new Date(a.created_at) - new Date(b.created_at);
  });

  const candidate = sorted[0];

  return {
    type: 'gemerkt_review',
    id: candidate.id,
    name: candidate.name,
    reasoning: candidate.reasoning,
    score: candidate.score
  };
}

function displayCurrentName() {
  if (!currentName) {
    showLoading();
    return;
  }

  loadingIndicator.style.display = 'none';
  currentNameContent.style.display = 'block';
  currentNameEl.textContent = currentName.name;

  // Style differently based on card type
  nameCard.classList.remove('direction-card', 'review-card');

  if (currentName.type === 'direction') {
    nameCard.classList.add('direction-card');
    currentReasoningEl.textContent = currentName.reasoning;
    rejectBtn.querySelector('.label').textContent = 'NEIN';
    acceptBtn.querySelector('.label').textContent = 'JA';
  } else if (currentName.type === 'gemerkt_review') {
    nameCard.classList.add('review-card');
    const scoreDisplay = currentName.score > 0 ? `+${currentName.score}` : currentName.score;
    currentReasoningEl.innerHTML = `<span class="review-score">[Score: ${scoreDisplay}]</span><br>${escapeHtml(currentName.reasoning)}`;
    rejectBtn.querySelector('.label').textContent = '-1';
    acceptBtn.querySelector('.label').textContent = '+1';
  } else {
    currentReasoningEl.textContent = currentName.reasoning;
    rejectBtn.querySelector('.label').textContent = 'NEIN';
    acceptBtn.querySelector('.label').textContent = 'MERKEN';
  }

  // Fade in animation
  nameCard.classList.remove('swipe-left', 'swipe-right');
  nameCard.classList.add('fade-in');
  setTimeout(() => nameCard.classList.remove('fade-in'), 200);
}

function showLoading() {
  loadingIndicator.style.display = 'flex';
  currentNameContent.style.display = 'none';
}

async function rejectCurrentName() {
  if (!currentName) return;

  // Handle different card types
  if (currentName.type === 'direction') {
    respondToDirection(currentName.id, false);
  } else if (currentName.type === 'gemerkt_review') {
    // Review card: decrease score
    const newScore = currentName.score - 1;
    if (newScore <= -3) {
      // Remove from gemerkt
      await deleteGemerktFromServer(currentName.id);
      gemerktList = gemerktList.filter(item => item.id !== currentName.id);
    } else {
      // Update score
      await updateGemerktOnServer(currentName.id, newScore, false);
      const item = gemerktList.find(item => item.id === currentName.id);
      if (item) item.score = newScore;
    }
    renderGemerktList();
    saveGemerktToStorage();
  } else {
    // Regular name: save to undo stack
    undoStack.push(currentName);
    if (undoStack.length > 20) undoStack.shift();

    // Mark as rejected on server (for LLM context)
    markNameStatus(currentName.name, 'reject');

    ratedCount++;
    updateProgress();
  }

  // Animate
  nameCard.classList.add('swipe-left');

  // Proactively request more names when queue is running low
  checkAndRequestMoreNames();

  setTimeout(() => {
    showNextName();
  }, 200);
}

async function acceptCurrentName() {
  if (!currentName) return;

  // Handle different card types
  if (currentName.type === 'direction') {
    respondToDirection(currentName.id, true);
  } else if (currentName.type === 'gemerkt_review') {
    // Review card: increase score
    const newScore = currentName.score + 1;
    const permanent = newScore >= 3;
    await updateGemerktOnServer(currentName.id, newScore, permanent);
    const item = gemerktList.find(item => item.id === currentName.id);
    if (item) {
      item.score = newScore;
      item.permanent = permanent;
    }
    renderGemerktList();
    saveGemerktToStorage();
  } else {
    // Regular name: add to gemerkt via API
    const item = await addGemerktToServer(currentName.name, currentName.reasoning);
    if (item) {
      gemerktList.unshift(item); // Add to beginning (newest first)
      renderGemerktList();
      saveGemerktToStorage();
    }

    // Mark as accepted on server (for LLM context)
    markNameStatus(currentName.name, 'accept');

    ratedCount++;
    updateProgress();
  }

  // Animate
  nameCard.classList.add('swipe-right');

  // Proactively request more names when queue is running low
  checkAndRequestMoreNames();

  setTimeout(() => {
    showNextName();
  }, 200);
}

// Send name status to server for LLM learning
function markNameStatus(name, status) {
  fetch(`/api/sessions/${sessionId}/${status}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name })
  }).catch(err => console.error('Failed to mark name status:', err));
}

function respondToDirection(id, accepted) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: 'respond_direction',
      id: id,
      accepted: accepted
    }));
  }
}

// Request more names when queue is running low (at 8 remaining)
function checkAndRequestMoreNames() {
  if (nameQueue.length < 8 && isGenerating && !isPaused) {
    requestMoreNames();
  }
}

function undoLastDismiss() {
  if (undoStack.length === 0) return;

  const restored = undoStack.pop();

  // Put current name back in queue if there is one
  if (currentName) {
    nameQueue.unshift(currentName);
  }

  currentName = restored;
  displayCurrentName();

  ratedCount = Math.max(0, ratedCount - 1);
  updateProgress();
}

// Gemerkt List Navigation
function navigateGemerktList(direction) {
  if (gemerktList.length === 0) return;

  if (selectedGemerktIndex === -1) {
    selectedGemerktIndex = direction > 0 ? 0 : gemerktList.length - 1;
  } else {
    selectedGemerktIndex += direction;
    if (selectedGemerktIndex < 0) selectedGemerktIndex = gemerktList.length - 1;
    if (selectedGemerktIndex >= gemerktList.length) selectedGemerktIndex = 0;
  }

  renderGemerktList();
}

async function promoteSelectedToFavorite() {
  if (selectedGemerktIndex === -1 || gemerktList.length === 0) return;

  const item = gemerktList[selectedGemerktIndex];
  addToFavorites(item.name, item.reasoning);

  // Remove from gemerkt (both DB and local)
  await deleteGemerktFromServer(item.id);
  gemerktList.splice(selectedGemerktIndex, 1);
  selectedGemerktIndex = Math.min(selectedGemerktIndex, gemerktList.length - 1);
  if (gemerktList.length === 0) selectedGemerktIndex = -1;

  renderGemerktList();
  saveGemerktToStorage();
}

async function removeSelectedFromGemerkt() {
  if (selectedGemerktIndex === -1 || gemerktList.length === 0) return;

  const item = gemerktList[selectedGemerktIndex];
  await deleteGemerktFromServer(item.id);
  gemerktList.splice(selectedGemerktIndex, 1);
  selectedGemerktIndex = Math.min(selectedGemerktIndex, gemerktList.length - 1);
  if (gemerktList.length === 0) selectedGemerktIndex = -1;

  renderGemerktList();
  saveGemerktToStorage();
}

function renderGemerktList() {
  gemerktCount.textContent = gemerktList.length;

  if (gemerktList.length === 0) {
    gemerktList_el.innerHTML = '<p class="placeholder">-</p>';
    return;
  }

  gemerktList_el.innerHTML = gemerktList.map((item, index) => {
    // Score display
    let scoreHtml = '';
    if (item.permanent) {
      scoreHtml = '<span class="list-item-score permanent">★</span>';
    } else if (item.score !== 0) {
      const scoreClass = item.score > 0 ? 'positive' : 'negative';
      const scoreText = item.score > 0 ? `+${item.score}` : item.score;
      scoreHtml = `<span class="list-item-score ${scoreClass}">[${scoreText}]</span>`;
    }

    return `
      <div class="list-item ${index === selectedGemerktIndex ? 'selected' : ''}"
           onclick="selectGemerktItem(${index})"
           ondblclick="promoteGemerktItem(${index})">
        <span class="list-item-name">${escapeHtml(item.name)}${scoreHtml}</span>
        <div class="list-item-actions">
          <button onclick="promoteGemerktItem(${index}); event.stopPropagation();">[+]</button>
          <button onclick="removeGemerktItem(${index}); event.stopPropagation();">[x]</button>
        </div>
      </div>
    `;
  }).join('');
}

function selectGemerktItem(index) {
  selectedGemerktIndex = index;
  renderGemerktList();
}

async function promoteGemerktItem(index) {
  const item = gemerktList[index];
  addToFavorites(item.name, item.reasoning);
  await deleteGemerktFromServer(item.id);
  gemerktList.splice(index, 1);
  if (selectedGemerktIndex >= gemerktList.length) {
    selectedGemerktIndex = gemerktList.length - 1;
  }
  renderGemerktList();
  saveGemerktToStorage();
}

async function removeGemerktItem(index) {
  const item = gemerktList[index];
  await deleteGemerktFromServer(item.id);
  gemerktList.splice(index, 1);
  if (selectedGemerktIndex >= gemerktList.length) {
    selectedGemerktIndex = gemerktList.length - 1;
  }
  renderGemerktList();
  saveGemerktToStorage();
}

// Progress
function updateProgress() {
  const maxDisplay = 50;
  const percentage = Math.min((ratedCount / maxDisplay) * 100, 100);
  progressFill.style.width = `${percentage}%`;
  progressText.textContent = `${ratedCount} bewertet`;
}

// Keywords
let keywordsCollapsed = true;

function toggleKeywords() {
  keywordsCollapsed = !keywordsCollapsed;
  keywordsExpanded.classList.toggle('collapsed', keywordsCollapsed);
  keywordsToggle.textContent = keywordsCollapsed ? '[K]' : '[x]';
  if (!keywordsCollapsed) {
    keywordInput.focus();
  }
}

function addKeyword() {
  const keyword = keywordInput.value.trim();
  if (keyword && !keywords.includes(keyword)) {
    keywords.push(keyword);
    keywordInput.value = '';
    renderKeywords();
    saveKeywords();
  }
}

function removeKeyword(keyword) {
  keywords = keywords.filter(k => k !== keyword);
  renderKeywords();
  saveKeywords();
}

function renderKeywords() {
  keywordsCountEl.textContent = keywords.length;

  if (keywords.length === 0) {
    keywordsList.innerHTML = '';
    return;
  }

  keywordsList.innerHTML = keywords.map(k => `
    <span class="keyword-tag">[${escapeHtml(k)}<button onclick="removeKeyword('${escapeHtml(k)}')">x</button>]</span>
  `).join('');
}

async function saveKeywords() {
  await fetch(`/api/sessions/${sessionId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keywords, customPrompt })
  });
}

// Custom Prompt
let promptCollapsed = true;

function togglePrompt() {
  promptCollapsed = !promptCollapsed;
  promptSection.classList.toggle('collapsed', promptCollapsed);
  promptToggle.textContent = promptCollapsed ? '[P]' : '[x]';
  if (!promptCollapsed) {
    customPromptEl.focus();
  }
}

function loadCustomPrompt() {
  // customPrompt is already loaded from session in initSession
  // Just set the textarea value
  if (customPrompt) {
    customPromptEl.value = customPrompt;
  }
}

async function saveCustomPrompt() {
  customPrompt = customPromptEl.value;

  // Save to server
  await fetch(`/api/sessions/${sessionId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keywords, customPrompt })
  });

  // Visual feedback
  promptSaveBtn.textContent = '[OK]';
  setTimeout(() => {
    promptSaveBtn.textContent = '[SPEICHERN]';
  }, 1000);
}

// Generation Controls
function startGeneration() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;

  isGenerating = true;
  isPaused = false;
  ws.send(JSON.stringify({ type: 'start_generation' }));
  pauseBtn.textContent = '[PAUSE]';
  setStatus('RUNNING', 'active');
}

function togglePause() {
  if (isPaused) {
    resumeGeneration();
  } else {
    pauseGeneration();
  }
}

function pauseGeneration() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;

  isPaused = true;
  isGenerating = false;
  ws.send(JSON.stringify({ type: 'pause_generation' }));
  pauseBtn.textContent = '[WEITER]';
  setStatus('PAUSED', 'paused');
}

function resumeGeneration() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;

  isPaused = false;
  isGenerating = true;
  ws.send(JSON.stringify({ type: 'resume_generation' }));
  pauseBtn.textContent = '[PAUSE]';
  setStatus('RUNNING', 'active');
}

function setStatus(text, className) {
  statusIndicator.textContent = text;
  statusIndicator.className = '';
  if (className) statusIndicator.classList.add(className);
}

function requestMoreNames() {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'request_names' }));
  }
}

// Favorites
async function addToFavorites(name, reasoning) {
  const response = await fetch(`/api/sessions/${sessionId}/favorites`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, reasoning })
  });

  if (response.ok) {
    const favorite = await response.json();
    addFavoriteToList(favorite);
  }
}

// Favoriten data store for details view
let favoritesData = {};

function ensureFavoritesTable() {
  const placeholder = favoritesList.querySelector('.placeholder');
  if (placeholder) placeholder.remove();

  let table = favoritesList.querySelector('.favorites-table');
  if (!table) {
    table = document.createElement('table');
    table.className = 'favorites-table';
    table.innerHTML = `
      <thead>
        <tr>
          <th class="col-name">NAME</th>
          <th class="col-de">.DE</th>
          <th class="col-com">.COM</th>
          <th class="col-gmbh">GMBH</th>
          <th class="col-marke">MARKE</th>
          <th class="col-actions"></th>
        </tr>
      </thead>
      <tbody></tbody>
    `;
    favoritesList.appendChild(table);
  }
  return table.querySelector('tbody');
}

function addFavoriteToList(favorite) {
  const tbody = ensureFavoritesTable();

  // Store favorite data for details view
  favoritesData[favorite.id] = favorite;

  const row = document.createElement('tr');
  row.id = `favorite-${favorite.id}`;
  row.innerHTML = `
    <td class="col-name">${escapeHtml(favorite.name)}</td>
    <td class="col-de" id="domain-de-${favorite.id}">
      <span class="status-loading"><span class="spinner-tiny"></span></span>
    </td>
    <td class="col-com" id="domain-com-${favorite.id}">
      <span class="status-loading"><span class="spinner-tiny"></span></span>
    </td>
    <td class="col-gmbh" id="gmbh-${favorite.id}">
      <span class="status-pending">-</span>
    </td>
    <td class="col-marke" id="marke-${favorite.id}">
      <span class="status-pending">-</span>
    </td>
    <td class="col-actions">
      <button onclick="runAllChecks(${favorite.id})" title="Alle Checks starten">[CHECK]</button>
      <button onclick="showFavoriteDetails(${favorite.id})" title="Details anzeigen">[i]</button>
      <button onclick="removeFavorite(${favorite.id})" title="Entfernen">[x]</button>
    </td>
  `;

  tbody.insertBefore(row, tbody.firstChild);
  updateFavoritenCount();

  // Start polling if domain check is pending or in progress
  if (favorite.domain_check_status === 'pending' || favorite.domain_check_status === 'in_progress') {
    pollDomainCheckStatus(favorite.id);
  }

  // Start research automatically if not done yet
  if (favorite.research_status === 'pending') {
    startResearchSilent(favorite.id);
  }
}

async function runAllChecks(favoriteId) {
  // Start domain check
  startDomainCheck(favoriteId);
  // Start research
  startResearchSilent(favoriteId);
}

async function startResearchSilent(favoriteId) {
  const favorite = favoritesData[favoriteId];
  if (!favorite) return;

  updateResearchCells(favoriteId, 'loading', 'loading');

  try {
    const response = await fetch(`/api/favorites/${favoriteId}/research`, {
      method: 'POST'
    });

    if (response.ok) {
      const result = await response.json();
      favoritesData[favoriteId].researchResult = result;
      favoritesData[favoriteId].research_status = 'completed';
      updateResearchCells(favoriteId, result.gmbh_exists, result.trademark_exists);
    } else {
      updateResearchCells(favoriteId, 'error', 'error');
    }
  } catch (error) {
    console.error('Research error:', error);
    updateResearchCells(favoriteId, 'error', 'error');
  }
}

function updateResearchCells(favoriteId, gmbh, marke) {
  const gmbhEl = document.getElementById(`gmbh-${favoriteId}`);
  const markeEl = document.getElementById(`marke-${favoriteId}`);

  if (gmbhEl) {
    if (gmbh === 'loading') {
      gmbhEl.innerHTML = '<span class="status-loading"><span class="spinner-tiny"></span></span>';
    } else if (gmbh === 'error') {
      gmbhEl.innerHTML = '<span class="status-error">ERR</span>';
    } else if (gmbh === true) {
      gmbhEl.innerHTML = '<span class="status-danger">JA</span>';
    } else if (gmbh === false) {
      gmbhEl.innerHTML = '<span class="status-success">NEIN</span>';
    }
  }

  if (markeEl) {
    if (marke === 'loading') {
      markeEl.innerHTML = '<span class="status-loading"><span class="spinner-tiny"></span></span>';
    } else if (marke === 'error') {
      markeEl.innerHTML = '<span class="status-error">ERR</span>';
    } else if (marke === true) {
      markeEl.innerHTML = '<span class="status-danger">JA</span>';
    } else if (marke === false) {
      markeEl.innerHTML = '<span class="status-success">NEIN</span>';
    }
  }
}

function showFavoriteDetails(favoriteId) {
  const favorite = favoritesData[favoriteId];
  if (!favorite) return;

  let detailsHtml = `<strong>${escapeHtml(favorite.name)}</strong>\n\n`;

  // Add reasoning
  if (favorite.reasoning) {
    detailsHtml += `Begründung: ${escapeHtml(favorite.reasoning)}\n\n`;
  }

  // Add research results
  if (favorite.researchResult && favorite.researchResult.summary) {
    detailsHtml += escapeHtml(favorite.researchResult.summary);
  } else if (favorite.research_status === 'pending' || favorite.research_status === 'in_progress') {
    detailsHtml += 'Recherche läuft...';
  } else if (favorite.research_status === 'failed') {
    detailsHtml += 'Recherche fehlgeschlagen.';
  } else {
    detailsHtml += 'Noch keine Recherche durchgeführt.';
  }

  // Add domain check details
  if (favorite.domainResults && favorite.domainResults.length > 0) {
    detailsHtml += '\n\n--- Domain-Check ---\n';
    favorite.domainResults.forEach(result => {
      const analysis = result.analysis || {};
      detailsHtml += `\n${result.domain}: ${analysis.status || 'unbekannt'}`;
      if (analysis.details) {
        detailsHtml += ` - ${escapeHtml(analysis.details)}`;
      }
    });
  }

  researchSection.classList.remove('hidden');
  researchResults.innerHTML = detailsHtml;
}

function getResearchStatusHtml(favorite) {
  switch (favorite.research_status) {
    case 'pending':
      return '';
    case 'in_progress':
      return '<span class="spinner"></span> LOADING...';
    case 'completed':
      return 'DONE';
    case 'failed':
      return 'FAILED';
    default:
      return '';
  }
}

async function renderFavorites(favorites) {
  if (favorites.length === 0) {
    favoritesList.innerHTML = '<p class="placeholder">-</p>';
    updateFavoritenCount();
    return;
  }

  favoritesList.innerHTML = '';
  favorites.forEach(f => addFavoriteToList(f));
  updateFavoritenCount();

  // Load data for all favorites
  for (const favorite of favorites) {
    // Load domain check results
    if (favorite.domain_check_status === 'completed') {
      try {
        const response = await fetch(`/api/favorites/${favorite.id}/domain-check`);
        if (response.ok) {
          const data = await response.json();
          if (data.results && data.results.length > 0) {
            displayDomainCheckResults(favorite.id, data.results);
          }
        }
      } catch (error) {
        console.error('Error loading domain check results:', error);
      }
    }

    // Load research results
    if (favorite.research_status === 'completed') {
      try {
        const response = await fetch(`/api/favorites/${favorite.id}/research`);
        if (response.ok) {
          const data = await response.json();
          if (data.result) {
            favoritesData[favorite.id].researchResult = data.result;
            updateResearchCells(favorite.id, data.result.gmbh_exists, data.result.trademark_exists);
          }
        }
      } catch (error) {
        console.error('Error loading research results:', error);
      }
    }
  }
}

function updateFavoritenCount() {
  const table = favoritesList.querySelector('.favorites-table tbody');
  const count = table ? table.querySelectorAll('tr').length : 0;
  favoritenCount.textContent = count;
}

async function removeFavorite(id) {
  await fetch(`/api/favorites/${id}`, { method: 'DELETE' });
  const row = document.getElementById(`favorite-${id}`);
  if (row) row.remove();

  // Remove from data store
  delete favoritesData[id];

  // Check if table is empty
  const tbody = favoritesList.querySelector('.favorites-table tbody');
  if (!tbody || tbody.children.length === 0) {
    favoritesList.innerHTML = '<p class="placeholder">-</p>';
  }
  updateFavoritenCount();
}

// Research
async function startResearch(favoriteId, name) {
  const statusEl = document.getElementById(`research-status-${favoriteId}`);
  statusEl.className = 'research-status in_progress';
  statusEl.innerHTML = '<span class="spinner"></span> LOADING...';

  try {
    const response = await fetch(`/api/favorites/${favoriteId}/research`, {
      method: 'POST'
    });

    if (response.ok) {
      const result = await response.json();
      displayResearchResult(favoriteId, name, result);
    } else {
      statusEl.className = 'research-status failed';
      statusEl.innerHTML = 'FAILED';
    }
  } catch (error) {
    statusEl.className = 'research-status failed';
    statusEl.innerHTML = 'FAILED';
  }
}

function displayResearchResult(favoriteId, name, result) {
  const statusEl = document.getElementById(`research-status-${favoriteId}`);
  statusEl.className = 'research-status completed';
  statusEl.innerHTML = `
    <div class="research-indicator">
      <span class="${result.gmbh_exists ? 'gmbh-yes' : 'gmbh-no'}">
        GMBH:${result.gmbh_exists ? 'JA' : 'NEIN'}
      </span>
      <span class="${result.trademark_exists ? 'trademark-yes' : 'trademark-no'}">
        MARKE:${result.trademark_exists ? 'JA' : 'NEIN'}
      </span>
    </div>
  `;

  researchSection.classList.remove('hidden');
  researchResults.innerHTML = `<strong>${escapeHtml(name)}</strong>\n\n${escapeHtml(result.summary)}`;
}

// Domain Check Functions
function getDomainCheckHtml(favorite) {
  const status = favorite.domain_check_status || 'pending';

  switch (status) {
    case 'pending':
      return '<div class="domain-check-loading"><span class="spinner-small"></span> Prüfe Domains...</div>';
    case 'in_progress':
      return '<div class="domain-check-loading"><span class="spinner-small"></span> Prüfe Domains...</div>';
    case 'completed':
      return '<div class="domain-results"></div>';
    case 'failed':
      return '<div class="domain-check-error">Domain-Check fehlgeschlagen</div>';
    default:
      return '';
  }
}

function getDomainStatusLabel(status) {
  const labels = {
    'available': { text: 'FREI', class: 'domain-available' },
    'parked': { text: 'GEPARKT', class: 'domain-parked' },
    'for_sale': { text: 'ZU VERKAUFEN', class: 'domain-forsale' },
    'active_business': { text: 'BELEGT', class: 'domain-active' },
    'unknown': { text: '?', class: 'domain-unknown' }
  };
  return labels[status] || labels['unknown'];
}

async function pollDomainCheckStatus(favoriteId) {
  const maxAttempts = 30; // 30 seconds max
  let attempts = 0;

  const poll = async () => {
    attempts++;
    try {
      const response = await fetch(`/api/favorites/${favoriteId}/domain-check`);
      if (!response.ok) return;

      const data = await response.json();

      if (data.status === 'completed') {
        displayDomainCheckResults(favoriteId, data.results);
        return;
      } else if (data.status === 'failed') {
        const deCell = document.getElementById(`domain-de-${favoriteId}`);
        const comCell = document.getElementById(`domain-com-${favoriteId}`);
        if (deCell) deCell.innerHTML = '<span class="status-error">ERR</span>';
        if (comCell) comCell.innerHTML = '<span class="status-error">ERR</span>';
        return;
      }

      // Continue polling if still in progress
      if (attempts < maxAttempts && (data.status === 'pending' || data.status === 'in_progress')) {
        setTimeout(poll, 1000);
      }
    } catch (error) {
      console.error('Error polling domain check status:', error);
    }
  };

  poll();
}

function displayDomainCheckResults(favoriteId, results) {
  // Store results in data store
  if (favoritesData[favoriteId]) {
    favoritesData[favoriteId].domainResults = results;
  }

  if (!results || results.length === 0) {
    return;
  }

  // Update table cells for each domain
  results.forEach(result => {
    const analysis = result.analysis || { status: 'unknown', confidence: 0, details: '' };
    const statusInfo = getDomainStatusLabel(analysis.status);

    // Determine which cell to update based on domain extension
    let cellEl;
    if (result.domain.endsWith('.de')) {
      cellEl = document.getElementById(`domain-de-${favoriteId}`);
    } else if (result.domain.endsWith('.com')) {
      cellEl = document.getElementById(`domain-com-${favoriteId}`);
    }

    if (cellEl) {
      cellEl.innerHTML = `<span class="${statusInfo.class}" title="${escapeHtml(analysis.details || '')}">${statusInfo.text}</span>`;
    }
  });
}

async function startDomainCheck(favoriteId) {
  // Set loading state for both domain cells
  const deCell = document.getElementById(`domain-de-${favoriteId}`);
  const comCell = document.getElementById(`domain-com-${favoriteId}`);

  if (deCell) deCell.innerHTML = '<span class="status-loading"><span class="spinner-tiny"></span></span>';
  if (comCell) comCell.innerHTML = '<span class="status-loading"><span class="spinner-tiny"></span></span>';

  try {
    const response = await fetch(`/api/favorites/${favoriteId}/domain-check`, {
      method: 'POST'
    });

    if (response.ok) {
      const result = await response.json();
      if (result.status === 'completed') {
        displayDomainCheckResults(favoriteId, result.results);
      } else {
        pollDomainCheckStatus(favoriteId);
      }
    } else {
      if (deCell) deCell.innerHTML = '<span class="status-error">ERR</span>';
      if (comCell) comCell.innerHTML = '<span class="status-error">ERR</span>';
    }
  } catch (error) {
    console.error('Domain check error:', error);
    if (deCell) deCell.innerHTML = '<span class="status-error">ERR</span>';
    if (comCell) comCell.innerHTML = '<span class="status-error">ERR</span>';
  }
}

// Direction Modal
function showDirectionModal(id, suggestion) {
  currentDirectionId = id;
  directionText.textContent = suggestion;
  directionModal.classList.remove('hidden');
  setStatus('WAITING', 'paused');
}

function respondToDirection(accepted) {
  if (!ws || ws.readyState !== WebSocket.OPEN || !currentDirectionId) return;

  ws.send(JSON.stringify({
    type: 'respond_direction',
    id: currentDirectionId,
    accepted
  }));

  directionModal.classList.add('hidden');
  currentDirectionId = null;
  setStatus('RUNNING', 'active');
}

function continueGeneration() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;

  ws.send(JSON.stringify({ type: 'continue' }));
  directionModal.classList.add('hidden');
  currentDirectionId = null;
  setStatus('RUNNING', 'active');
}

// Utility
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Make functions available globally for onclick handlers
window.removeKeyword = removeKeyword;
window.addToFavorites = addToFavorites;
window.removeFavorite = removeFavorite;
window.startResearch = startResearch;
window.startDomainCheck = startDomainCheck;
window.runAllChecks = runAllChecks;
window.showFavoriteDetails = showFavoriteDetails;
window.selectGemerktItem = selectGemerktItem;
window.promoteGemerktItem = promoteGemerktItem;
window.removeGemerktItem = removeGemerktItem;
