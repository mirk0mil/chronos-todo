/**
 * ChronosTodo - Real-time High-Precision Task Tracker
 * Core Application Logic & Cloud Synchronization
 */

// Application State
let state = {
  tasks: [],
  filter: 'all',
  sortBy: 'newest',
  storageMode: 'local', // 'local' or 'cloud'
  cloudProvider: 'firebase', // 'firebase' or 'rest'
  fbConfig: null,
  restConfig: null
};

// Database instances
let db = null;
let fbUnsubscribe = null;
let isSyncing = false;

// DOM Elements
const elements = {
  todoForm: document.getElementById('todoForm'),
  taskInput: document.getElementById('taskInput'),
  taskCategory: document.getElementById('taskCategory'),
  taskList: document.getElementById('taskList'),
  emptyState: document.getElementById('emptyState'),
  liveClock: document.getElementById('liveClock'),
  syncBadge: document.getElementById('syncBadge'),
  syncText: document.getElementById('syncText'),
  syncIndicator: document.getElementById('syncIndicator'),
  statActive: document.getElementById('statActive'),
  statCompleted: document.getElementById('statCompleted'),
  statAvgTime: document.getElementById('statAvgTime'),
  statStorageType: document.getElementById('statStorageType'),
  btnStorageLocal: document.getElementById('btnStorageLocal'),
  btnStorageCloud: document.getElementById('btnStorageCloud'),
  btnBackupExport: document.getElementById('btnBackupExport'),
  sortBySelect: document.getElementById('sortBy'),
  filterButtons: document.querySelectorAll('.filter-btn'),
  
  // Cloud UI elements
  btnConfigureCloud: document.getElementById('btnConfigureCloud'),
  cloudModal: document.getElementById('cloudModal'),
  btnModalClose: document.getElementById('btnModalClose'),
  btnProvFirebase: document.getElementById('btnProvFirebase'),
  btnProvRest: document.getElementById('btnProvRest'),
  fieldsFirebase: document.getElementById('fieldsFirebase'),
  fieldsRest: document.getElementById('fieldsRest'),
  firebaseConfigForm: document.getElementById('firebaseConfigForm'),
  restConfigForm: document.getElementById('restConfigForm'),
  btnClearFirebase: document.getElementById('btnClearFirebase'),
  btnClearRest: document.getElementById('btnClearRest'),
  cloudConnectionMsg: document.getElementById('cloudConnectionMsg'),
  
  // Config inputs
  fbApiKey: document.getElementById('fbApiKey'),
  fbProjectId: document.getElementById('fbProjectId'),
  fbAppId: document.getElementById('fbAppId'),
  fbCollection: document.getElementById('fbCollection'),
  restUrl: document.getElementById('restUrl'),
  restHeaders: document.getElementById('restHeaders')
};

// Initialize Application
function init() {
  // Load configuration and data from storage
  loadConfig();
  loadData();

  // Set up event listeners
  setupEventListeners();

  // Start clock and timer loops
  startClockLoop();
  startTimerLoop();

  // Initialize storage mode and UI
  setStorageMode(state.storageMode);
  
  elements.taskInput.focus();
}

// Event Listeners Registration
function setupEventListeners() {
  // Task addition
  elements.todoForm.addEventListener('submit', (e) => {
    e.preventDefault();
    addTask();
  });

  // Filter switching
  elements.filterButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      elements.filterButtons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.filter = btn.dataset.filter;
      render();
    });
  });

  // Sorting
  elements.sortBySelect.addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    render();
  });

  // Storage selectors
  elements.btnStorageLocal.addEventListener('click', () => {
    setStorageMode('local');
  });

  elements.btnStorageCloud.addEventListener('click', () => {
    // If not configured, pop up configuration modal immediately
    const isConfigured = (state.cloudProvider === 'firebase' && state.fbConfig) || 
                         (state.cloudProvider === 'rest' && state.restConfig);
    if (!isConfigured) {
      showCloudModal();
      showCloudMessage('info', 'Please configure your database settings first to enable cloud synchronization.');
    } else {
      setStorageMode('cloud');
    }
  });

  // Backup Export
  elements.btnBackupExport.addEventListener('click', exportBackup);

  // Cloud setup button & Modal toggles
  elements.btnConfigureCloud.addEventListener('click', showCloudModal);
  elements.btnModalClose.addEventListener('click', hideCloudModal);
  
  elements.cloudModal.addEventListener('click', (e) => {
    if (e.target === elements.cloudModal) hideCloudModal();
  });

  // Provider toggle tabs
  elements.btnProvFirebase.addEventListener('click', () => switchCloudProvider('firebase'));
  elements.btnProvRest.addEventListener('click', () => switchCloudProvider('rest'));

  // Config Form Submissions
  elements.firebaseConfigForm.addEventListener('submit', (e) => {
    e.preventDefault();
    saveFirebaseConfig();
  });

  elements.restConfigForm.addEventListener('submit', (e) => {
    e.preventDefault();
    saveRestConfig();
  });

  // Disconnect buttons
  elements.btnClearFirebase.addEventListener('click', () => clearCloudConfig('firebase'));
  elements.btnClearRest.addEventListener('click', () => clearCloudConfig('rest'));
}

