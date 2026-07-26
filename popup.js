// Popup script for Website Blocker extension
// Compatible with Chrome, Brave, Edge, and other Chromium-based browsers

document.addEventListener('DOMContentLoaded', async () => {
  const enableToggle = document.getElementById('enableToggle');
  const websiteInput = document.getElementById('websiteInput');
  const addBtn = document.getElementById('addBtn');
  const sitesList = document.getElementById('sitesList');
  const status = document.getElementById('status');
  const passwordBtn = document.getElementById('passwordBtn');
  const passwordStatus = document.getElementById('passwordStatus');
  const passwordModal = document.getElementById('passwordModal');
  const passwordInput = document.getElementById('passwordInput');
  const modalConfirm = document.getElementById('modalConfirm');
  const modalCancel = document.getElementById('modalCancel');
  const modalTitle = document.getElementById('modalTitle');
  const modalStatus = document.getElementById('modalStatus');
  const modalChangeBtn = document.getElementById('modalChangeBtn');
  const modalRemoveBtn = document.getElementById('modalRemoveBtn');
  let currentModalMode = 'verify';
  const refreshBtn = document.getElementById('refreshBtn');
  const pendingSection = document.getElementById('pendingSection');
  const pendingList = document.getElementById('pendingList');
  const UNLOCK_DELAY_MINUTES = 15;
  let pendingRenderIntervalId = null;

  const forgotPasswordBtn = document.getElementById('forgotPasswordBtn');
  const recoverySection = document.getElementById('recoverySection');
  const recoveryStatus = document.getElementById('recoveryStatus');
  const recoveryConfirmBtn = document.getElementById('recoveryConfirmBtn');
  const recoveryCancelBtn = document.getElementById('recoveryCancelBtn');
  const RECOVERY_DELAY_MINUTES = 60;
  let recoveryIntervalId = null;

  let lockoutIntervalId = null;

  async function queuePendingUnlock(type, site) {
    const { pendingUnlocks = [] } = await chrome.storage.sync.get(['pendingUnlocks']);
    const alreadyQueued = pendingUnlocks.some((item) => item.type === type && item.site === site);
    if (alreadyQueued) {
      await renderPendingChanges();
      return;
    }
    const id = `${type}-${site || 'global'}-${Date.now()}`;
    const readyAt = computeReadyAt(Date.now(), UNLOCK_DELAY_MINUTES);
    pendingUnlocks.push({ id, type, site, readyAt });
    await chrome.storage.sync.set({ pendingUnlocks });
    await renderPendingChanges();
  }

  async function cancelPendingUnlock(id) {
    const { pendingUnlocks = [] } = await chrome.storage.sync.get(['pendingUnlocks']);
    const updated = pendingUnlocks.filter((item) => item.id !== id);
    await chrome.storage.sync.set({ pendingUnlocks: updated });
    await renderPendingChanges();
  }

  function describePendingUnlock(item) {
    if (item.type === 'disable') return 'Disable blocking';
    if (item.type === 'removeSite') return `Remove ${item.site} from blocked list`;
    if (item.type === 'removePassword') return 'Remove password protection';
    return 'Unknown pending change';
  }

  async function renderPendingChanges() {
    const { pendingUnlocks = [] } = await chrome.storage.sync.get(['pendingUnlocks']);

    if (pendingUnlocks.length === 0) {
      pendingSection.style.display = 'none';
      pendingList.innerHTML = '';
      if (pendingRenderIntervalId) {
        clearInterval(pendingRenderIntervalId);
        pendingRenderIntervalId = null;
      }
      return;
    }

    pendingSection.style.display = 'block';
    const now = Date.now();
    pendingList.innerHTML = pendingUnlocks
      .map((item) => {
        const remaining = remainingMs(item.readyAt, now);
        const countdown = remaining > 0 ? formatSeconds(remaining / 1000) : 'applying now...';
        return `
          <div class="site-item">
            <span class="site-name">${describePendingUnlock(item)} — ${countdown}</span>
            <button class="btn btn-danger" data-pending-id="${item.id}">Cancel</button>
          </div>
        `;
      })
      .join('');

    pendingList.querySelectorAll('button[data-pending-id]').forEach((button) => {
      button.addEventListener('click', (e) => {
        const id = e.target.getAttribute('data-pending-id');
        cancelPendingUnlock(id);
      });
    });

    if (!pendingRenderIntervalId) {
      pendingRenderIntervalId = setInterval(renderPendingChanges, 1000);
    }
  }

  async function getActiveLockout() {
    const { passwordLockoutUntil = 0 } = await chrome.storage.sync.get(['passwordLockoutUntil']);
    const remaining = remainingMs(passwordLockoutUntil, Date.now());
    return { active: remaining > 0, remainingMs: remaining };
  }

  function formatSeconds(totalSeconds) {
    const seconds = Math.max(0, Math.ceil(totalSeconds));
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  }

  async function updateLockoutUI() {
    const lockout = await getActiveLockout();
    if (lockout.active) {
      passwordInput.disabled = true;
      modalConfirm.disabled = true;
      modalStatus.textContent = `Too many attempts. Try again in ${formatSeconds(lockout.remainingMs / 1000)}.`;
      modalStatus.className = 'status error';
      modalStatus.style.display = 'block';

      if (!lockoutIntervalId) {
        lockoutIntervalId = setInterval(async () => {
          const stillLocked = await getActiveLockout();
          if (!stillLocked.active) {
            clearInterval(lockoutIntervalId);
            lockoutIntervalId = null;
            passwordInput.disabled = false;
            modalConfirm.disabled = false;
            modalStatus.style.display = 'none';
          } else {
            modalStatus.textContent = `Too many attempts. Try again in ${formatSeconds(stillLocked.remainingMs / 1000)}.`;
          }
        }, 1000);
      }
    } else {
      passwordInput.disabled = false;
      modalConfirm.disabled = false;
      if (lockoutIntervalId) {
        clearInterval(lockoutIntervalId);
        lockoutIntervalId = null;
      }
    }
  }

  // Load current settings
  await loadSettings();

  await renderPendingChanges();

  // Prefill current website
  await prefillCurrentWebsite();
  
  // Event listeners
  enableToggle.addEventListener('click', handleToggleClick);
  addBtn.addEventListener('click', addWebsite);
  refreshBtn.addEventListener('click', refreshCurrentSite);
  passwordBtn.addEventListener('click', handlePasswordBtn);
  modalConfirm.addEventListener('click', handleModalConfirm);
  modalCancel.addEventListener('click', closeModal);
  modalChangeBtn.addEventListener('click', handleChangePasswordClick);
  modalRemoveBtn.addEventListener('click', handleRemovePasswordClick);
  websiteInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      addWebsite();
    }
  });
  
  // Clear styling when user starts typing
  websiteInput.addEventListener('input', () => {
    if (websiteInput.style.borderLeft) {
      websiteInput.style.background = 'rgba(255, 255, 255, 0.9)';
      websiteInput.style.borderLeft = '';
      
      const currentSiteHint = document.getElementById('currentSiteHint');
      if (currentSiteHint) {
        currentSiteHint.style.display = 'none';
      }
    }
  });
  
  // Modal functionality
  passwordModal.addEventListener('click', (e) => {
    if (e.target === passwordModal) {
      closeModal();
    }
  });
  
  passwordInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      handleModalConfirm();
    }
  });

  forgotPasswordBtn.addEventListener('click', startRecoveryFlow);
  recoveryCancelBtn.addEventListener('click', cancelRecoveryFlow);
  recoveryConfirmBtn.addEventListener('click', completeRecoveryFlow);
  
  // Load and display current settings
  async function loadSettings() {
    try {
      const result = await chrome.storage.sync.get(['blockedSites', 'isEnabled', 'browserInfo', 'passwordHash']);
      await chrome.storage.sync.remove(['failedAttempts']);
      const blockedSites = result.blockedSites || [];
      const isEnabled = result.isEnabled !== false;
      const browserInfo = result.browserInfo || 'unknown';
      const hasPassword = !!result.passwordHash;
      
      console.log(`🌐 Extension running on: ${browserInfo}`);
      
      // Update toggle
      enableToggle.classList.toggle('active', isEnabled);
      
      // Display blocked sites
      await displayBlockedSites(blockedSites);

      // Update password status
      updatePasswordStatus(hasPassword);
      
      // Show browser-specific tips if needed
      if (browserInfo === 'brave' && blockedSites.length === 0) {
        showStatus('Brave detected! Extension optimized for enhanced security.', 'success');
      } else if (browserInfo === 'chrome' && blockedSites.length === 0) {
        showStatus('Chrome detected! Extension ready to boost your productivity.', 'success');
      }
    } catch (error) {
      showStatus('Error loading settings', 'error');
      console.error('Error loading settings:', error);
    }
  }
  
  // Handle toggle click (with password protection)
  async function handleToggleClick() {
    try {
      const result = await chrome.storage.sync.get(['isEnabled', 'passwordHash']);
      const currentState = result.isEnabled !== false;
      const hasPassword = !!result.passwordHash;

      if (!currentState) {
        await toggleBlocking();
        return;
      }

      if (hasPassword) {
        await showPasswordModal('Disable Blocking', 'Enter password to disable website blocking:');
        await queuePendingUnlock('disable');
        showStatus(`Disabling scheduled in ${UNLOCK_DELAY_MINUTES} minutes — see Pending Changes below.`, 'success');
      } else {
        await toggleBlocking();
      }
    } catch (error) {
      if (error.message !== 'Password prompt cancelled') {
        showStatus('Error: ' + error.message, 'error');
        console.error('Error in toggle handler:', error);
      }
    }
  }
  
  // Toggle blocking on/off
  async function toggleBlocking() {
    try {
      const result = await chrome.storage.sync.get(['isEnabled']);
      const currentState = result.isEnabled !== false;
      const newState = !currentState;
      
      await chrome.storage.sync.set({ isEnabled: newState });
      enableToggle.classList.toggle('active', newState);
      
      showStatus(
        newState ? 'Blocking enabled!' : 'Blocking disabled!',
        'success'
      );
    } catch (error) {
      showStatus('Error toggling blocking', 'error');
      console.error('Error toggling blocking:', error);
    }
  }
  
  // Add a new website to block
  async function addWebsite() {
    console.log('addWebsite called'); // Debug log
    const website = websiteInput.value.trim();
    
    if (!website) {
      showStatus('Please enter a website to block', 'error');
      return;
    }
    
    // Clean up the input (remove protocol, www, trailing slash)
    const cleanWebsite = website
      .replace(/^(https?:\/\/)?(www\.)?/, '')
      .replace(/\/$/, '')
      .toLowerCase();
    
    console.log('Cleaned website:', cleanWebsite); // Debug log
    
    if (!isValidDomain(cleanWebsite)) {
      showStatus('Please enter a valid domain (e.g., example.com)', 'error');
      return;
    }
    
    try {
      console.log('Getting storage...'); // Debug log
      const result = await chrome.storage.sync.get(['blockedSites']);
      const blockedSites = result.blockedSites || [];
      console.log('Current blocked sites:', blockedSites); // Debug log
      
      if (blockedSites.includes(cleanWebsite)) {
        showStatus('Website is already blocked!', 'error');
        return;
      }
      
      blockedSites.push(cleanWebsite);
      console.log('Saving updated sites:', blockedSites); // Debug log
      await chrome.storage.sync.set({ blockedSites });
      
      websiteInput.value = '';
      websiteInput.style.background = 'rgba(255, 255, 255, 0.9)';
      websiteInput.style.borderLeft = '';
      
      // Hide current site hint
      const currentSiteHint = document.getElementById('currentSiteHint');
      if (currentSiteHint) {
        currentSiteHint.style.display = 'none';
      }
      
      await displayBlockedSites(blockedSites);
      showStatus(`Added ${cleanWebsite} to blocked list!`, 'success');
    } catch (error) {
      showStatus('Error adding website: ' + error.message, 'error');
      console.error('Error adding website:', error);
    }
  }
  
  // Remove a website from the blocked list (with password protection)
  async function removeWebsite(website) {
    console.log('removeWebsite called for:', website);
    try {
      const result = await chrome.storage.sync.get(['passwordHash']);
      const hasPassword = !!result.passwordHash;

      if (hasPassword) {
        await showPasswordModal('Remove Website', `Enter password to remove ${website}:`);
        await queuePendingUnlock('removeSite', website);
        showStatus(`Removal of ${website} scheduled in ${UNLOCK_DELAY_MINUTES} minutes — see Pending Changes below.`, 'success');
        return;
      }

      const blockedResult = await chrome.storage.sync.get(['blockedSites']);
      const blockedSites = blockedResult.blockedSites || [];
      const updatedSites = blockedSites.filter(site => site !== website);

      // Also clear any live/staged schedule data for the removed site so a
      // re-added site later doesn't inherit a stale schedule.
      const domain = cleanDomain(website);
      const { schedules = {}, pendingSchedules = {} } =
        await chrome.storage.sync.get(['schedules', 'pendingSchedules']);
      const updatedSchedules = { ...schedules };
      const updatedPendingSchedules = { ...pendingSchedules };
      delete updatedSchedules[domain];
      delete updatedPendingSchedules[domain];

      await chrome.storage.sync.set({
        blockedSites: updatedSites,
        schedules: updatedSchedules,
        pendingSchedules: updatedPendingSchedules,
      });
      await displayBlockedSites(updatedSites);
      showStatus(`Removed ${website} from blocked list!`, 'success');
    } catch (error) {
      if (error.message !== 'Password prompt cancelled') {
        showStatus('Error removing website: ' + error.message, 'error');
        console.error('Error removing website:', error);
      }
    }
  }
  
  // Describe a site's schedule state for display
  function describeSchedule(schedule, pending) {
    if (pending) {
      return pending.enabled
        ? `Change pending — allowed ${pending.start}–${pending.end} daily starting tomorrow`
        : 'Change pending — always blocked starting tomorrow';
    }
    if (schedule && schedule.enabled) {
      return `Allowed ${schedule.start}–${schedule.end} daily`;
    }
    return 'Always blocked';
  }

  // Display the list of blocked sites (with per-site schedule editor)
  async function displayBlockedSites(sites) {
    if (sites.length === 0) {
      sitesList.innerHTML = '<div class="empty-state">No websites blocked yet</div>';
      return;
    }

    const { schedules = {}, pendingSchedules = {} } =
      await chrome.storage.sync.get(['schedules', 'pendingSchedules']);

    sitesList.innerHTML = sites
      .map((site) => {
        const domain = cleanDomain(site);
        const schedule = schedules[domain];
        const pending = pendingSchedules[domain];
        const statusText = describeSchedule(schedule, pending);
        const source = pending || schedule || {};
        const start = source.start || '18:00';
        const end = source.end || '19:00';
        const checked = schedule && schedule.enabled ? 'checked' : '';

        return `
          <div class="site-item">
            <div class="site-row">
              <span class="site-name">${site}</span>
              <div class="site-actions">
                <button class="btn btn-small btn-schedule-toggle" data-site="${site}">⏰</button>
                <button class="btn btn-danger" data-site="${site}">Remove</button>
              </div>
            </div>
            <div class="schedule-status">${statusText}</div>
            <div class="schedule-editor" data-editor-for="${site}" style="display:none;">
              <label><input type="checkbox" class="schedule-enabled-input" data-site="${site}" ${checked}> Allow during window</label>
              <input type="time" class="schedule-start-input" data-site="${site}" value="${start}">
              <span>to</span>
              <input type="time" class="schedule-end-input" data-site="${site}" value="${end}">
              <button class="btn btn-primary btn-small schedule-save-btn" data-site="${site}">Save</button>
            </div>
          </div>
        `;
      })
      .join('');

    sitesList.querySelectorAll('.btn-danger[data-site]').forEach((button) => {
      button.addEventListener('click', (e) => {
        const site = e.target.getAttribute('data-site');
        if (site) {
          removeWebsite(site);
        }
      });
    });

    sitesList.querySelectorAll('.btn-schedule-toggle').forEach((button) => {
      button.addEventListener('click', (e) => {
        const site = e.target.getAttribute('data-site');
        const editor = sitesList.querySelector(`.schedule-editor[data-editor-for="${site}"]`);
        if (editor) {
          editor.style.display = editor.style.display === 'none' ? 'flex' : 'none';
        }
      });
    });

    sitesList.querySelectorAll('.schedule-save-btn').forEach((button) => {
      button.addEventListener('click', (e) => {
        const site = e.target.getAttribute('data-site');
        saveSiteSchedule(site);
      });
    });
  }

  // Save (or clear) the allowed-window schedule for a single site
  async function saveSiteSchedule(site) {
    const domain = cleanDomain(site);
    const editor = sitesList.querySelector(`.schedule-editor[data-editor-for="${site}"]`);
    const enabledInput = editor.querySelector('.schedule-enabled-input');
    const startInput = editor.querySelector('.schedule-start-input');
    const endInput = editor.querySelector('.schedule-end-input');

    const enabled = enabledInput.checked;
    const start = startInput.value;
    const end = endInput.value;

    const refresh = async () => {
      const { blockedSites = [] } = await chrome.storage.sync.get(['blockedSites']);
      await displayBlockedSites(blockedSites);
    };

    const { schedules = {}, passwordHash } = await chrome.storage.sync.get(['schedules', 'passwordHash']);

    if (!enabled) {
      const updated = { ...schedules };
      delete updated[domain];

      const { pendingSchedules = {} } = await chrome.storage.sync.get(['pendingSchedules']);
      const updatedPending = { ...pendingSchedules };
      delete updatedPending[domain];

      await chrome.storage.sync.set({ schedules: updated, pendingSchedules: updatedPending });
      showStatus(`Schedule removed for ${site} — always blocked.`, 'success');
      await refresh();
      return;
    }

    if (!start || !end) {
      showStatus('Please set both a start and end time.', 'error');
      return;
    }

    if (passwordHash) {
      try {
        await showPasswordModal('Change Schedule', `Enter password to allow ${site} during ${start}–${end}:`);
        const { pendingSchedules = {} } = await chrome.storage.sync.get(['pendingSchedules']);
        const updatedPending = {
          ...pendingSchedules,
          [domain]: { enabled: true, start, end, effectiveDate: tomorrowDateString() },
        };
        await chrome.storage.sync.set({ pendingSchedules: updatedPending });
        showStatus(`Schedule for ${site} will start tomorrow.`, 'success');
        await refresh();
      } catch (error) {
        if (error.message !== 'Password prompt cancelled') {
          showStatus('Error: ' + error.message, 'error');
        }
      }
    } else {
      const updated = { ...schedules, [domain]: { enabled: true, start, end } };
      await chrome.storage.sync.set({ schedules: updated });
      showStatus(`${site} now allowed ${start}–${end} daily.`, 'success');
      await refresh();
    }
  }
  
  // Show status message
  function showStatus(message, type) {
    status.textContent = message;
    status.className = `status ${type}`;
    status.style.display = 'block';
    
    setTimeout(() => {
      status.style.display = 'none';
    }, 3000);
  }
  
  // Validate domain format
  function isValidDomain(domain) {
    const domainRegex = /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
    return domainRegex.test(domain) && domain.includes('.');
  }
  
  // Password management functions
  async function hashPassword(password) {
    const encoder = new TextEncoder();
    const data = encoder.encode(password);
    const hash = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  
  async function verifyPassword(password) {
    const result = await chrome.storage.sync.get(['passwordHash']);
    if (!result.passwordHash) return false;
    
    const inputHash = await hashPassword(password);
    return inputHash === result.passwordHash;
  }
  
  async function setPassword(password) {
    const hash = await hashPassword(password);
    await chrome.storage.sync.set({ passwordHash: hash });
  }
  
  async function removePassword() {
    await chrome.storage.sync.remove(['passwordHash']);
  }
  
  // Password UI functions
  function updatePasswordStatus(hasPassword) {
    if (hasPassword) {
      passwordStatus.textContent = '🔒 Password protection enabled';
      passwordStatus.style.color = '#4CAF50';
      passwordBtn.textContent = 'Change Password';
    } else {
      passwordStatus.textContent = '🔓 No password protection';
      passwordStatus.style.color = '#ff9800';
      passwordBtn.textContent = 'Set Password';
    }
  }
  
  async function handlePasswordBtn() {
    const result = await chrome.storage.sync.get(['passwordHash']);
    const hasPassword = !!result.passwordHash;

    if (hasPassword) {
      try {
        await showPasswordModal('Verify Password', 'Enter your current password to manage protection:');
        showManageOptions();
      } catch (error) {
        if (error.message !== 'Password prompt cancelled') {
          showStatus('Error: ' + error.message, 'error');
        }
      }
    } else {
      try {
        const newPassword = await showNewPasswordModal('Set Password', 'Choose a password (min 4 characters):');
        if (newPassword) {
          await setPassword(newPassword);
          updatePasswordStatus(true);
          showStatus('Password protection enabled!', 'success');
        }
      } catch (error) {
        if (error.message !== 'Password prompt cancelled') {
          showStatus('Error: ' + error.message, 'error');
        }
      }
    }
  }
  
  // Modal functions
  let currentModalResolve = null;
  let currentModalReject = null;

  function resetModalToVerifyMode() {
    currentModalMode = 'verify';
    passwordInput.style.display = 'block';
    passwordInput.type = 'password';
    modalConfirm.style.display = 'inline-block';
    modalChangeBtn.style.display = 'none';
    modalRemoveBtn.style.display = 'none';
    modalCancel.textContent = 'Cancel';
  }

  function showManageOptions() {
    modalTitle.textContent = 'Manage Password';
    passwordInput.style.display = 'none';
    modalConfirm.style.display = 'none';
    modalChangeBtn.style.display = 'inline-block';
    modalRemoveBtn.style.display = 'inline-block';
    modalCancel.textContent = 'Close';
    modalStatus.style.display = 'none';
    recoverySection.style.display = 'none';
    passwordModal.style.display = 'block';
  }

  function showNewPasswordModal(title, message) {
    currentModalMode = 'setNew';
    return new Promise((resolve, reject) => {
      currentModalResolve = resolve;
      currentModalReject = reject;
      resetModalToVerifyMode();
      currentModalMode = 'setNew';
      modalTitle.textContent = title;
      passwordInput.placeholder = message || 'Enter new password (min 4 characters)';
      passwordInput.value = '';
      modalStatus.style.display = 'none';
      passwordModal.style.display = 'block';
      passwordInput.focus();
    });
  }

  async function handleChangePasswordClick() {
    passwordModal.style.display = 'none';
    const newPassword = await showNewPasswordModal('Change Password', 'Enter new password (min 4 characters):');
    if (newPassword) {
      await setPassword(newPassword);
      updatePasswordStatus(true);
      showStatus('Password changed successfully!', 'success');
    }
  }

  async function handleRemovePasswordClick() {
    passwordModal.style.display = 'none';
    resetModalToVerifyMode();
    await queuePendingUnlock('removePassword');
    showStatus(`Password removal scheduled in ${UNLOCK_DELAY_MINUTES} minutes — see Pending Changes below.`, 'success');
  }

  function showPasswordModal(title, message) {
    return new Promise((resolve, reject) => {
      resetModalToVerifyMode();
      currentModalResolve = resolve;
      currentModalReject = reject;

      modalTitle.textContent = title;
      passwordInput.placeholder = message || 'Enter password';
      passwordInput.value = '';
      modalStatus.style.display = 'none';
      passwordModal.style.display = 'block';
      passwordInput.focus();
      updateLockoutUI();
      renderRecoveryStatus();
    });
  }

  function closeModal() {
    passwordModal.style.display = 'none';
    if (lockoutIntervalId) {
      clearInterval(lockoutIntervalId);
      lockoutIntervalId = null;
    }
    if (recoveryIntervalId) {
      clearInterval(recoveryIntervalId);
      recoveryIntervalId = null;
    }
    if (currentModalReject) {
      currentModalReject(new Error('Password prompt cancelled'));
      currentModalReject = null;
      currentModalResolve = null;
    }
  }

  // Forgot-password recovery flow (separate from the pending-unlock queue):
  // a self-contained, storage-backed 1-hour mandatory delay after which the
  // user may remove password protection themselves. Nothing auto-applies
  // this — the user must click "Remove Password Now" once eligible, and that
  // click re-validates the elapsed time rather than trusting UI state alone.
  async function startRecoveryFlow() {
    const { passwordRecovery } = await chrome.storage.sync.get(['passwordRecovery']);
    if (!passwordRecovery) {
      await chrome.storage.sync.set({ passwordRecovery: { requestedAt: Date.now() } });
    }
    await renderRecoveryStatus();
  }

  async function cancelRecoveryFlow() {
    await chrome.storage.sync.remove(['passwordRecovery']);
    if (recoveryIntervalId) {
      clearInterval(recoveryIntervalId);
      recoveryIntervalId = null;
    }
    recoverySection.style.display = 'none';
  }

  async function completeRecoveryFlow() {
    const { passwordRecovery } = await chrome.storage.sync.get(['passwordRecovery']);
    if (!passwordRecovery || !hasElapsed(passwordRecovery.requestedAt, RECOVERY_DELAY_MINUTES, Date.now())) {
      return;
    }
    await removePassword();
    await chrome.storage.sync.remove(['passwordRecovery', 'passwordFailCount', 'passwordLockoutUntil']);
    updatePasswordStatus(false);
    if (recoveryIntervalId) {
      clearInterval(recoveryIntervalId);
      recoveryIntervalId = null;
    }
    recoverySection.style.display = 'none';
    passwordModal.style.display = 'none';
    if (currentModalReject) {
      currentModalReject(new Error('Password prompt cancelled'));
      currentModalReject = null;
      currentModalResolve = null;
    }
    showStatus('Password protection removed via recovery', 'success');
  }

  async function renderRecoveryStatus() {
    const { passwordRecovery } = await chrome.storage.sync.get(['passwordRecovery']);
    if (!passwordRecovery) {
      recoverySection.style.display = 'none';
      return;
    }

    recoverySection.style.display = 'block';

    const tick = async () => {
      const remaining = remainingMs(computeReadyAt(passwordRecovery.requestedAt, RECOVERY_DELAY_MINUTES), Date.now());
      if (remaining <= 0) {
        recoveryStatus.textContent = 'Recovery ready.';
        recoveryConfirmBtn.style.display = 'inline-block';
        if (recoveryIntervalId) {
          clearInterval(recoveryIntervalId);
          recoveryIntervalId = null;
        }
      } else {
        recoveryStatus.textContent = `Recovery available in ${formatSeconds(remaining / 1000)}.`;
        recoveryConfirmBtn.style.display = 'none';
      }
    };

    await tick();
    if (!recoveryIntervalId) {
      recoveryIntervalId = setInterval(tick, 1000);
    }
  }

  async function handleModalConfirm() {
    if (currentModalMode === 'setNew') {
      const value = passwordInput.value;
      if (!value || value.length < 4) {
        modalStatus.textContent = 'Password must be at least 4 characters';
        modalStatus.className = 'status error';
        modalStatus.style.display = 'block';
        return;
      }
      passwordModal.style.display = 'none';
      if (currentModalResolve) {
        currentModalResolve(value);
        currentModalResolve = null;
        currentModalReject = null;
      }
      return;
    }

    const lockout = await getActiveLockout();
    if (lockout.active) {
      modalStatus.textContent = `Too many attempts. Try again in ${formatSeconds(lockout.remainingMs / 1000)}.`;
      modalStatus.className = 'status error';
      modalStatus.style.display = 'block';
      return;
    }

    const password = passwordInput.value;
    if (!password) {
      modalStatus.textContent = 'Please enter a password';
      modalStatus.className = 'status error';
      modalStatus.style.display = 'block';
      return;
    }

    try {
      const isValid = await verifyPassword(password);
      if (isValid) {
        await chrome.storage.sync.set({ passwordFailCount: 0 });
        await chrome.storage.sync.remove(['passwordLockoutUntil']);
        passwordModal.style.display = 'none';
        if (currentModalResolve) {
          currentModalResolve(true);
          currentModalResolve = null;
          currentModalReject = null;
        }
      } else {
        const { passwordFailCount = 0 } = await chrome.storage.sync.get(['passwordFailCount']);
        const newFailCount = passwordFailCount + 1;
        const lockoutSeconds = getLockoutSeconds(newFailCount);
        const updates = { passwordFailCount: newFailCount };
        if (lockoutSeconds > 0) {
          updates.passwordLockoutUntil = Date.now() + lockoutSeconds * 1000;
        }
        await chrome.storage.sync.set(updates);

        if (lockoutSeconds > 0) {
          modalStatus.textContent = `Incorrect password. Try again in ${formatSeconds(lockoutSeconds)}.`;
        } else {
          modalStatus.textContent = `Incorrect password (attempt ${newFailCount})`;
        }
        modalStatus.className = 'status error';
        modalStatus.style.display = 'block';
        passwordInput.value = '';
        passwordInput.focus();
        await updateLockoutUI();
      }
    } catch (error) {
      modalStatus.textContent = 'Error verifying password';
      modalStatus.className = 'status error';
      modalStatus.style.display = 'block';
    }
  }
  
     // Refresh current site detection
  async function refreshCurrentSite() {
    // Clear current input and styling
    websiteInput.value = '';
    websiteInput.style.background = 'rgba(255, 255, 255, 0.9)';
    websiteInput.style.borderLeft = '';
    websiteInput.placeholder = 'Detecting current website...';
    
    const currentSiteHint = document.getElementById('currentSiteHint');
    if (currentSiteHint) {
      currentSiteHint.style.display = 'none';
    }
    
    // Re-detect current website
    await prefillCurrentWebsite();
  }

   // Prefill current website hostname
  async function prefillCurrentWebsite() {
    try {
      // Get the current active tab
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      
      if (tab && tab.url) {
        const url = new URL(tab.url);
        const hostname = url.hostname.toLowerCase();
        
        // Skip chrome:// and extension:// URLs
        if (hostname.startsWith('chrome') || hostname.startsWith('extension') || hostname === '') {
          return;
        }
        
        // Clean the hostname (remove www.)
        const cleanHostname = hostname.replace(/^www\./, '');
        
        // Check if it's already blocked
        const result = await chrome.storage.sync.get(['blockedSites']);
        const blockedSites = result.blockedSites || [];
        const isAlreadyBlocked = blockedSites.some(site => {
          const cleanSite = site.replace(/^(https?:\/\/)?(www\.)?/, '').toLowerCase();
          return cleanSite === cleanHostname || hostname === cleanSite;
        });
        
        if (isAlreadyBlocked) {
          // Show that current site is already blocked
          websiteInput.placeholder = `${cleanHostname} (already blocked)`;
          websiteInput.style.background = 'rgba(244, 67, 54, 0.1)';
          websiteInput.style.borderLeft = '3px solid #f44336';
        } else {
          // Prefill with current hostname
          websiteInput.value = cleanHostname;
          websiteInput.placeholder = 'e.g., facebook.com, twitter.com';
          websiteInput.style.background = 'rgba(76, 175, 80, 0.1)';
          websiteInput.style.borderLeft = '3px solid #4CAF50';
          
          // Show hint about current site
          const currentSiteHint = document.getElementById('currentSiteHint');
          if (currentSiteHint) {
            currentSiteHint.style.display = 'flex';
            const hintText = currentSiteHint.querySelector('.hint-text');
            if (hintText) {
              hintText.textContent = `Current website (${cleanHostname}) detected and prefilled!`;
            }
          }
          
          // Show helpful message
          showStatus(`Ready to block current site: ${cleanHostname}`, 'success');
        }
        
        console.log(`🌐 Current site: ${cleanHostname} (blocked: ${isAlreadyBlocked})`);
      }
    } catch (error) {
      console.log('Could not get current tab info:', error);
      // This is normal when popup is opened from extensions page
    }
  }
  
  // Make functions globally accessible for event handlers
  window.removeWebsite = removeWebsite;
}); 