// Clock loop for header
function startClockLoop() {
  function updateClock() {
    const now = new Date();
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    const seconds = String(now.getSeconds()).padStart(2, '0');
    elements.liveClock.textContent = `${hours}:${minutes}:${seconds}`;
  }
  updateClock();
  setInterval(updateClock, 1000);
}

// Ticking loop for active tasks
function startTimerLoop() {
  setInterval(() => {
    const activeItems = elements.taskList.querySelectorAll('.task-item.active-task');
    activeItems.forEach(item => {
      const createdAt = parseInt(item.dataset.created);
      const timerValueEl = item.querySelector('.timer-value');
      if (timerValueEl) {
        const elapsedSeconds = Math.floor((Date.now() - createdAt) / 1000);
        timerValueEl.textContent = formatDuration(elapsedSeconds);
      }
    });
  }, 1000);
}

/* ========================================================
   Cloud Database Synchronizers (Firebase & REST Client)
   ======================================================== */

// Attempt to hook database connections
function connectCloud() {
  if (fbUnsubscribe) {
    fbUnsubscribe();
    fbUnsubscribe = null;
  }
  db = null;

  if (state.cloudProvider === 'firebase' && state.fbConfig) {
    initializeFirebase();
  } else if (state.cloudProvider === 'rest' && state.restConfig) {
    initializeRest();
  } else {
    // Fall back to local
    setStorageMode('local');
  }
}

// Disconnect cloud listener
function disconnectCloud() {
  if (fbUnsubscribe) {
    fbUnsubscribe();
    fbUnsubscribe = null;
  }
  db = null;
}

// Initialize Google Firebase Firestore compat mode
function initializeFirebase() {
  updateSyncBadge('syncing', 'Connecting to Firestore...');
  
  if (!window.firebase) {
    showCloudMessage('error', 'Firebase SDK is not loaded. Check internet connection.');
    updateSyncBadge('error', 'Firebase Offline');
    setStorageMode('local');
    return;
  }

  try {
    const config = state.fbConfig;
    
    // Check if app already initialized
    let app;
    if (firebase.apps.length === 0) {
      app = firebase.initializeApp({
        apiKey: config.apiKey,
        authDomain: `${config.projectId}.firebaseapp.com`,
        projectId: config.projectId,
        storageBucket: `${config.projectId}.appspot.com`,
        appId: config.appId
      });
    } else {
      app = firebase.app();
    }

    db = firebase.firestore(app);
    const colName = config.collection || 'chronos_tasks';
    const collectionRef = db.collection(colName);

    // Setup real-time listener (This enables immediate updates on other devices!)
    let isInitialSnapshot = true;
    fbUnsubscribe = collectionRef.orderBy('createdAt', 'asc').onSnapshot(
      (snapshot) => {
        let cloudTasks = [];
        snapshot.forEach((doc) => {
          cloudTasks.push({ id: doc.id, ...doc.data() });
        });

        if (isInitialSnapshot) {
          isInitialSnapshot = false;
          // Find local tasks that are missing from the cloud and upload them
          let cloudIds = new Set(cloudTasks.map(t => t.id));
          state.tasks.forEach(task => {
            if (!cloudIds.has(task.id)) {
              collectionRef.doc(task.id).set(task).catch(e => console.error(e));
            }
          });
          // Merge local and remote for the initial state
          state.tasks = mergeTaskLists(state.tasks, cloudTasks);
        } else {
          // After initial load, Firebase is the absolute source of truth
          state.tasks = cloudTasks;
        }

        localStorage.setItem('chronos_tasks', JSON.stringify(state.tasks));
        
        render();
        updateStats();
        updateSyncBadge('synced', 'Firebase Synced');
      },
      (error) => {
        console.error("Firestore sync error:", error);
        showCloudMessage('error', `Firestore access denied: ${error.message}`);
        updateSyncBadge('error', 'Sync Failed');
        disconnectCloud();
        setStorageMode('local');
      }
    );

  } catch (err) {
    console.error("Firebase config error:", err);
    showCloudMessage('error', `Init failed: ${err.message}`);
    updateSyncBadge('error', 'Config Error');
    setStorageMode('local');
  }
}

// Initialize Custom REST API sync
async function initializeRest() {
  updateSyncBadge('syncing', 'Fetching REST Database...');
  
  try {
    const config = state.restConfig;
    const response = await fetch(config.url, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...config.headers
      }
    });

    if (!response.ok) {
      throw new Error(`Server returned status ${response.status}`);
    }

    const resData = await response.json();
    
    // Support nested payload schemas (like JSONBin format: response.record)
    let remoteTasks = Array.isArray(resData) ? resData : (resData.record || resData.data || []);
    if (!Array.isArray(remoteTasks)) {
      remoteTasks = [];
    }

    state.tasks = mergeTaskLists(state.tasks, remoteTasks);
    localStorage.setItem('chronos_tasks', JSON.stringify(state.tasks));

    render();
    updateStats();
    updateSyncBadge('synced', 'REST Database Connected');
    
    // Trigger initial upload to sync any local-only changes
    syncRestPush();

  } catch (err) {
    console.error("REST API init error:", err);
    showCloudMessage('error', `Connection failed: ${err.message}`);
    updateSyncBadge('error', 'REST Offline');
    setStorageMode('local');
  }
}

// Push local state tasks to REST API endpoint
async function syncRestPush() {
  if (state.storageMode !== 'cloud' || state.cloudProvider !== 'rest' || !state.restConfig) return;
  if (isSyncing) return;
  
  isSyncing = true;
  updateSyncBadge('syncing', 'Syncing to REST API...');
  
  try {
    const config = state.restConfig;
    const response = await fetch(config.url, {
      method: 'PUT', // standard endpoint overwrite verb
      headers: {
        'Content-Type': 'application/json',
        ...config.headers
      },
      body: JSON.stringify(state.tasks)
    });

    if (!response.ok) {
      throw new Error(`Failed to upload: server status ${response.status}`);
    }

    updateSyncBadge('synced', 'Cloud Saved (REST)');
  } catch (err) {
    console.error("REST push error:", err);
    updateSyncBadge('error', 'Cloud Push Failed');
  } finally {
    isSyncing = false;
  }
}

// Sync helper to write single task changes to Firebase
function syncTaskWrite(task) {
  if (state.storageMode !== 'cloud' || state.cloudProvider !== 'firebase' || !db) return;
  
  const colName = state.fbConfig.collection || 'chronos_tasks';
  db.collection(colName).doc(task.id).set(task).catch(err => {
    console.error("Firebase write error:", err);
    updateSyncBadge('error', 'Firestore Save Error');
  });
}

// Sync helper to delete task from Firebase
function syncTaskDelete(id) {
  if (state.storageMode !== 'cloud' || state.cloudProvider !== 'firebase' || !db) return;
  
  const colName = state.fbConfig.collection || 'chronos_tasks';
  db.collection(colName).doc(id).delete().catch(err => {
    console.error("Firebase delete error:", err);
    updateSyncBadge('error', 'Firestore Delete Error');
  });
}

// Merge algorithm: Combines local tasks and cloud tasks using timestamps as conflict deciders
function mergeTaskLists(local, remote) {
  const mergedMap = new Map();
  
  // Load remote items
  remote.forEach(item => {
    mergedMap.set(item.id, item);
  });
  
  // Merge local items (local wins if newer or if remote doesn't contain it)
  local.forEach(item => {
    if (mergedMap.has(item.id)) {
      const remoteItem = mergedMap.get(item.id);
      
      // Determine which item is newer based on completing action, pin actions, or base timestamps
      const localAge = item.completedAt || item.createdAt;
      const remoteAge = remoteItem.completedAt || remoteItem.createdAt;
      
      if (localAge >= remoteAge) {
        mergedMap.set(item.id, item); // Keep local version
      }
    } else {
      // Local exists but remote doesn't. If this item was deleted remotely, this is a conflict,
      // but in this serverless architecture, we assume it was a newly created local task.
      mergedMap.set(item.id, item);
    }
  });
  
  return Array.from(mergedMap.values());
}

/* ========================================================
   UI & CRUD Logic
   ======================================================== */

// Add a new task
function addTask() {
  const text = elements.taskInput.value.trim();
  const category = elements.taskCategory.value;
  
  if (!text) return;

  const newTask = {
    id: 'task_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
    text: text,
    category: category,
    createdAt: Date.now(),
    completedAt: null,
    isPinned: false
  };

  state.tasks.push(newTask);
  saveData();
  
  // Write to Firebase if active
  if (state.storageMode === 'cloud' && state.cloudProvider === 'firebase') {
    syncTaskWrite(newTask);
  }
  
  // Write to REST if active
  if (state.storageMode === 'cloud' && state.cloudProvider === 'rest') {
    syncRestPush();
  }

  // Clear input
  elements.taskInput.value = '';
  
  // Visual render
  render();
  updateStats();
  elements.taskInput.focus();
}

// Toggle task completion
function toggleComplete(id) {
  let updatedTask = null;
  state.tasks = state.tasks.map(task => {
    if (task.id === id) {
      updatedTask = {
        ...task,
        completedAt: task.completedAt ? null : Date.now()
      };
      return updatedTask;
    }
    return task;
  });

  saveData();
  
  if (updatedTask && state.storageMode === 'cloud') {
    if (state.cloudProvider === 'firebase') {
      syncTaskWrite(updatedTask);
    } else if (state.cloudProvider === 'rest') {
      syncRestPush();
    }
  }

  render();
  updateStats();
}

// Toggle pinned status
function togglePin(id) {
  let updatedTask = null;
  state.tasks = state.tasks.map(task => {
    if (task.id === id) {
      updatedTask = { ...task, isPinned: !task.isPinned };
      return updatedTask;
    }
    return task;
  });

  saveData();
  
  if (updatedTask && state.storageMode === 'cloud') {
    if (state.cloudProvider === 'firebase') {
      syncTaskWrite(updatedTask);
    } else if (state.cloudProvider === 'rest') {
      syncRestPush();
    }
  }

  render();
}

// Delete task
function deleteTask(id, taskElement) {
  if (!taskElement) return;

  taskElement.classList.add('removing');
  
  setTimeout(() => {
    state.tasks = state.tasks.filter(task => task.id !== id);
    saveData();
    
    if (state.storageMode === 'cloud') {
      if (state.cloudProvider === 'firebase') {
        syncTaskDelete(id);
      } else if (state.cloudProvider === 'rest') {
        syncRestPush();
      }
    }

    render();
    updateStats();
  }, 300);
}

// Edit task name inline
function enableEdit(id, textSpan) {
  const currentText = textSpan.textContent;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'edit-input';
  input.value = currentText;

  textSpan.parentNode.replaceChild(input, textSpan);
  input.focus();

  const saveChange = () => {
    const newText = input.value.trim();
    const newSpan = document.createElement('span');
    newSpan.className = 'task-text';
    
    if (newText && newText !== currentText) {
      let updatedTask = null;
      state.tasks = state.tasks.map(task => {
        if (task.id === id) {
          updatedTask = { ...task, text: newText };
          return updatedTask;
        }
        return task;
      });
      newSpan.textContent = newText;
      saveData();
      
      if (updatedTask && state.storageMode === 'cloud') {
        if (state.cloudProvider === 'firebase') {
          syncTaskWrite(updatedTask);
        } else if (state.cloudProvider === 'rest') {
          syncRestPush();
        }
      }
    } else {
      newSpan.textContent = currentText;
    }
    
    input.parentNode.replaceChild(newSpan, input);
    newSpan.addEventListener('dblclick', () => enableEdit(id, newSpan));
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') saveChange();
    if (e.key === 'Escape') {
      input.value = currentText;
      saveChange();
    }
  });

  input.addEventListener('blur', saveChange);
}

// Storage selector switcher
function setStorageMode(mode) {
  state.storageMode = mode;
  elements.btnStorageLocal.classList.toggle('active', mode === 'local');
  elements.btnStorageCloud.classList.toggle('active', mode === 'cloud');
  
  if (mode === 'local') {
    elements.statStorageType.textContent = 'Local Disk';
    updateSyncBadge('local', 'Local Storage Active');
    disconnectCloud();
    render();
    updateStats();
  } else {
    elements.statStorageType.textContent = 'Cloud Drive';
    connectCloud();
  }
  
  localStorage.setItem('chronos_storage_mode', state.storageMode);
}

// Toggle sync badges
function updateSyncBadge(status, text) {
  elements.syncBadge.className = 'sync-badge';
  elements.syncIndicator.className = 'pulse-indicator';
  
  if (status === 'local') {
    elements.syncIndicator.classList.add('green');
    elements.syncText.textContent = text;
  } else if (status === 'syncing') {
    elements.syncBadge.classList.add('syncing');
    elements.syncIndicator.classList.add('purple', 'syncing');
    elements.syncText.textContent = text;
  } else if (status === 'synced') {
    elements.syncBadge.classList.add('synced');
    elements.syncIndicator.classList.add('green');
    elements.syncText.textContent = text;
  } else if (status === 'error') {
    elements.syncBadge.classList.add('syncing'); // gives border alert
    elements.syncBadge.style.borderColor = 'var(--color-danger)';
    elements.syncIndicator.style.backgroundColor = 'var(--color-danger)';
    elements.syncIndicator.style.boxShadow = '0 0 8px var(--color-danger)';
    elements.syncText.textContent = text;
  }
}

// Save core state to local Storage
function saveData() {
  localStorage.setItem('chronos_tasks', JSON.stringify(state.tasks));
}

// Export manual JSON backup file
function exportBackup() {
  const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(state.tasks, null, 2));
  const downloadAnchor = document.createElement('a');
  downloadAnchor.setAttribute("href", dataStr);
  downloadAnchor.setAttribute("download", `chronos_backup_${Date.now()}.json`);
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
  
  const prevText = elements.syncText.textContent;
  const prevClass = elements.syncBadge.className;
  
  updateSyncBadge('synced', 'Backup JSON Downloaded');
  setTimeout(() => {
    elements.syncText.textContent = prevText;
    elements.syncBadge.className = prevClass;
  }, 2000);
}

// Format duration helper
function formatDuration(totalSeconds) {
  if (totalSeconds < 0) totalSeconds = 0;
  
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  
  let result = '';
  if (hours > 0) result += `${hours}h `;
  if (minutes > 0 || hours > 0) result += `${minutes}m `;
  result += `${seconds}s`;
  
  return result;
}

// Calculate Statistics
function updateStats() {
  const activeCount = state.tasks.filter(t => !t.completedAt).length;
  const completedCount = state.tasks.filter(t => t.completedAt).length;
  
  elements.statActive.textContent = activeCount;
  elements.statCompleted.textContent = completedCount;
  
  const completedTasks = state.tasks.filter(t => t.completedAt !== null);
  if (completedTasks.length > 0) {
    const totalDuration = completedTasks.reduce((sum, task) => {
      const durationMs = task.completedAt - task.createdAt;
      return sum + Math.max(0, Math.floor(durationMs / 1000));
    }, 0);
    const avgSeconds = Math.round(totalDuration / completedTasks.length);
    elements.statAvgTime.textContent = formatDuration(avgSeconds);
  } else {
    elements.statAvgTime.textContent = '0s';
  }
}

// Main Render Method
function render() {
  const filteredTasks = filterTasks();
  const sortedTasks = sortTasks(filteredTasks);
  
  if (sortedTasks.length === 0) {
    elements.taskList.innerHTML = '';
    elements.emptyState.style.display = 'flex';
    return;
  }
  elements.emptyState.style.display = 'none';

  elements.taskList.innerHTML = '';
  sortedTasks.forEach(task => {
    const isCompleted = task.completedAt !== null;
    const itemClass = [
      'task-item',
      isCompleted ? 'completed' : 'active-task',
      task.category,
      task.isPinned ? 'pinned' : ''
    ].filter(Boolean).join(' ');

    const elapsedSeconds = isCompleted 
      ? Math.floor((task.completedAt - task.createdAt) / 1000)
      : Math.floor((Date.now() - task.createdAt) / 1000);

    const li = document.createElement('li');
    li.className = itemClass;
    li.id = task.id;
    li.dataset.created = task.createdAt;
    
    const categoryEmojis = {
      general: '📁',
      work: '💼',
      personal: '👤',
      urgent: '🔥'
    };

    li.innerHTML = `
      <div class="timeline-node">
        <div class="node-dot"></div>
      </div>
      <div class="task-card glass-card">
        <div class="task-header">
          <div class="task-title-group">
            <span class="task-text">${escapeHtml(task.text)}</span>
            <div class="task-meta">
              <span class="category-tag ${task.category}">${categoryEmojis[task.category]} ${task.category}</span>
              <span class="time-stamp" title="Exact timestamp">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                </svg>
                Created at ${new Date(task.createdAt).toLocaleTimeString()}
              </span>
            </div>
          </div>
          <div class="task-actions">
            <!-- Pin Button -->
            <button class="task-btn btn-pin ${task.isPinned ? 'pinned' : ''}" title="${task.isPinned ? 'Unpin Task' : 'Pin Task to Top'}">
              <svg xmlns="http://www.w3.org/2000/svg" fill="${task.isPinned ? 'currentColor' : 'none'}" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d="m4.5 19.5 15-15m0 0H8.25m11.25 0v11.25" />
              </svg>
            </button>
            <!-- Toggle Complete Button -->
            <button class="task-btn btn-complete" title="${isCompleted ? 'Mark Active' : 'Mark Completed'}">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
              </svg>
            </button>
            <!-- Delete Button -->
            <button class="task-btn btn-delete" title="Delete Task">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
              </svg>
            </button>
          </div>
        </div>
        <div class="task-timer-bar">
          <span class="timer-label">
            <svg class="timer-icon" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
            </svg>
            ${isCompleted ? 'Duration to Complete:' : 'Tracking Time:'}
          </span>
          <span class="timer-value">${formatDuration(elapsedSeconds)}</span>
        </div>
      </div>
    `;

    li.querySelector('.btn-complete').addEventListener('click', () => toggleComplete(task.id));
    li.querySelector('.btn-pin').addEventListener('click', () => togglePin(task.id));
    li.querySelector('.btn-delete').addEventListener('click', () => deleteTask(task.id, li));

    const textSpan = li.querySelector('.task-text');
    textSpan.addEventListener('dblclick', () => enableEdit(task.id, textSpan));

    elements.taskList.appendChild(li);
  });
}

function filterTasks() {
  return state.tasks.filter(task => {
    if (state.filter === 'active') return task.completedAt === null;
    if (state.filter === 'completed') return task.completedAt !== null;
    return true;
  });
}

function sortTasks(taskListArray) {
  return [...taskListArray].sort((a, b) => {
    if (a.isPinned && !b.isPinned) return -1;
    if (!a.isPinned && b.isPinned) return 1;

    if (state.sortBy === 'newest') {
      return b.createdAt - a.createdAt;
    } else if (state.sortBy === 'oldest') {
      return a.createdAt - b.createdAt;
    } else if (state.sortBy === 'duration') {
      const aDuration = a.completedAt ? (a.completedAt - a.createdAt) : (Date.now() - a.createdAt);
      const bDuration = b.completedAt ? (b.completedAt - b.createdAt) : (Date.now() - b.createdAt);
      return bDuration - aDuration;
    }
    return 0;
  });
}

function escapeHtml(unsafe) {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/* ========================================================
   Configuration Modal Control & UI Syncing
   ======================================================== */

function showCloudModal() {
  elements.cloudModal.classList.add('active');
  elements.cloudConnectionMsg.style.display = 'none';
  
  // Fill in inputs with existing configs
  if (state.fbConfig) {
    elements.fbApiKey.value = state.fbConfig.apiKey || '';
    elements.fbProjectId.value = state.fbConfig.projectId || '';
    elements.fbAppId.value = state.fbConfig.appId || '';
    elements.fbCollection.value = state.fbConfig.collection || 'chronos_tasks';
  }
  
  if (state.restConfig) {
    elements.restUrl.value = state.restConfig.url || '';
    elements.restHeaders.value = state.restConfig.headers ? JSON.stringify(state.restConfig.headers, null, 2) : '';
  }
  
  switchCloudProvider(state.cloudProvider);
}

function hideCloudModal() {
  elements.cloudModal.classList.remove('active');
}

function switchCloudProvider(provider) {
  state.cloudProvider = provider;
  
  elements.btnProvFirebase.classList.toggle('active', provider === 'firebase');
  elements.btnProvRest.classList.toggle('active', provider === 'rest');
  
  elements.fieldsFirebase.classList.toggle('hidden', provider !== 'firebase');
  elements.fieldsRest.classList.toggle('hidden', provider !== 'rest');
}

function showCloudMessage(type, text) {
  elements.cloudConnectionMsg.className = `cloud-status-msg ${type}`;
  elements.cloudConnectionMsg.textContent = text;
}

function saveFirebaseConfig() {
  const apiKey = elements.fbApiKey.value.trim();
  const projectId = elements.fbProjectId.value.trim();
  const appId = elements.fbAppId.value.trim();
  const collection = elements.fbCollection.value.trim() || 'chronos_tasks';

  if (!apiKey || !projectId || !appId) {
    showCloudMessage('error', 'All fields are required.');
    return;
  }

  state.fbConfig = { apiKey, projectId, appId, collection };
  localStorage.setItem('chronos_fb_config', JSON.stringify(state.fbConfig));
  localStorage.setItem('chronos_cloud_provider', 'firebase');
  
  showCloudMessage('success', 'Firebase settings saved! Attempting database sync...');
  
  // Set cloud mode and sync
  setTimeout(() => {
    hideCloudModal();
    setStorageMode('cloud');
  }, 1000);
}

function saveRestConfig() {
  const url = elements.restUrl.value.trim();
  let headers = {};
  
  if (!url) {
    showCloudMessage('error', 'Endpoint URL is required.');
    return;
  }

  const rawHeaders = elements.restHeaders.value.trim();
  if (rawHeaders) {
    try {
      headers = JSON.parse(rawHeaders);
    } catch (err) {
      showCloudMessage('error', 'Headers must be valid JSON: ' + err.message);
      return;
    }
  }

  state.restConfig = { url, headers };
  localStorage.setItem('chronos_rest_config', JSON.stringify(state.restConfig));
  localStorage.setItem('chronos_cloud_provider', 'rest');
  
  showCloudMessage('success', 'REST config saved! Syncing data payload...');
  
  setTimeout(() => {
    hideCloudModal();
    setStorageMode('cloud');
  }, 1000);
}

function clearCloudConfig(provider) {
  if (provider === 'firebase') {
    state.fbConfig = null;
    localStorage.removeItem('chronos_fb_config');
    elements.fbApiKey.value = '';
    elements.fbProjectId.value = '';
    elements.fbAppId.value = '';
    elements.fbCollection.value = 'chronos_tasks';
  } else {
    state.restConfig = null;
    localStorage.removeItem('chronos_rest_config');
    elements.restUrl.value = '';
    elements.restHeaders.value = '';
  }
  
  showCloudMessage('info', `Cleared ${provider === 'firebase' ? 'Firebase' : 'REST'} configurations.`);
  
  // If active cloud was cleared, fall back to local disk
  if (state.storageMode === 'cloud' && state.cloudProvider === provider) {
    setStorageMode('local');
  }
}

function loadData() {
  const savedTasks = localStorage.getItem('chronos_tasks');
  const savedMode = localStorage.getItem('chronos_storage_mode');

  if (savedTasks) {
    try {
      state.tasks = JSON.parse(savedTasks);
    } catch (e) {
      console.error("Failed to parse tasks", e);
    }
  }
  
  if (savedMode && savedMode === 'cloud') {
    state.storageMode = 'cloud';
  } else {
    state.storageMode = 'local';
  }
}

// Load Configuration parameters
function loadConfig() {
  const fbConfig = localStorage.getItem('chronos_fb_config');
  const restConfig = localStorage.getItem('chronos_rest_config');
  const cloudProv = localStorage.getItem('chronos_cloud_provider');

  if (fbConfig) state.fbConfig = JSON.parse(fbConfig);
  if (restConfig) state.restConfig = JSON.parse(restConfig);
  if (cloudProv) state.cloudProvider = cloudProv;
}

// Run app init on DOM load
window.addEventListener('DOMContentLoaded', init);
