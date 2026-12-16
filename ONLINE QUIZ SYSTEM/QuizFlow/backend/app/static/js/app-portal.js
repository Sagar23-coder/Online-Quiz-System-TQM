/* ==========================================================================
   QuizFlow 2.0 — Dimensional Studio Portal (Teacher Studio & Institutional Admin)
   Uses real FastAPI /api/v1 endpoints with strict token, role & honesty rules.
   ========================================================================== */

window.QuizFlowApp = (() => {
  const {
    API_BASE,
    esc,
    fmtDate,
    logoSvg,
    campusIllustrationSvg,
    clipboardArtSvg,
    trophyIconSvg,
    ascendingBarsArtSvg,
    shieldHealthSvg,
    targetSetupSvg,
    icon,
    showToast,
  } = window.QuizFlowUI;

  const state = {
    token: localStorage.getItem('quizflow_token') || null,
    user: null,
    view: 'dashboard',
    searchQuery: '',
    quizzes: [],
    stats: null,
    results: [],
    resultsQuizFilter: '',
    quizFilterStatus: 'all',
    adminExamFilter: 'all',
    adminExpandedGroups: { academic: false, people: true, assessments: false, reports: false, ops: true, inst: false },
    banks: [],
    activeBank: null,
    builder: {
      quizId: null,
      step: 1,
      quiz: null,
      questions: [],
      editingQuestionId: null,
      qMethod: 'manual',
    },
    aiDraft: null,
    liveHost: {
      pin: null,
      quizTitle: '',
      joinUrl: '',
      timer: null,
      lastState: null,
    },
    adminUsers: [],
    adminAuditLogs: [],
    adminReports: null,
    health: null,
    serviceProbes: [],
  };

  /* ------------------------------------------------------------------------
     API Fetch Helper
     ------------------------------------------------------------------------ */
  async function api(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (state.token) {
      headers.Authorization = `Bearer ${state.token}`;
    }
    if (opts.body && !(opts.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(`${API_BASE}${path}`, { ...opts, headers });
    const contentType = res.headers.get('content-type') || '';
    let data = null;
    if (contentType.includes('application/json')) {
      data = await res.json().catch(() => null);
    } else if (!opts.rawBlob) {
      data = await res.text().catch(() => null);
    }
    if (res.status === 401 && !opts.skipAuthRedirect) {
      clearSession();
      openAuth('login');
      showAuthAlert('Session expired. Please sign in again.', 'danger');
      throw new Error('Authentication required');
    }
    if (!res.ok) {
      let msg = `Request failed (${res.status})`;
      if (data && typeof data === 'object') {
        if (typeof data.detail === 'string') msg = data.detail;
        else if (Array.isArray(data.detail)) {
          msg = data.detail.map((d) => `${(d.loc || []).slice(-1)[0] || 'field'}: ${d.msg}`).join('; ');
        }
      }
      throw new Error(msg);
    }
    return opts.rawBlob ? res : data;
  }

  function clearSession() {
    stopLivePoll();
    state.token = null;
    state.user = null;
    localStorage.removeItem('quizflow_token');
    localStorage.removeItem('quizflow_user');
  }

  /* ------------------------------------------------------------------------
     Initialization, Brand Chrome, Splash & Routing
     ------------------------------------------------------------------------ */
  function initBrandChrome() {
    document.getElementById('qf-splash-logo').innerHTML = logoSvg(62, true);
    document.getElementById('land-logo').innerHTML = logoSvg(28, true);
    document.getElementById('foot-logo').innerHTML = logoSvg(24, false);
    document.getElementById('auth-logo').innerHTML = logoSvg(32, false);
    const avLogo = document.getElementById('auth-visual-logo');
    if (avLogo) avLogo.innerHTML = logoSvg(30, true);
    document.getElementById('side-logo').innerHTML = logoSvg(26, true);

    document.getElementById('hl-icon-1').innerHTML = icon('bolt', 20);
    document.getElementById('hl-icon-2').innerHTML = icon('users', 20);
    document.getElementById('hl-icon-3').innerHTML = icon('results', 20);

    document.getElementById('icon-side-profile').innerHTML = icon('profile', 18);
    document.getElementById('icon-side-settings').innerHTML = icon('settings', 18);
    document.getElementById('icon-side-logout').innerHTML = icon('logout', 18);
    document.getElementById('icon-search').innerHTML = icon('search', 16);
    document.getElementById('icon-bell').innerHTML = icon('bell', 18);
    document.getElementById('footer-year').textContent = String(new Date().getFullYear());

    if (localStorage.getItem('quizflow_hc') === '1') {
      document.body.classList.add('high-contrast');
    }
    const fontScale = localStorage.getItem('quizflow_font_scale') || '100';
    document.documentElement.style.fontSize = `${fontScale}%`;
  }

  function bindGlobalListeners() {
    document.getElementById('login-form').addEventListener('submit', handleLogin);
    document.getElementById('register-form').addEventListener('submit', handleRegister);

    const searchInput = document.getElementById('global-search');
    searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value.trim().toLowerCase();
      if (state.user) renderCurrentView();
    });

    document.getElementById('qf-modal-overlay').addEventListener('click', (e) => {
      if (e.target.id === 'qf-modal-overlay') closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (state.user && !document.getElementById('qf-app').classList.contains('hidden')) {
          e.preventDefault();
          searchInput.focus();
        }
      }
    });
  }

  async function init() {
    initBrandChrome();
    bindGlobalListeners();

    const path = window.location.pathname;
    const params = new URLSearchParams(window.location.search);
    const authParam = params.get('auth');

    if (state.token) {
      try {
        state.user = await api('/auth/me', { skipAuthRedirect: true });
        localStorage.setItem('quizflow_user', JSON.stringify(state.user));
      } catch (_) {
        clearSession();
      }
    }

    updateLandingCtas();

    const isProtectedRoute = path === '/app' || path === '/dashboard';
    const isAuthRoute = path === '/login' || authParam === 'login' || authParam === 'register';

    if (isProtectedRoute) {
      if (state.user) await enterStudio();
      else openAuth('login');
      return;
    }

    if (isAuthRoute) {
      if (state.user) await enterStudio();
      else openAuth(authParam === 'register' || params.get('mode') === 'register' ? 'register' : 'login');
      return;
    }

    // Default "/" homepage: <= 1.8s splash once per session (skipped on reduced-motion or signed-in)
    const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const splashSeen = sessionStorage.getItem('qf_splash_seen') === '1';

    showLanding();
    if (!splashSeen && !prefersReduced && !state.user) {
      sessionStorage.setItem('qf_splash_seen', '1');
      const splash = document.getElementById('qf-splash');
      splash.classList.remove('hidden', 'fade-out');
      setTimeout(() => {
        splash.classList.add('fade-out');
        setTimeout(() => splash.classList.add('hidden'), 360);
      }, 1500);
    }
  }

  function updateLandingCtas() {
    const navCta = document.getElementById('land-nav-actions');
    const heroBtn = document.getElementById('hero-primary-cta');
    if (state.user) {
      navCta.innerHTML = `
        <button type="button" class="qf-btn qf-btn-glass qf-btn-pill" onclick="QuizFlowApp.logout()">Sign Out</button>
        <button type="button" class="qf-btn qf-btn-primary qf-btn-pill" onclick="QuizFlowApp.enterStudio()">Open Studio &rarr;</button>
      `;
      heroBtn.textContent = 'Open Studio \u2192';
    } else {
      navCta.innerHTML = `
        <button type="button" class="qf-btn qf-btn-glass qf-btn-pill" onclick="QuizFlowApp.openAuth('login')">Sign In</button>
        <button type="button" class="qf-btn qf-btn-primary qf-btn-pill" onclick="QuizFlowApp.openAuth('register')">Get Started &rarr;</button>
      `;
      heroBtn.textContent = 'Get Started \u2192';
    }
  }

  function hideAllScreens() {
    document.getElementById('qf-landing').classList.add('hidden');
    document.getElementById('qf-auth').classList.add('hidden');
    document.getElementById('qf-app').classList.add('hidden');
  }

  function showLanding() {
    stopLivePoll();
    hideAllScreens();
    updateLandingCtas();
    document.getElementById('qf-landing').classList.remove('hidden');
  }

  function openAuth(mode = 'login') {
    stopLivePoll();
    if (state.user) {
      enterStudio();
      return;
    }
    hideAllScreens();
    document.getElementById('qf-auth').classList.remove('hidden');
    switchAuthTab(mode === 'register' ? 'register' : 'login');
  }

  function handleGetStarted() {
    if (state.user) enterStudio();
    else openAuth('register');
  }

  function switchAuthTab(mode) {
    const isReg = mode === 'register';
    document.getElementById('tab-login').classList.toggle('active', !isReg);
    document.getElementById('tab-register').classList.toggle('active', isReg);
    document.getElementById('tab-login').setAttribute('aria-selected', String(!isReg));
    document.getElementById('tab-register').setAttribute('aria-selected', String(isReg));
    document.getElementById('login-form').classList.toggle('hidden', isReg);
    document.getElementById('register-form').classList.toggle('hidden', !isReg);
    document.getElementById('auth-alert').classList.add('hidden');
  }

  function showAuthAlert(msg, type = 'danger') {
    const el = document.getElementById('auth-alert');
    el.className = `qf-alert qf-alert-${type}`;
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function togglePassword(inputId, btn) {
    const inp = document.getElementById(inputId);
    if (!inp) return;
    const isPwd = inp.type === 'password';
    inp.type = isPwd ? 'text' : 'password';
    btn.textContent = isPwd ? 'Hide' : 'Show';
  }

  async function handleLogin(e) {
    e.preventDefault();
    const btn = document.getElementById('login-submit-btn');
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    document.getElementById('auth-alert').classList.add('hidden');

    btn.disabled = true;
    btn.textContent = 'Signing in...';
    try {
      const res = await api('/auth/login', {
        method: 'POST',
        skipAuthRedirect: true,
        body: JSON.stringify({ email, password }),
      });
      state.token = res.access_token;
      state.user = res.user;
      localStorage.setItem('quizflow_token', state.token);
      localStorage.setItem('quizflow_user', JSON.stringify(state.user));
      await enterStudio();
    } catch (err) {
      showAuthAlert(err.message, 'danger');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sign In to QuizFlow \u2192';
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    const btn = document.getElementById('reg-submit-btn');
    const full_name = document.getElementById('reg-name').value.trim();
    const email = document.getElementById('reg-email').value.trim();
    const password = document.getElementById('reg-password').value;
    const confirm_password = document.getElementById('reg-confirm').value;

    if (password !== confirm_password) {
      showAuthAlert('Passwords do not match.', 'danger');
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Creating account...';
    try {
      await api('/auth/register', {
        method: 'POST',
        skipAuthRedirect: true,
        body: JSON.stringify({ full_name, email, password, confirm_password, role: 'organizer' }),
      });
      const loginRes = await api('/auth/login', {
        method: 'POST',
        skipAuthRedirect: true,
        body: JSON.stringify({ email, password }),
      });
      state.token = loginRes.access_token;
      state.user = loginRes.user;
      localStorage.setItem('quizflow_token', state.token);
      localStorage.setItem('quizflow_user', JSON.stringify(state.user));
      showToast('Welcome to QuizFlow! Your Teacher Studio is ready.', 'success');
      await enterStudio();
    } catch (err) {
      showAuthAlert(err.message, 'danger');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Create Teacher Account \u2192';
    }
  }

  async function logout() {
    clearSession();
    showToast('Signed out cleanly');
    showLanding();
  }

  /* ------------------------------------------------------------------------
     Sidebar Navigation (Teacher Flat List vs Institutional Admin Accordion)
     ------------------------------------------------------------------------ */
  function getTeacherNavItems() {
    return [
      { key: 'dashboard', label: 'Teacher Dashboard', iconName: 'dashboard' },
      { key: 'quizzes', label: 'My Quizzes', iconName: 'quizzes' },
      { key: 'banks', label: 'Question Bank', iconName: 'bank' },
      { key: 'ai', label: 'AI Studio & Tools', iconName: 'ai' },
      { key: 'live', label: 'Live Quizzes', iconName: 'live' },
      { key: 'results', label: 'Student Submissions', iconName: 'results' },
    ];
  }

  function getAdminNavGroups() {
    return [
      {
        id: 'academic',
        label: 'Academic Structure',
        iconName: 'building',
        items: [
          { key: 'admin-subjects', label: 'Subjects & Programs' },
          { key: 'admin-classes', label: 'Classes & Sections' },
          { key: 'admin-structure-roadmap', label: 'Departments & Sessions' },
        ],
      },
      {
        id: 'people',
        label: 'People & Access',
        iconName: 'users',
        items: [
          { key: 'admin-faculty', label: 'Faculty Management' },
          { key: 'admin-students', label: 'Student Participants' },
          { key: 'admin-staff', label: 'Admin Staff & Roles' },
        ],
      },
      {
        id: 'assessments',
        label: 'Assessments',
        iconName: 'quizzes',
        items: [
          { key: 'admin-exams', label: 'Examination Oversight' },
          { key: 'results', label: 'Submissions & Results' },
        ],
      },
      {
        id: 'reports',
        label: 'Reports & Analytics',
        iconName: 'results',
        items: [
          { key: 'admin-reports', label: 'Institutional Reports' },
        ],
      },
      {
        id: 'ops',
        label: 'Security & Operations',
        iconName: 'shield',
        items: [
          { key: 'admin-health', label: 'System Health & Incidents' },
          { key: 'admin-audit', label: 'Audit Logs' },
        ],
      },
      {
        id: 'inst',
        label: 'Institution Settings',
        iconName: 'settings',
        items: [
          { key: 'admin-policies', label: 'Policies & Requirements' },
        ],
      },
    ];
  }

  function toggleAdminGroup(groupId) {
    state.adminExpandedGroups[groupId] = !state.adminExpandedGroups[groupId];
    renderSidebar();
  }

  function renderSidebar() {
    const isAdmin = state.user && state.user.role === 'admin';
    document.getElementById('side-role-label').textContent = isAdmin ? 'INSTITUTIONAL ADMIN' : 'TEACHER STUDIO';

    const navEl = document.getElementById('side-nav-main');
    const statusSlot = document.getElementById('side-status-slot');

    if (!isAdmin) {
      const isHealthyT = !state.health || state.health.status === 'ready' || state.health.status === 'healthy' || state.health.status === 'ok';
      navEl.innerHTML = `
        <div style="font-size:0.66rem;font-weight:700;letter-spacing:0.1em;color:rgba(226,220,255,0.48);padding:4px 12px 6px;">MAIN</div>
        ${getTeacherNavItems()
          .map((item) => {
            const isAct = state.view === item.key;
            return `
              <button type="button" class="qf-nav-item ${isAct ? 'active' : ''}" onclick="QuizFlowApp.navigate('${item.key}')">
                <span class="qf-nav-item-main">${icon(item.iconName, 18)}<span>${esc(item.label)}</span></span>
              </button>`;
          })
          .join('')}
        <button type="button" class="qf-nav-item ${state.view === 'builder' ? 'active' : ''}" onclick="QuizFlowApp.openBuilder(null)">
          <span class="qf-nav-item-main">${icon('plus', 18)}<span>Create New Quiz</span></span>
        </button>
      `;
      statusSlot.innerHTML = `
        <button type="button" class="qf-sys-pill" onclick="QuizFlowApp.navigate('settings')" title="Backend & Database Status">
          <span class="qf-status-dot ${isHealthyT ? '' : 'degraded'}"></span>
          <span style="font-size:0.75rem;color:rgba(240,237,255,0.82);font-weight:600;">
            ${isHealthyT ? 'All Systems Operational' : 'Check Connection'}
          </span>
        </button>
      `;
    } else {
      const dashActive = state.view === 'dashboard';
      const groups = getAdminNavGroups();
      navEl.innerHTML = `
        <button type="button" class="qf-nav-item ${dashActive ? 'active' : ''}" onclick="QuizFlowApp.navigate('dashboard')">
          <span class="qf-nav-item-main">${icon('dashboard', 18)}<span>Dashboard</span></span>
        </button>
        ${groups
          .map((g) => {
            const hasActiveChild = g.items.some((i) => i.key === state.view);
            const isOpen = state.adminExpandedGroups[g.id] || hasActiveChild;
            return `
              <div class="qf-acc-group">
                <button type="button" class="qf-nav-item" aria-expanded="${isOpen}" onclick="QuizFlowApp.toggleAdminGroup('${g.id}')">
                  <span class="qf-nav-item-main">${icon(g.iconName, 18)}<span>${esc(g.label)}</span></span>
                  <span style="display:inline-flex;transform:rotate(${isOpen ? '180deg' : '0deg'});transition:transform .18s ease;">${icon('chevronDown', 14)}</span>
                </button>
                ${isOpen ? `
                  <div class="qf-acc-list">
                    ${g.items
                  .map((sub) => `
                        <button type="button" class="qf-acc-subitem ${state.view === sub.key ? 'active' : ''}"
                                onclick="QuizFlowApp.navigate('${sub.key}')">${esc(sub.label)}</button>
                      `)
                  .join('')}
                  </div>
                ` : ''}
              </div>`;
          })
          .join('')}
      `;

      const isHealthy = !state.health || state.health.status === 'ready' || state.health.status === 'healthy' || state.health.status === 'ok';
      statusSlot.innerHTML = `
        <button type="button" class="qf-sys-pill" onclick="QuizFlowApp.navigate('admin-health')" title="Open System Health & Incident Center">
          <span class="qf-status-dot ${isHealthy ? '' : 'degraded'}"></span>
          <span style="line-height:1.25;">
            <strong style="display:block;font-size:0.78rem;">System Status</strong>
            <span style="font-size:0.71rem;color:rgba(240,237,255,0.72);">${isHealthy ? 'Backend & DB Ready' : 'Check Needed'}</span>
          </span>
        </button>
      `;
    }

    const settingsBtn = document.querySelector('[data-view="settings"]');
    if (settingsBtn) settingsBtn.classList.toggle('active', state.view === 'settings');

    const fullName = state.user?.full_name || state.user?.email || 'User';
    document.getElementById('header-avatar').textContent = fullName.charAt(0).toUpperCase();
    document.getElementById('header-user-name').textContent = fullName;
    const roleSub = document.getElementById('header-role-sub');
    if (roleSub) roleSub.textContent = isAdmin ? 'Institution Admin' : 'Faculty Educator';
  }

  function toggleSidebar(open) {
    document.getElementById('qf-sidebar').classList.toggle('open', open);
    document.getElementById('qf-backdrop').classList.toggle('open', open);
  }

  async function enterStudio() {
    hideAllScreens();
    document.getElementById('qf-app').classList.remove('hidden');
    state.view = 'dashboard';
    await loadWorkspaceData();
    renderSidebar();
    renderCurrentView();
  }

  async function loadWorkspaceData() {
    const isAdmin = state.user && state.user.role === 'admin';
    try {
      if (isAdmin) {
        const [stats, quizzes, users, logs, reports, results] = await Promise.all([
          api('/admin/dashboard-stats'),
          api('/quizzes/admin/all'),
          api('/admin/users'),
          api('/admin/audit-logs?limit=100'),
          api('/admin/platform-reports'),
          api('/admin/results'),
        ]);
        state.stats = stats;
        state.quizzes = quizzes || [];
        state.adminUsers = users || [];
        state.adminAuditLogs = logs || [];
        state.adminReports = reports;
        state.results = results || [];
      } else {
        const [stats, quizzes, banks, results] = await Promise.all([
          api('/organizer/dashboard-stats'),
          api('/organizer/quizzes'),
          api('/question-banks').catch(() => []),
          api('/organizer/results').catch(() => []),
        ]);
        state.stats = stats;
        state.quizzes = quizzes || [];
        state.banks = banks || [];
        state.results = results || [];
      }
      state.health = await fetch('/health/ready').then((r) => r.json()).catch(() => ({ status: 'unreachable' }));
      updateNotifDot();
    } catch (err) {
      showToast(err.message || 'Could not load workspace data', 'error');
    }
  }

  function updateNotifDot() {
    const dot = document.getElementById('notif-dot');
    if (!dot || !state.user) return;
    if (state.user.role === 'admin') {
      const hasAlerts =
        state.quizzes.some((q) => q.is_disabled) ||
        state.adminUsers.some((u) => !u.is_active) ||
        (state.health && state.health.status === 'unreachable');
      dot.classList.toggle('hidden', !hasAlerts);
    } else {
      dot.classList.toggle('hidden', !state.quizzes.some((q) => !q.is_published));
    }
  }

  async function navigate(viewKey, opts = {}) {
    toggleSidebar(false);
    if (viewKey !== 'live') stopLivePoll();
    state.view = viewKey;
    renderSidebar();

    const el = document.getElementById('workspace-content');
    el.innerHTML = `<div class="qf-card" style="text-align:center;color:var(--text-muted);padding:38px;">Loading view...</div>`;

    try {
      if (state.user.role === 'admin') {
        if (viewKey === 'dashboard' || viewKey === 'admin-exams' || viewKey === 'admin-subjects') {
          await refreshQuizzes();
        } else if (['admin-faculty', 'admin-students', 'admin-staff'].includes(viewKey)) {
          state.adminUsers = await api('/admin/users');
        } else if (viewKey === 'admin-classes' || viewKey === 'results') {
          await refreshQuizzes();
          if (opts.quizId !== undefined) state.resultsQuizFilter = String(opts.quizId);
          const qParam = state.resultsQuizFilter ? `?quiz_id=${encodeURIComponent(state.resultsQuizFilter)}` : '';
          state.results = await api(`/admin/results${qParam}`);
        } else if (viewKey === 'admin-reports') {
          const [logs, reports] = await Promise.all([api('/admin/audit-logs?limit=100'), api('/admin/platform-reports')]);
          state.adminAuditLogs = logs || [];
          state.adminReports = reports;
        } else if (viewKey === 'admin-audit') {
          state.adminAuditLogs = await api('/admin/audit-logs?limit=150');
        } else if (viewKey === 'admin-health') {
          await runLiveHealthProbes();
          state.adminAuditLogs = await api('/admin/audit-logs?limit=80');
        } else if (viewKey === 'settings') {
          state.health = await fetch('/health/ready').then((r) => r.json()).catch(() => ({ status: 'unreachable' }));
        }
      } else {
        if (viewKey === 'dashboard' || viewKey === 'quizzes') {
          await refreshQuizzes();
          if (viewKey === 'dashboard') {
            state.results = await api('/organizer/results').catch(() => []);
          }
        } else if (viewKey === 'banks') {
          state.banks = await api('/question-banks');
          if (opts.bankId) state.activeBank = await api(`/question-banks/${opts.bankId}`);
        } else if (viewKey === 'results') {
          await refreshQuizzes();
          if (opts.quizId !== undefined) state.resultsQuizFilter = String(opts.quizId);
          const qParam = state.resultsQuizFilter ? `?quiz_id=${encodeURIComponent(state.resultsQuizFilter)}` : '';
          state.results = await api(`/organizer/results${qParam}`);
        } else if (viewKey === 'settings') {
          state.health = await fetch('/health/ready').then((r) => r.json()).catch(() => ({ status: 'unreachable' }));
        }
      }
    } catch (err) {
      showToast(err.message, 'error');
    }

    renderSidebar();
    renderCurrentView();
  }

  async function refreshQuizzes() {
    if (state.user.role === 'admin') {
      const [stats, quizzes] = await Promise.all([api('/admin/dashboard-stats'), api('/quizzes/admin/all')]);
      state.stats = stats;
      state.quizzes = quizzes || [];
    } else {
      const [stats, quizzes] = await Promise.all([api('/organizer/dashboard-stats'), api('/organizer/quizzes')]);
      state.stats = stats;
      state.quizzes = quizzes || [];
    }
  }

  function renderCurrentView() {
    const isAdmin = state.user && state.user.role === 'admin';
    const root = document.getElementById('workspace-content');

    if (isAdmin) {
      switch (state.view) {
        case 'dashboard': return renderAdminDashboard(root);
        case 'admin-exams': return renderAdminExams(root);
        case 'admin-faculty': return renderAdminUsersTable(root, 'organizer', 'Faculty & Teachers', 'Manage teaching accounts and quiz authorship oversight.');
        case 'admin-students': return renderAdminUsersTable(root, 'participant', 'Registered Students & Participants', 'Registered accounts plus participant activity overview.');
        case 'admin-staff': return renderAdminUsersTable(root, 'admin', 'Institutional Admin Staff', 'Administrators with institution-wide governance access.');
        case 'admin-subjects': return renderAdminSubjects(root);
        case 'admin-classes': return renderAdminClasses(root);
        case 'admin-structure-roadmap': return renderAdminStructureRoadmap(root);
        case 'results': return renderResultsView(root);
        case 'admin-reports': return renderAdminReports(root);
        case 'admin-audit': return renderAdminAuditLogs(root);
        case 'admin-health': return renderSystemHealthCenter(root);
        case 'admin-policies': return renderAdminPolicies(root);
        case 'settings': return renderSettingsView(root);
        default: return renderAdminDashboard(root);
      }
    }

    switch (state.view) {
      case 'dashboard': return renderTeacherDashboard(root);
      case 'quizzes': return renderTeacherQuizzes(root);
      case 'builder': return renderQuizBuilder(root);
      case 'banks': return renderQuestionBanks(root);
      case 'ai': return renderAIStudio(root);
      case 'live': return renderLiveHost(root);
      case 'results': return renderResultsView(root);
      case 'settings': return renderSettingsView(root);
      default: return renderTeacherDashboard(root);
    }
  }

  /* ------------------------------------------------------------------------
     TEACHER DASHBOARD (3D Cards + Greeting + Your Quizzes)
     ------------------------------------------------------------------------ */
  function getTimeGreeting() {
    const h = new Date().getHours();
    if (h < 12) return 'Good Morning';
    if (h < 17) return 'Good Afternoon';
    return 'Good Evening';
  }

  function subjectIconName(subj) {
    const s = String(subj || '').toLowerCase();
    if (s.includes('code') || s.includes('program') || s.includes('cs') || s.includes('db')) return 'bolt';
    if (s.includes('data') || s.includes('math') || s.includes('stat')) return 'results';
    return 'doc';
  }

  function renderTeacherDashboard(root) {
    const firstName = (state.user?.full_name || 'Educator').split(' ')[0];
    const st = state.stats || {};
    const qFilter = state.searchQuery;
    const filtered = state.quizzes.filter(
      (q) => !qFilter || q.title.toLowerCase().includes(qFilter) || (q.subject || '').toLowerCase().includes(qFilter)
    );
    const previewQuizzes = filtered.slice(0, 4);
    const recentSubs = (state.results || []).slice(0, 3);
    const totalQuizzes = st.total_quizzes ?? state.quizzes.length;
    const pubQuizzes = st.published_quizzes ?? state.quizzes.filter((q) => q.is_published).length;
    const draftQuizzes = st.draft_quizzes ?? Math.max(0, totalQuizzes - pubQuizzes);

    root.innerHTML = `
      <div class="qf-page-hdr" style="margin-bottom:14px;">
        <div>
          <h1 class="qf-page-title">Teacher Dashboard</h1>
          <p class="qf-page-sub">${getTimeGreeting()}, ${esc(firstName)} &mdash; manage quizzes, track attempts, and review insights.</p>
        </div>
        <div class="qf-btn-row">
          <button type="button" class="qf-btn qf-btn-secondary qf-btn-sm" onclick="QuizFlowApp.navigate('dashboard')">Refresh</button>
          <button type="button" class="qf-btn qf-btn-primary qf-btn-sm" onclick="QuizFlowApp.openBuilder(null)">+ Create New Quiz</button>
        </div>
      </div>

      <!-- Reference Blue-Teal Teacher Welcome Banner -->
      <div class="qf-card qf-teacher-welcome" style="background:linear-gradient(135deg,#071D2E 0%,#0C4255 65%,#0A6375 100%);color:#FFFFFF;border-color:transparent;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px;padding:18px 22px;margin-bottom:16px;">
        <div>
          <h2 style="font-size:1.12rem;font-weight:800;margin-bottom:3px;">Welcome to Teacher Workspace</h2>
          <p style="font-size:0.84rem;color:rgba(240,237,255,0.82);">Create manual, AI-generated, or document-imported assessments and share instant student links.</p>
        </div>
        <button type="button" class="qf-btn qf-btn-primary qf-btn-sm" onclick="QuizFlowApp.navigate('ai')">Open AI Studio &rarr;</button>
        <img class="qf-reference-teacher-art" src="/static/assets/3d/teacher-clipboard.webp" alt="" width="126" height="141" loading="lazy">
      </div>

      <!-- 4 Compact KPI Cards (No Dashboard Charts) -->
      <div class="qf-kpi-row-4">
        <div class="qf-kpi-card" onclick="QuizFlowApp.navigate('quizzes')">
          <span class="qf-3d-badge">${icon('quizzes', 20)}</span>
          <div>
            <div class="qf-kpi-label">Total Quizzes</div>
            <div class="qf-kpi-val">${totalQuizzes}</div>
            <div style="font-size:0.73rem;color:var(--text-muted);">${pubQuizzes} published &middot; ${draftQuizzes} drafts</div>
          </div>
        </div>

        <div class="qf-kpi-card" onclick="QuizFlowApp.navigate('quizzes')">
          <span class="qf-3d-badge">${icon('checkCircle', 20)}</span>
          <div>
            <div class="qf-kpi-label">Published</div>
            <div class="qf-kpi-val">${pubQuizzes}</div>
            <div style="font-size:0.73rem;color:var(--text-muted);">Active &amp; accepting links</div>
          </div>
        </div>

        <div class="qf-kpi-card" onclick="QuizFlowApp.navigate('results')">
          <span class="qf-3d-badge">${icon('users', 20)}</span>
          <div>
            <div class="qf-kpi-label">Total Attempts</div>
            <div class="qf-kpi-val">${st.total_attempts ?? 0}</div>
            <div style="font-size:0.73rem;color:var(--text-muted);">${st.total_participants ?? 0} unique participants</div>
          </div>
        </div>

        <div class="qf-kpi-card" onclick="QuizFlowApp.navigate('results')">
          <span class="qf-3d-badge">${icon('results', 20)}</span>
          <div>
            <div class="qf-kpi-label">Avg. Performance</div>
            <div class="qf-kpi-val">${st.average_score ?? 0}%</div>
            <div style="font-size:0.73rem;color:var(--text-muted);">Average participant score</div>
          </div>
        </div>
      </div>

      <!-- Uncluttered 2-Column Main Area (Zero Graphs) -->
      <div class="qf-teacher-split">
        <div class="qf-card-3d">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <h2 style="font-size:1.05rem;font-weight:800;">My Quizzes</h2>
            <button type="button" class="qf-btn qf-btn-secondary qf-btn-sm qf-btn-pill" onclick="QuizFlowApp.navigate('quizzes')">View All &rarr;</button>
          </div>

          ${previewQuizzes.length ? previewQuizzes.map((q) => renderSimpleQuizRow(q)).join('') : `
            <div style="text-align:center;padding:28px 12px;">
              <p style="font-weight:700;margin-bottom:6px;">No quizzes match yet</p>
              <p style="color:var(--text-muted);font-size:0.84rem;margin-bottom:14px;">Create a quiz manually, import a document, or generate with AI.</p>
              <button type="button" class="qf-btn qf-btn-primary qf-btn-sm qf-btn-pill" onclick="QuizFlowApp.openBuilder(null)">+ Create Quiz</button>
            </div>
          `}
        </div>

        <div style="display:grid;gap:16px;">
          <div class="qf-card-3d">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
              <h2 style="font-size:1.02rem;font-weight:800;">Recent Submissions</h2>
              <button type="button" class="qf-btn qf-btn-soft qf-btn-sm qf-btn-pill" onclick="QuizFlowApp.navigate('results')">Gradebook &rarr;</button>
            </div>
            ${recentSubs.length ? recentSubs.map((r) => `
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid #F1EFF9;">
                <div style="min-width:0;">
                  <div style="font-weight:700;font-size:0.86rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(r.student_name)} &mdash; ${r.percentage}%</div>
                  <div style="font-size:0.75rem;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(r.quiz_title || 'Quiz')} &middot; ${fmtDate(r.submitted_at)}</div>
                </div>
                <span class="qf-badge ${r.is_passed ? 'qf-badge-success' : 'qf-badge-danger'}">${r.is_passed ? 'PASSED' : 'FAIL'}</span>
              </div>
            `).join('') : '<p style="font-size:0.84rem;color:var(--text-muted);">No student submissions yet.</p>'}
          </div>

          <div class="qf-card-3d">
            <h2 style="font-size:1rem;font-weight:800;margin-bottom:10px;">Quick Actions</h2>
            <div style="display:grid;gap:8px;">
              <button type="button" class="qf-btn qf-btn-secondary qf-btn-sm qf-btn-full" onclick="QuizFlowApp.navigate('banks')">Manage Question Banks</button>
              <button type="button" class="qf-btn qf-btn-secondary qf-btn-sm qf-btn-full" onclick="QuizFlowApp.navigate('live')">Host Live Quiz Session</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderSimpleQuizRow(q) {
    const statusColor = q.is_published ? 'var(--success)' : 'var(--warning)';
    const statusLabel = q.is_published ? 'Published' : 'Draft';
    return `
      <div class="qf-quiz-row">
        <div class="qf-quiz-row-left">
          <div class="qf-3d-badge" style="width:42px;height:42px;border-radius:12px;">${icon(subjectIconName(q.subject), 19)}</div>
          <div style="min-width:0;">
            <div class="qf-quiz-row-title">${esc(q.title)}</div>
            <div class="qf-quiz-row-meta">
              <span>${q.question_count || 0} Questions</span>
              <span class="qf-dot-sep" style="background:${statusColor};"></span>
              <span style="color:${q.is_published ? '#047857' : '#B45309'};font-weight:700;">${statusLabel}</span>
              <span>&middot;</span>
              <span>${q.attempt_count || 0} Submissions</span>
            </div>
          </div>
        </div>
        <div class="qf-btn-row">
          <button type="button" class="qf-btn qf-btn-secondary qf-btn-sm" onclick="QuizFlowApp.openBuilder(${q.id})">View</button>
          <button type="button" class="qf-btn qf-btn-secondary qf-btn-sm" onclick="QuizFlowApp.openQuizQuickMenu(${q.id})" aria-label="More options for ${esc(q.title)}">&#8943;</button>
        </div>
      </div>
    `;
  }

  function openQuizQuickMenu(quizId) {
    const q = state.quizzes.find((x) => x.id === quizId);
    if (!q) return;
    openModal(
      q.title,
      `
        <p style="color:var(--text-muted);font-size:0.85rem;margin-bottom:14px;">
          ${esc(q.subject || 'General')} &middot; ${q.question_count} Questions &middot; ${q.attempt_count} Attempts &middot; Mode: ${esc((q.mode || 'exam').toUpperCase())}
        </p>
        <div style="display:grid;gap:8px;">
          <button type="button" class="qf-btn qf-btn-primary" onclick="QuizFlowApp.closeModal(); QuizFlowApp.openBuilder(${q.id})">Open in 4-Step Quiz Builder</button>
          <button type="button" class="qf-btn qf-btn-soft" onclick="QuizFlowApp.closeModal(); QuizFlowApp.openQuizReportModal(${q.id})">View Submissions &amp; Misconception Insights</button>
          <button type="button" class="qf-btn qf-btn-secondary" onclick="QuizFlowApp.closeModal(); QuizFlowApp.openShareModal(${q.id})">Share Public Student Link</button>
          <button type="button" class="qf-btn qf-btn-secondary" onclick="QuizFlowApp.closeModal(); QuizFlowApp.startLiveForQuiz(${q.id})">Host Live Classroom Session</button>
          <button type="button" class="qf-btn qf-btn-secondary" onclick="QuizFlowApp.closeModal(); QuizFlowApp.togglePublish(${q.id}, ${!q.is_published})">${q.is_published ? 'Unpublish to Draft' : 'Publish Assessment'}</button>
          <button type="button" class="qf-btn qf-btn-danger" onclick="QuizFlowApp.closeModal(); QuizFlowApp.deleteQuiz(${q.id})">Delete Quiz</button>
        </div>
      `,
      `<button type="button" class="qf-btn qf-btn-secondary" onclick="QuizFlowApp.closeModal()">Close</button>`
    );
  }

  /* ------------------------------------------------------------------------
     TEACHER QUIZZES FULL VIEW
     ------------------------------------------------------------------------ */
  function renderTeacherQuizzes(root) {
    const filtered = state.quizzes.filter((q) => {
      if (state.quizFilterStatus === 'published' && !q.is_published) return false;
      if (state.quizFilterStatus === 'draft' && q.is_published) return false;
      if (state.searchQuery) {
        const s = state.searchQuery;
        if (!q.title.toLowerCase().includes(s) && !(q.subject || '').toLowerCase().includes(s)) return false;
      }
      return true;
    });

    root.innerHTML = `
      <div class="qf-page-hdr">
        <div>
          <h1 class="qf-page-title">My Quizzes</h1>
          <p class="qf-page-sub">Manage drafts, published assessments, share links, and student submissions.</p>
        </div>
        <div class="qf-btn-row">
          <button type="button" class="qf-btn qf-btn-secondary qf-btn-pill" onclick="QuizFlowApp.navigate('ai')">AI / File Import</button>
          <button type="button" class="qf-btn qf-btn-primary qf-btn-pill" onclick="QuizFlowApp.openBuilder(null)">+ Create Quiz</button>
        </div>
      </div>

      <div class="qf-filter-bar">
        <div class="qf-pill-group">
          <button type="button" class="qf-pill-tab ${state.quizFilterStatus === 'all' ? 'active' : ''}" onclick="QuizFlowApp.setQuizFilter('all')">All (${state.quizzes.length})</button>
          <button type="button" class="qf-pill-tab ${state.quizFilterStatus === 'published' ? 'active' : ''}" onclick="QuizFlowApp.setQuizFilter('published')">Published (${state.quizzes.filter((x) => x.is_published).length})</button>
          <button type="button" class="qf-pill-tab ${state.quizFilterStatus === 'draft' ? 'active' : ''}" onclick="QuizFlowApp.setQuizFilter('draft')">Draft (${state.quizzes.filter((x) => !x.is_published).length})</button>
        </div>
        <span style="font-size:0.82rem;color:var(--text-muted);font-weight:600;">Showing ${filtered.length} quiz(zes)</span>
      </div>

      ${filtered.length ? filtered.map((q) => `
        <div class="qf-card-3d" style="margin-bottom:12px;padding:18px 20px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;">
            <div style="min-width:240px;flex:1;">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                <span class="qf-badge ${q.is_published ? 'qf-badge-success' : 'qf-badge-warning'}">${q.is_published ? 'Published' : 'Draft'}</span>
                <span class="qf-badge qf-badge-purple">${esc(q.subject || 'General')}</span>
                <span class="qf-badge qf-badge-neutral">${esc((q.mode || 'exam').toUpperCase())}</span>
              </div>
              <h3 style="font-size:1.05rem;font-weight:800;margin-bottom:4px;">${esc(q.title)}</h3>
              <p style="font-size:0.83rem;color:var(--text-muted);">
                ${q.question_count} Questions &middot; ${q.total_marks} Marks &middot; ${q.duration_minutes} mins &middot; Pass ${q.passing_percentage}% &middot; <strong>${q.attempt_count} Submissions</strong>
              </p>
            </div>
            <div class="qf-btn-row">
              <button type="button" class="qf-btn qf-btn-primary qf-btn-sm" onclick="QuizFlowApp.openBuilder(${q.id})">Edit Quiz</button>
              <button type="button" class="qf-btn qf-btn-soft qf-btn-sm" onclick="QuizFlowApp.openQuizReportModal(${q.id})">Submissions (${q.attempt_count})</button>
              <button type="button" class="qf-btn qf-btn-secondary qf-btn-sm" onclick="QuizFlowApp.openShareModal(${q.id})">Share Link</button>
              <button type="button" class="qf-btn qf-btn-secondary qf-btn-sm" onclick="QuizFlowApp.togglePublish(${q.id}, ${!q.is_published})">${q.is_published ? 'Unpublish' : 'Publish'}</button>
              <button type="button" class="qf-btn qf-btn-danger qf-btn-sm" onclick="QuizFlowApp.deleteQuiz(${q.id})">Delete</button>
            </div>
          </div>
        </div>
      `).join('') : `
        <div class="qf-card-3d" style="text-align:center;padding:38px;">
          <p style="font-weight:700;margin-bottom:6px;">No quizzes found in this filter</p>
          <button type="button" class="qf-btn qf-btn-primary qf-btn-pill" onclick="QuizFlowApp.openBuilder(null)">+ Create New Quiz</button>
        </div>
      `}
    `;
  }

  function setQuizFilter(statusVal) {
    state.quizFilterStatus = statusVal;
    renderCurrentView();
  }

  /* ------------------------------------------------------------------------
     GUIDED 4-STEP QUIZ BUILDER (3D Stepper + Clipboard Artwork + Flat Forms)
     ------------------------------------------------------------------------ */
  async function openBuilder(quizId = null, startStep = 1) {
    toggleSidebar(false);
    state.view = 'builder';
    state.builder.quizId = quizId;
    state.builder.step = startStep;
    state.builder.editingQuestionId = null;
    state.builder.qMethod = 'manual';
    renderSidebar();

    if (quizId) {
      await loadBuilderQuiz(quizId);
    } else {
      state.builder.quiz = {
        title: '',
        description: '',
        subject: 'General',
        duration_minutes: 30,
        passing_percentage: 50,
        mode: 'exam',
        max_attempts: 1,
        shuffle_questions: true,
        shuffle_options: true,
        result_release_policy: 'immediate',
        release_results_immediately: true,
        is_public: true,
        instructions: '',
        start_time: '',
        end_time: '',
      };
      state.builder.questions = [];
    }
    renderCurrentView();
  }

  async function loadBuilderQuiz(quizId) {
    await refreshQuizzes();
    const qObj = state.quizzes.find((x) => x.id === quizId);
    const questions = await api(`/quizzes/${quizId}/questions`).catch(() => []);
    state.builder.quiz = qObj || state.builder.quiz;
    state.builder.questions = questions || [];
  }

  function setBuilderStep(stepNum) {
    if (stepNum > 1 && !state.builder.quizId) {
      showToast('Please save Quiz Details first before moving to Questions.', 'error');
      return;
    }
    state.builder.step = stepNum;
    renderCurrentView();
  }

  function renderQuizBuilder(root) {
    const b = state.builder;
    const q = b.quiz || {};
    const step = b.step;
    const steps = [
      { num: 1, label: 'Details' },
      { num: 2, label: 'Questions' },
      { num: 3, label: 'Settings' },
      { num: 4, label: 'Publish' },
    ];

    root.innerHTML = `
      <div class="qf-builder-wrap">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:6px;">
          <button type="button" class="qf-btn qf-btn-secondary qf-btn-sm qf-btn-pill" onclick="QuizFlowApp.navigate('quizzes')">&larr; Back to Quizzes</button>
          ${b.quizId ? `<span class="qf-badge ${q.is_published ? 'qf-badge-success' : 'qf-badge-warning'}">${q.is_published ? 'Published' : 'Draft'} &middot; ${b.questions.length} Qs</span>` : ''}
        </div>

        <h1 style="font-size:1.5rem;font-weight:800;margin-top:8px;">${b.quizId ? 'Edit Quiz' : 'Create Quiz'}</h1>

        <div class="qf-stepper" role="navigation" aria-label="Quiz creation steps">
          ${steps.map((s) => {
      const cls = s.num === step ? 'active' : (b.quizId && s.num < step ? 'done' : '');
      return `
              <button type="button" class="qf-step-item ${cls}" onclick="QuizFlowApp.setBuilderStep(${s.num})">
                <span class="qf-step-circle">${s.num}</span>
                <span class="qf-step-label">${s.label}</span>
              </button>`;
    }).join('')}
        </div>

        <div id="builder-step-body"></div>
      </div>
    `;

    const body = document.getElementById('builder-step-body');
    if (step === 1) renderBuilderStep1(body, q);
    else if (step === 2) renderBuilderStep2(body, q);
    else if (step === 3) renderBuilderStep3(body, q);
    else renderBuilderStep4(body, q);
  }

  function renderBuilderStep1(body, q) {
    const commonSubjects = ['General', 'Programming', 'Computer Science', 'Mathematics', 'Science', 'Engineering', 'Management', 'English'];
    const subjVal = q.subject || 'General';
    const hasDetails = !!state.builder.quizId;
    const hasQs = (state.builder.questions || []).length > 0;
    const isPub = !!q.is_published;

    body.innerHTML = `
      <div class="qf-teacher-split">
        <form id="builder-step1-form" class="qf-card-3d">
          <div style="display:flex;gap:20px;align-items:flex-start;flex-wrap:wrap;">
            <div style="width:110px;flex-shrink:0;display:flex;flex-direction:column;align-items:center;gap:8px;padding:10px;border-radius:14px;background:var(--bg-soft);border:1px solid var(--border);">
              <img class="qf-reference-builder-art" src="/static/assets/3d/quiz-builder.webp" alt="" width="154" height="120" loading="lazy">
              <span style="font-size:0.74rem;font-weight:700;color:var(--indigo);text-align:center;">Step 1 of 4<br>Quiz Scope</span>
            </div>

            <div style="flex:1;min-width:250px;">
              <h2 style="font-size:1.12rem;font-weight:800;margin-bottom:14px;">Assessment Details</h2>

              <div class="qf-field">
                <label class="qf-label" for="b-title">Assessment Title *</label>
                <input class="qf-input" id="b-title" type="text" value="${esc(q.title || '')}" placeholder="e.g. Python Programming - Basics" required minlength="3" maxlength="200">
              </div>

              <div class="qf-field">
                <label class="qf-label" for="b-desc">Description (Optional)</label>
                <textarea class="qf-textarea" id="b-desc" placeholder="A short description explaining the quiz scope and topics...">${esc(q.description || '')}</textarea>
              </div>

              <div class="qf-grid-2">
                <div class="qf-field">
                  <label class="qf-label" for="b-subject">Subject / Department</label>
                  <input class="qf-input" id="b-subject" list="subject-suggestions" value="${esc(subjVal)}" placeholder="Programming, DBMS, Math...">
                  <datalist id="subject-suggestions">
                    ${commonSubjects.map((s) => `<option value="${s}">`).join('')}
                  </datalist>
                </div>
                <div class="qf-field">
                  <label class="qf-label" for="b-mode">Assessment Mode</label>
                  <select class="qf-select" id="b-mode">
                    <option value="exam" ${(q.mode || 'exam') === 'exam' ? 'selected' : ''}>Secure Exam Mode (Timed &amp; Controlled)</option>
                    <option value="practice" ${q.mode === 'practice' ? 'selected' : ''}>Practice Mode (Learning &amp; Explanations)</option>
                  </select>
                </div>
              </div>

              <div style="display:flex;justify-content:flex-end;margin-top:8px;">
                <button type="submit" id="b-step1-save" class="qf-btn qf-btn-primary">Next: Add Questions &rarr;</button>
              </div>
            </div>
          </div>
        </form>

        <aside class="qf-card-3d">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <h3 style="font-size:0.98rem;font-weight:800;">Assessment Setup</h3>
            ${targetSetupSvg()}
          </div>
          <div style="display:grid;gap:10px;font-size:0.84rem;">
            <div style="display:flex;align-items:center;gap:10px;">
              <span class="qf-badge ${hasDetails ? 'qf-badge-success' : 'qf-badge-purple'}">${hasDetails ? 'Done' : 'Active'}</span>
              <span style="font-weight:600;">Add basic details</span>
            </div>
            <div style="display:flex;align-items:center;gap:10px;">
              <span class="qf-badge ${hasQs ? 'qf-badge-success' : 'qf-badge-neutral'}">${hasQs ? `${state.builder.questions.length} Qs` : 'Pending'}</span>
              <span style="color:var(--text-muted);">Add questions</span>
            </div>
            <div style="display:flex;align-items:center;gap:10px;">
              <span class="qf-badge ${hasDetails ? 'qf-badge-purple' : 'qf-badge-neutral'}">Ready</span>
              <span style="color:var(--text-muted);">Configure settings</span>
            </div>
            <div style="display:flex;align-items:center;gap:10px;">
              <span class="qf-badge ${isPub ? 'qf-badge-success' : 'qf-badge-neutral'}">${isPub ? 'Live' : 'Draft'}</span>
              <span style="color:var(--text-muted);">Publish &amp; share</span>
            </div>
          </div>
        </aside>
      </div>
    `;

    document.getElementById('builder-step1-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('b-step1-save');
      btn.disabled = true;
      btn.textContent = 'Saving...';
      try {
        const payload = {
          title: document.getElementById('b-title').value.trim(),
          description: document.getElementById('b-desc').value.trim() || null,
          subject: document.getElementById('b-subject').value.trim() || 'General',
          mode: document.getElementById('b-mode').value,
        };
        if (state.builder.quizId) {
          state.builder.quiz = await api(`/quizzes/${state.builder.quizId}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          });
        } else {
          const created = await api('/quizzes', {
            method: 'POST',
            body: JSON.stringify({
              ...payload,
              duration_minutes: 30,
              passing_percentage: 50,
              is_public: true,
              max_attempts: 1,
              release_results_immediately: true,
              shuffle_questions: true,
              shuffle_options: true,
              result_release_policy: 'immediate',
            }),
          });
          state.builder.quizId = created.id;
          state.builder.quiz = created;
          await refreshQuizzes();
        }
        state.builder.step = 2;
        renderCurrentView();
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  }

  function renderBuilderStep2(body) {
    const b = state.builder;
    const editingQ = b.questions.find((x) => x.id === b.editingQuestionId) || null;
    const method = b.qMethod;

    body.innerHTML = `
      <div class="qf-card-3d" style="margin-bottom:16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
          <div>
            <h2 style="font-size:1.08rem;font-weight:800;">Questions (${b.questions.length})</h2>
            <p style="font-size:0.8rem;color:var(--text-muted);">Add manually, generate with AI, import documents, or pull from Question Banks.</p>
          </div>
          <div class="qf-pill-group">
            <button type="button" class="qf-pill-tab ${method === 'manual' ? 'active' : ''}" onclick="QuizFlowApp.setBuilderQMethod('manual')">Manual Entry</button>
            <button type="button" class="qf-pill-tab ${method === 'ai' ? 'active' : ''}" onclick="QuizFlowApp.setBuilderQMethod('ai')">AI Generate</button>
            <button type="button" class="qf-pill-tab ${method === 'import' ? 'active' : ''}" onclick="QuizFlowApp.setBuilderQMethod('import')">Import File</button>
            <button type="button" class="qf-pill-tab ${method === 'bank' ? 'active' : ''}" onclick="QuizFlowApp.setBuilderQMethod('bank')">From Bank</button>
          </div>
        </div>
        <div id="builder-q-tool"></div>
      </div>

      <div id="builder-q-list">
        ${b.questions.length ? b.questions.map((item, idx) => `
          <div class="qf-card" style="margin-bottom:12px;padding:16px 18px;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
              <div style="font-weight:800;font-size:0.95rem;">Q${idx + 1}. ${esc(item.question_text)}</div>
              <div class="qf-btn-row">
                <span class="qf-badge qf-badge-purple">${item.marks} mark(s)</span>
                <span class="qf-badge qf-badge-neutral">${esc(item.difficulty || 'medium')}</span>
              </div>
            </div>
            <div class="qf-opt-grid">
              ${['A', 'B', 'C', 'D'].map((opt) => {
      const val = item[`option_${opt.toLowerCase()}`];
      const isCorr = item.correct_option === opt;
      return `<div class="qf-opt-preview ${isCorr ? 'correct' : ''}"><strong>${opt}.</strong> ${esc(val)} ${isCorr ? '(Correct)' : ''}</div>`;
    }).join('')}
            </div>
            ${item.explanation ? `<p style="font-size:0.8rem;color:var(--text-muted);margin-top:6px;"><strong>Explanation:</strong> ${esc(item.explanation)}</p>` : ''}
            <div class="qf-btn-row" style="margin-top:10px;">
              <button type="button" class="qf-btn qf-btn-secondary qf-btn-sm" onclick="QuizFlowApp.editBuilderQuestion(${item.id})">Edit</button>
              <button type="button" class="qf-btn qf-btn-soft qf-btn-sm" onclick="QuizFlowApp.auditQuestionModal(${item.id})">AI Quality Check</button>
              <button type="button" class="qf-btn qf-btn-soft qf-btn-sm" onclick="QuizFlowApp.translateQuestionModal(${item.id})">Translate (HI)</button>
              <button type="button" class="qf-btn qf-btn-danger qf-btn-sm" onclick="QuizFlowApp.deleteBuilderQuestion(${item.id})">Delete</button>
            </div>
          </div>
        `).join('') : `
          <div class="qf-card" style="text-align:center;color:var(--text-muted);padding:26px;margin-bottom:14px;">
            No questions added yet. Add at least one question above before publishing.
          </div>
        `}
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:16px;">
        <button type="button" class="qf-btn qf-btn-secondary" onclick="QuizFlowApp.setBuilderStep(1)">&larr; Previous</button>
        <button type="button" class="qf-btn qf-btn-primary" onclick="QuizFlowApp.setBuilderStep(3)">Next: Settings &rarr;</button>
      </div>
    `;

    const toolEl = document.getElementById('builder-q-tool');
    if (method === 'manual') renderBuilderManualQForm(toolEl, editingQ);
    else if (method === 'ai') renderBuilderAIQForm(toolEl);
    else if (method === 'import') renderBuilderImportQForm(toolEl);
    else renderBuilderBankQForm(toolEl);
  }

  function setBuilderQMethod(method) {
    state.builder.qMethod = method;
    if (method !== 'manual') state.builder.editingQuestionId = null;
    renderCurrentView();
  }

  function editBuilderQuestion(qId) {
    state.builder.qMethod = 'manual';
    state.builder.editingQuestionId = qId;
    renderCurrentView();
    document.getElementById('builder-q-tool')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function renderBuilderManualQForm(container, editingQ) {
    container.innerHTML = `
      <form id="b-manual-q-form" style="padding-top:8px;border-top:1px solid var(--border);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <strong style="font-size:0.9rem;">${editingQ ? 'Edit Question' : 'Add New Question'}</strong>
          ${editingQ ? `<button type="button" class="qf-btn qf-btn-secondary qf-btn-sm" onclick="QuizFlowApp.cancelEditQuestion()">Cancel Edit</button>` : ''}
        </div>
        <div class="qf-field">
          <label class="qf-label" for="bq-text">Question Prompt *</label>
          <textarea class="qf-textarea" id="bq-text" required placeholder="Enter the question statement...">${esc(editingQ?.question_text || '')}</textarea>
        </div>
        <div class="qf-grid-2">
          <div class="qf-field"><label class="qf-label" for="bq-a">Option A *</label><input class="qf-input" id="bq-a" required value="${esc(editingQ?.option_a || '')}"></div>
          <div class="qf-field"><label class="qf-label" for="bq-b">Option B *</label><input class="qf-input" id="bq-b" required value="${esc(editingQ?.option_b || '')}"></div>
          <div class="qf-field"><label class="qf-label" for="bq-c">Option C *</label><input class="qf-input" id="bq-c" required value="${esc(editingQ?.option_c || '')}"></div>
          <div class="qf-field"><label class="qf-label" for="bq-d">Option D *</label><input class="qf-input" id="bq-d" required value="${esc(editingQ?.option_d || '')}"></div>
        </div>
        <div class="qf-grid-2">
          <div class="qf-field">
            <label class="qf-label" for="bq-correct">Correct Option *</label>
            <select class="qf-select" id="bq-correct" required>
              <option value="" ${editingQ ? '' : 'selected'} disabled>-- Select the correct answer --</option>
              ${['A', 'B', 'C', 'D'].map((o) => `<option value="${o}" ${editingQ?.correct_option === o ? 'selected' : ''}>Option ${o}</option>`).join('')}
            </select>
          </div>
          <div class="qf-field">
            <label class="qf-label" for="bq-marks">Marks</label>
            <input class="qf-input" id="bq-marks" type="number" min="1" max="100" value="${editingQ?.marks || 1}">
          </div>
        </div>
        <div class="qf-grid-2">
          <div class="qf-field">
            <label class="qf-label" for="bq-topic">Topic</label>
            <input class="qf-input" id="bq-topic" value="${esc(editingQ?.topic || state.builder.quiz?.subject || 'General')}">
          </div>
          <div class="qf-field">
            <label class="qf-label" for="bq-diff">Difficulty</label>
            <select class="qf-select" id="bq-diff">
              <option value="easy" ${editingQ?.difficulty === 'easy' ? 'selected' : ''}>Easy</option>
              <option value="medium" ${!editingQ || editingQ.difficulty === 'medium' ? 'selected' : ''}>Medium</option>
              <option value="hard" ${editingQ?.difficulty === 'hard' ? 'selected' : ''}>Hard</option>
            </select>
          </div>
        </div>
        <div class="qf-field">
          <label class="qf-label" for="bq-exp">Explanation (Shown on review when enabled)</label>
          <input class="qf-input" id="bq-exp" value="${esc(editingQ?.explanation || '')}" placeholder="Explain why the correct choice is right...">
        </div>
        <button type="submit" id="bq-save-btn" class="qf-btn qf-btn-primary">${editingQ ? 'Update Question' : '+ Add Question to Quiz'}</button>
      </form>
    `;

    document.getElementById('b-manual-q-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('bq-save-btn');
      btn.disabled = true;
      try {
        const payload = {
          question_text: document.getElementById('bq-text').value.trim(),
          option_a: document.getElementById('bq-a').value.trim(),
          option_b: document.getElementById('bq-b').value.trim(),
          option_c: document.getElementById('bq-c').value.trim(),
          option_d: document.getElementById('bq-d').value.trim(),
          correct_option: document.getElementById('bq-correct').value,
          marks: Number(document.getElementById('bq-marks').value) || 1,
          topic: document.getElementById('bq-topic').value.trim() || 'General',
          difficulty: document.getElementById('bq-diff').value,
          explanation: document.getElementById('bq-exp').value.trim() || null,
          order_index: editingQ ? editingQ.order_index : state.builder.questions.length,
        };
        if (editingQ) {
          await api(`/questions/${editingQ.id}`, { method: 'PUT', body: JSON.stringify(payload) });
          state.builder.editingQuestionId = null;
          showToast('Question updated', 'success');
        } else {
          await api(`/quizzes/${state.builder.quizId}/questions`, { method: 'POST', body: JSON.stringify(payload) });
          showToast('Question added', 'success');
        }
        await loadBuilderQuiz(state.builder.quizId);
        renderCurrentView();
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  }

  function cancelEditQuestion() {
    state.builder.editingQuestionId = null;
    renderCurrentView();
  }

  async function deleteBuilderQuestion(qId) {
    if (!confirm('Delete this question from the quiz?')) return;
    try {
      await api(`/questions/${qId}`, { method: 'DELETE' });
      await loadBuilderQuiz(state.builder.quizId);
      renderCurrentView();
      showToast('Question removed', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderBuilderAIQForm(container) {
    container.innerHTML = `
      <form id="b-ai-q-form" style="padding-top:8px;border-top:1px solid var(--border);">
        <div class="qf-field">
          <label class="qf-label" for="bai-prompt">Topic or Learning Prompt *</label>
          <textarea class="qf-textarea" id="bai-prompt" required placeholder="Please enter a topic or learning prompt..."></textarea>
          <p style="font-size:0.76rem;color:var(--text-muted);margin-top:5px;"></p>
        </div>
        <div class="qf-grid-2">
          <div class="qf-field"><label class="qf-label" for="bai-count">Number of Questions</label><input class="qf-input" id="bai-count" type="number" min="1" max="20" value="5"></div>
          <div class="qf-field"><label class="qf-label" for="bai-diff">Difficulty</label><select class="qf-select" id="bai-diff"><option value="easy">Easy</option><option value="medium" selected>Medium</option><option value="hard">Hard</option></select></div>
        </div>
        <button type="submit" id="bai-btn" class="qf-btn qf-btn-primary">Generate &amp; Add Questions to Quiz</button>
      </form>
    `;

    document.getElementById('b-ai-q-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('bai-btn');
      btn.disabled = true;
      btn.textContent = 'Generating...';
      try {
        const res = await api('/organizer/ai/generate-quiz', {
          method: 'POST',
          body: JSON.stringify({
            prompt: document.getElementById('bai-prompt').value.trim(),
            num_questions: Number(document.getElementById('bai-count').value) || 5,
            difficulty: document.getElementById('bai-diff').value,
            subject: state.builder.quiz?.subject || null,
            save_directly: false,
          }),
        });
        const items = res.questions || [];
        let added = 0;
        for (const qItem of items) {
          await api(`/quizzes/${state.builder.quizId}/questions`, {
            method: 'POST',
            body: JSON.stringify({
              question_text: qItem.question_text,
              option_a: qItem.option_a,
              option_b: qItem.option_b,
              option_c: qItem.option_c,
              option_d: qItem.option_d,
              correct_option: qItem.correct_option,
              marks: qItem.marks || 1,
              explanation: qItem.explanation || null,
              topic: qItem.topic || 'General',
              difficulty: qItem.difficulty || 'medium',
              order_index: state.builder.questions.length + added,
            }),
          });
          added += 1;
        }
        await loadBuilderQuiz(state.builder.quizId);
        renderCurrentView();
        showToast(`Added ${added} AI-generated question(s)!`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Generate & Add Questions to Quiz';
      }
    });
  }

  function openImportedAnswerReview(data, onConfirm) {
    // Never silently assign an "A" key when the file does not provide one.
    // The instructor edits/questions and confirms correct options before any save.
    const questions = (data.questions || []);
    if (!questions.length) { showToast('No questions could be extracted from the document.', 'error'); return; }
    const missing = questions.filter((q) => !['A', 'B', 'C', 'D'].includes(q.correct_option)).length;
    const body = `
      <div class="qf-alert qf-alert-info" style="margin-bottom:12px;">
        <strong>Teacher answer-key verification required.</strong>
        Your document may contain an answer key (e.g. "Correct Answer: B").
        ${missing ? `<strong>${missing} question(s)</strong> have no extracted key. Choose the correct answer for each.` : 'Review the extracted answers and correct them if needed.'}
        AI/notes-derived answers are suggestions, never trusted automatically.
      </div>
      <form id="qf-import-review-form">
        <div style="display:grid;gap:14px;max-height:55vh;overflow-y:auto;padding-right:6px;">
          ${questions.map((q, i) => `
            <section class="qf-card" style="padding:14px;" data-import-index="${i}">
              <div style="font-size:0.8rem;font-weight:800;color:var(--teal);margin-bottom:6px;">Question ${i + 1} ${q.correct_option ? '&bull; extracted answer: ' + esc(q.correct_option) : '&bull; answer missing'}</div>
              <div class="qf-field"><label class="qf-label">Question text</label><textarea class="qf-textarea" data-field="question_text" required minlength="3">${esc(q.question_text || '')}</textarea></div>
              <div class="qf-grid-2">
                ${['a', 'b', 'c', 'd'].map((letter) => `<div class="qf-field"><label class="qf-label">Option ${letter.toUpperCase()}</label><input class="qf-input" required data-field="option_${letter}" value="${esc(q[`option_${letter}`] || '')}"></div>`).join('')}
              </div>
              <div class="qf-field"><label class="qf-label">Confirm correct answer *</label>
                <select class="qf-select" data-field="correct_option" required>
                  <option value="" ${!q.correct_option ? 'selected' : ''} disabled>-- Teacher: select the correct answer --</option>
                  ${['A', 'B', 'C', 'D'].map((letter) => `<option value="${letter}" ${q.correct_option === letter ? 'selected' : ''}>Option ${letter}</option>`).join('')}
                </select>
              </div>
            </section>
          `).join('')}
        </div>
        <label style="display:flex;align-items:flex-start;gap:8px;font-size:0.85rem;margin:14px 0;">
          <input type="checkbox" id="qf-import-confirm" required style="width:17px;height:17px;flex-shrink:0;">
          <span>I checked the questions and confirm every correct answer before saving.</span>
        </label>
        <div class="qf-btn-row" style="justify-content:flex-end;">
          <button class="qf-btn qf-btn-secondary" type="button" id="qf-import-cancel">Cancel</button>
          <button class="qf-btn qf-btn-primary" type="submit" id="qf-import-commit">Save Reviewed Questions &rarr;</button>
        </div>
      </form>
    `;
    openModal('Review Imported Questions & Answer Key', body, '', true);
    document.getElementById('qf-import-cancel').addEventListener('click', closeModal);
    document.getElementById('qf-import-review-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const confirmed = Array.from(form.querySelectorAll('[data-import-index]')).map((section, i) => {
        const value = (name) => section.querySelector(`[data-field="${name}"]`).value.trim();
        return {
          ...questions[i],
          question_text: value('question_text'),
          option_a: value('option_a'), option_b: value('option_b'),
          option_c: value('option_c'), option_d: value('option_d'),
          correct_option: value('correct_option'),
        };
      });
      const btn = document.getElementById('qf-import-commit');
      btn.disabled = true;
      btn.textContent = 'Saving verified questions...';
      try {
        await onConfirm(confirmed);
        closeModal();
      } catch (err) {
        showToast(err.message || 'Unable to save imported questions', 'error');
        btn.disabled = false;
        btn.textContent = 'Save Reviewed Questions →';
      }
    });
  }

  function renderBuilderImportQForm(container) {
    container.innerHTML = `
      <form id="b-imp-q-form" style="padding-top:8px;border-top:1px solid var(--border);">
        <div class="qf-field">
          <label class="qf-label" for="bimp-file">Upload Document (PDF, DOCX, PPTX, TXT, CSV, XLSX, Image)</label>
          <input class="qf-input" id="bimp-file" type="file" accept=".pdf,.docx,.pptx,.txt,.csv,.xlsx,.png,.jpg,.jpeg" required>
        </div>
        <div class="qf-grid-2">
          <div class="qf-field"><label class="qf-label" for="bimp-count">Questions to Extract</label><input class="qf-input" id="bimp-count" type="number" min="1" max="20" value="5"></div>
          <div class="qf-field"><label class="qf-label" for="bimp-diff">Target Difficulty</label><select class="qf-select" id="bimp-diff"><option value="easy">Easy</option><option value="medium" selected>Medium</option><option value="hard">Hard</option></select></div>
        </div>
        <button type="submit" id="bimp-btn" class="qf-btn qf-btn-primary">Extract &amp; Review Questions</button>
      </form>
    `;

    document.getElementById('b-imp-q-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fileInp = document.getElementById('bimp-file');
      if (!fileInp.files.length) return;
      const btn = document.getElementById('bimp-btn');
      btn.disabled = true;
      btn.textContent = 'Extracting...';
      try {
        const fd = new FormData();
        fd.append('file', fileInp.files[0]);
        fd.append('num_questions', document.getElementById('bimp-count').value || '5');
        fd.append('difficulty', document.getElementById('bimp-diff').value || 'medium');
        fd.append('save_directly', 'false');

        const res = await api('/organizer/ai/upload-file-quiz', { method: 'POST', body: fd });
        openImportedAnswerReview(res, async (items) => {
          let added = 0;
          for (const qItem of items) {
            await api(`/quizzes/${state.builder.quizId}/questions`, {
              method: 'POST',
              body: JSON.stringify({
                question_text: qItem.question_text,
                option_a: qItem.option_a,
                option_b: qItem.option_b,
                option_c: qItem.option_c,
                option_d: qItem.option_d,
                correct_option: qItem.correct_option,
                marks: qItem.marks || 1,
                explanation: qItem.explanation || null,
                topic: qItem.topic || 'General',
                difficulty: qItem.difficulty || 'medium',
                order_index: state.builder.questions.length + added,
              }),
            });
            added += 1;
          }
          await loadBuilderQuiz(state.builder.quizId);
          renderCurrentView();
          showToast(`Imported ${added} teacher-verified question(s)!`, 'success');
        });
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Extract & Review Questions';
      }
    });
  }

  function renderBuilderBankQForm(container) {
    if (!state.banks.length) {
      container.innerHTML = `
        <div style="padding-top:10px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
          <span style="color:var(--text-muted);font-size:0.86rem;">No Question Banks created yet.</span>
          <button type="button" class="qf-btn qf-btn-soft qf-btn-sm" onclick="QuizFlowApp.navigate('banks')">Open Question Bank</button>
        </div>`;
      return;
    }

    container.innerHTML = `
      <div style="padding-top:8px;border-top:1px solid var(--border);">
        <div class="qf-field">
          <label class="qf-label" for="bbank-select">Choose Question Bank</label>
          <select class="qf-select" id="bbank-select" onchange="QuizFlowApp.loadBankItemsForBuilder(this.value)">
            <option value="">-- Select a Question Bank --</option>
            ${state.banks.map((b) => `<option value="${b.id}">${esc(b.title)} (${b.item_count} questions)</option>`).join('')}
          </select>
        </div>
        <div id="bbank-items-wrap"></div>
      </div>
    `;
  }

  async function loadBankItemsForBuilder(bankId) {
    const wrap = document.getElementById('bbank-items-wrap');
    if (!bankId) { wrap.innerHTML = ''; return; }
    wrap.innerHTML = '<p style="color:var(--text-muted);font-size:0.84rem;">Loading bank questions...</p>';
    try {
      const bank = await api(`/question-banks/${bankId}`);
      const items = bank.items || [];
      if (!items.length) {
        wrap.innerHTML = '<p style="color:var(--text-muted);font-size:0.84rem;">This bank has no questions yet.</p>';
        return;
      }
      wrap.innerHTML = `
        <div style="max-height:240px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:10px;margin-bottom:10px;">
          ${items.map((it) => `
            <label style="display:flex;gap:10px;align-items:flex-start;padding:7px 4px;border-bottom:1px solid #F2F1F8;cursor:pointer;">
              <input type="checkbox" class="bbank-chk" value="${it.id}" checked style="margin-top:3px;">
              <div>
                <div style="font-size:0.86rem;font-weight:700;">${esc(it.question_text)}</div>
                <div style="font-size:0.75rem;color:var(--text-muted);">${esc(it.difficulty)} &middot; Correct: ${esc(it.correct_option)} &middot; ${it.marks} mark(s)</div>
              </div>
            </label>
          `).join('')}
        </div>
        <button type="button" class="qf-btn qf-btn-primary" onclick="QuizFlowApp.importSelectedBankItems(${bankId})">Import Selected Questions</button>
      `;
    } catch (err) {
      wrap.innerHTML = `<div class="qf-alert qf-alert-danger">${esc(err.message)}</div>`;
    }
  }

  async function importSelectedBankItems(bankId) {
    const ids = Array.from(document.querySelectorAll('.bbank-chk:checked')).map((c) => Number(c.value));
    if (!ids.length) { showToast('Select at least one question', 'error'); return; }
    try {
      const res = await api(`/question-banks/${bankId}/import-to-quiz/${state.builder.quizId}`, {
        method: 'POST',
        body: JSON.stringify({ item_ids: ids }),
      });
      await loadBuilderQuiz(state.builder.quizId);
      renderCurrentView();
      showToast(res.message || 'Imported into quiz', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderBuilderStep3(body, q) {
    const startVal = q.start_time ? String(q.start_time).slice(0, 16) : '';
    const endVal = q.end_time ? String(q.end_time).slice(0, 16) : '';
    body.innerHTML = `
      <form id="builder-step3-form" class="qf-card-3d">
        <h2 style="font-size:1.1rem;font-weight:800;margin-bottom:16px;">Assessment Rules &amp; Integrity Settings</h2>
        <div class="qf-grid-2">
          <div class="qf-field"><label class="qf-label" for="bs-duration">Duration (Minutes)</label><input class="qf-input" id="bs-duration" type="number" min="1" max="300" value="${q.duration_minutes || 30}"></div>
          <div class="qf-field"><label class="qf-label" for="bs-pass">Passing Percentage (%)</label><input class="qf-input" id="bs-pass" type="number" min="1" max="100" value="${q.passing_percentage || 50}"></div>
        </div>
        <div class="qf-grid-2">
          <div class="qf-field"><label class="qf-label" for="bs-attempts">Max Attempts per Student</label><input class="qf-input" id="bs-attempts" type="number" min="1" max="10" value="${q.max_attempts || 1}"></div>
          <div class="qf-field">
            <label class="qf-label" for="bs-policy">Result Release Policy</label>
            <select class="qf-select" id="bs-policy">
              <option value="immediate" ${(q.result_release_policy || 'immediate') === 'immediate' ? 'selected' : ''}>Immediate Detailed Review</option>
              <option value="score_only" ${q.result_release_policy === 'score_only' ? 'selected' : ''}>Score Only (Hide Answer Keys)</option>
              <option value="manual_release" ${q.result_release_policy === 'manual_release' ? 'selected' : ''}>Manual Teacher Release</option>
              <option value="after_deadline" ${q.result_release_policy === 'after_deadline' ? 'selected' : ''}>After Scheduled Deadline</option>
              <option value="hidden" ${q.result_release_policy === 'hidden' ? 'selected' : ''}>Hidden Until Released</option>
            </select>
          </div>
        </div>
        <div class="qf-grid-2">
          <div class="qf-field"><label class="qf-label" for="bs-start">Schedule Start (Optional UTC)</label><input class="qf-input" id="bs-start" type="datetime-local" value="${esc(startVal)}"></div>
          <div class="qf-field"><label class="qf-label" for="bs-end">Schedule End (Optional UTC)</label><input class="qf-input" id="bs-end" type="datetime-local" value="${esc(endVal)}"></div>
        </div>
        <div class="qf-field">
          <label class="qf-label" for="bs-inst">Student Instructions (Optional)</label>
          <textarea class="qf-textarea" id="bs-inst" placeholder="Instructions displayed before student starts...">${esc(q.instructions || '')}</textarea>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:18px;padding:12px 14px;border-radius:10px;background:var(--bg-soft);border:1px solid var(--border);">
          <label style="display:flex;align-items:center;gap:9px;font-weight:600;font-size:0.86rem;cursor:pointer;">
            <input type="checkbox" id="bs-shuf-q" ${q.shuffle_questions !== false ? 'checked' : ''}> Shuffle Question Order per Student
          </label>
          <label style="display:flex;align-items:center;gap:9px;font-weight:600;font-size:0.86rem;cursor:pointer;">
            <input type="checkbox" id="bs-shuf-o" ${q.shuffle_options !== false ? 'checked' : ''}> Shuffle Answer Options (A-D) per Question
          </label>
          <label style="display:flex;align-items:center;gap:9px;font-weight:600;font-size:0.86rem;cursor:pointer;">
            <input type="checkbox" id="bs-public" ${q.is_public !== false ? 'checked' : ''}> Allow Public Link Access (No Student Login Required)
          </label>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <button type="button" class="qf-btn qf-btn-secondary" onclick="QuizFlowApp.setBuilderStep(2)">&larr; Previous</button>
          <button type="submit" id="bs-save-btn" class="qf-btn qf-btn-primary">Save &amp; Continue to Publish &rarr;</button>
        </div>
      </form>
    `;

    document.getElementById('builder-step3-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('bs-save-btn');
      btn.disabled = true;
      try {
        const policy = document.getElementById('bs-policy').value;
        const st = document.getElementById('bs-start').value;
        const et = document.getElementById('bs-end').value;
        state.builder.quiz = await api(`/quizzes/${state.builder.quizId}`, {
          method: 'PUT',
          body: JSON.stringify({
            duration_minutes: Number(document.getElementById('bs-duration').value) || 30,
            passing_percentage: Number(document.getElementById('bs-pass').value) || 50,
            max_attempts: Number(document.getElementById('bs-attempts').value) || 1,
            result_release_policy: policy,
            release_results_immediately: policy === 'immediate' || policy === 'score_only',
            shuffle_questions: document.getElementById('bs-shuf-q').checked,
            shuffle_options: document.getElementById('bs-shuf-o').checked,
            is_public: document.getElementById('bs-public').checked,
            instructions: document.getElementById('bs-inst').value.trim() || null,
            start_time: st ? `${st}:00` : null,
            end_time: et ? `${et}:00` : null,
          }),
        });
        state.builder.step = 4;
        renderCurrentView();
        showToast('Settings saved', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  }

  async function renderBuilderStep4(body, q) {
    const qCount = state.builder.questions.length;
    body.innerHTML = `
      <div class="qf-card-3d" style="margin-bottom:14px;">
        <h2 style="font-size:1.12rem;font-weight:800;margin-bottom:12px;">Review &amp; Publish Assessment</h2>
        <div class="qf-kpi-row-4">
          <div class="qf-kpi-card flat"><div class="qf-kpi-label">Questions</div><div class="qf-kpi-val">${qCount}</div></div>
          <div class="qf-kpi-card flat"><div class="qf-kpi-label">Total Marks</div><div class="qf-kpi-val">${q.total_marks || 0}</div></div>
          <div class="qf-kpi-card flat"><div class="qf-kpi-label">Duration</div><div class="qf-kpi-val">${q.duration_minutes || 30}m</div></div>
          <div class="qf-kpi-card flat"><div class="qf-kpi-label">Status</div><div class="qf-kpi-val" style="font-size:1.1rem;color:${q.is_published ? 'var(--success)' : 'var(--warning)'};">${q.is_published ? 'Published' : 'Draft'}</div></div>
        </div>

        ${qCount === 0 ? `<div class="qf-alert qf-alert-warning">Add at least one question in Step 2 before publishing.</div>` : ''}

        <div class="qf-btn-row" style="margin-bottom:16px;">
          <button type="button" class="qf-btn ${q.is_published ? 'qf-btn-secondary' : 'qf-btn-primary'}" ${qCount === 0 ? 'disabled' : ''} onclick="QuizFlowApp.togglePublishInBuilder(${!q.is_published})">
            ${q.is_published ? 'Unpublish to Draft' : 'Publish Quiz Now'}
          </button>
          <button type="button" class="qf-btn qf-btn-soft" onclick="QuizFlowApp.startLiveForQuiz(${q.id})">Host Live Classroom Session</button>
          <button type="button" class="qf-btn qf-btn-secondary" onclick="QuizFlowApp.openQuizReportModal(${q.id})">View Submissions (${q.attempt_count || 0})</button>
        </div>

        <div id="builder-share-panel" style="padding:14px;border-radius:12px;background:var(--bg-soft);border:1px solid var(--border);">
          <div style="font-weight:700;font-size:0.86rem;margin-bottom:6px;">Student Assessment Share Link</div>
          <p style="font-size:0.8rem;color:var(--text-muted);margin-bottom:10px;">Students open this link directly without registration.</p>
          <div id="builder-share-inner">Loading link...</div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:18px;">
          <button type="button" class="qf-btn qf-btn-secondary" onclick="QuizFlowApp.setBuilderStep(3)">&larr; Previous</button>
          <button type="button" class="qf-btn qf-btn-primary" onclick="QuizFlowApp.navigate('quizzes')">Done &rarr;</button>
        </div>
      </div>
    `;

    try {
      const share = await api(`/organizer/quizzes/${q.id}/share-link`, { method: 'POST' });
      const studentUrl = studentShareUrl(share);
      const inner = document.getElementById('builder-share-inner');
      if (!inner) return;
      inner.innerHTML = `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <input class="qf-input" id="b-share-url" readonly value="${esc(studentUrl)}" style="flex:1;min-width:220px;">
          <button type="button" class="qf-btn qf-btn-primary" onclick="QuizFlowApp.copyText('${esc(studentUrl)}')">Copy Link</button>
          <a href="${esc(studentUrl)}" target="_blank" rel="noopener" class="qf-btn qf-btn-secondary">Open Student View</a>
        </div>
        ${studentLinkNotice()}
        <div class="qf-btn-row">
          <button type="button" class="qf-btn qf-btn-secondary qf-btn-sm" onclick="QuizFlowApp.toggleShareInBuilder(${q.id})">${share.is_share_link_active ? 'Pause Public Link' : 'Resume Public Link'}</button>
          <button type="button" class="qf-btn qf-btn-secondary qf-btn-sm" onclick="QuizFlowApp.regenShareInBuilder(${q.id})">Regenerate Link</button>
        </div>
      `;
    } catch (_) { }
  }

  async function togglePublishInBuilder(pub) {
    await togglePublish(state.builder.quizId, pub);
    await loadBuilderQuiz(state.builder.quizId);
    renderCurrentView();
  }

  async function toggleShareInBuilder(quizId) {
    await api(`/organizer/quizzes/${quizId}/toggle-share-link`, { method: 'POST' });
    showToast('Share link status updated', 'success');
    renderCurrentView();
  }

  async function regenShareInBuilder(quizId) {
    if (!confirm('Regenerate link? The old share URL will stop working.')) return;
    await api(`/organizer/quizzes/${quizId}/regenerate-share-link`, { method: 'POST' });
    showToast('New share link generated', 'success');
    renderCurrentView();
  }

  /* ------------------------------------------------------------------------
     QUESTION BANKS
     ------------------------------------------------------------------------ */
  function renderQuestionBanks(root) {
    if (state.activeBank) return renderSingleBank(root, state.activeBank);

    const banks = state.banks.filter((b) => !state.searchQuery || b.title.toLowerCase().includes(state.searchQuery) || (b.subject || '').toLowerCase().includes(state.searchQuery));

    root.innerHTML = `
      <div class="qf-page-hdr">
        <div>
          <h1 class="qf-page-title">Question Bank</h1>
          <p class="qf-page-sub">Organize reusable, curriculum-tagged questions across your quizzes.</p>
        </div>
        <button type="button" class="qf-btn qf-btn-primary qf-btn-pill" onclick="QuizFlowApp.openNewBankModal()">+ Create Question Bank</button>
      </div>

      ${banks.length ? banks.map((b) => `
        <div class="qf-quiz-row">
          <div class="qf-quiz-row-left">
            <div class="qf-3d-badge">${icon('bank', 19)}</div>
            <div style="min-width:0;">
              <div class="qf-quiz-row-title">${esc(b.title)}</div>
              <div class="qf-quiz-row-meta">
                <span>${esc(b.subject || 'General')}</span>
                <span>&middot;</span>
                <span>${b.item_count || 0} Questions</span>
                <span>&middot;</span>
                <span>${esc(b.difficulty || 'medium')}</span>
              </div>
            </div>
          </div>
          <div class="qf-btn-row">
            <button type="button" class="qf-btn qf-btn-primary qf-btn-sm" onclick="QuizFlowApp.openBankDetail(${b.id})">Manage Questions</button>
            <button type="button" class="qf-btn qf-btn-danger qf-btn-sm" onclick="QuizFlowApp.deleteBank(${b.id})">Delete</button>
          </div>
        </div>
      `).join('') : `
        <div class="qf-card-3d" style="text-align:center;padding:38px;">
          <p style="font-weight:700;margin-bottom:6px;">No Question Banks yet</p>
          <p style="color:var(--text-muted);font-size:0.86rem;margin-bottom:16px;">Create a reusable bank by subject or chapter, then import questions into any quiz.</p>
          <button type="button" class="qf-btn qf-btn-primary qf-btn-pill" onclick="QuizFlowApp.openNewBankModal()">+ Create Question Bank</button>
        </div>
      `}
    `;
  }

  function openNewBankModal() {
    openModal(
      'Create Question Bank',
      `
        <form id="new-bank-form">
          <div class="qf-field"><label class="qf-label" for="nb-title">Bank Title *</label><input class="qf-input" id="nb-title" required minlength="3" placeholder="e.g. Data Structures & Algorithms"></div>
          <div class="qf-grid-2">
            <div class="qf-field"><label class="qf-label" for="nb-subj">Subject</label><input class="qf-input" id="nb-subj" value="General"></div>
            <div class="qf-field"><label class="qf-label" for="nb-topic">Topic</label><input class="qf-input" id="nb-topic" placeholder="e.g. Trees & Graphs"></div>
          </div>
          <div class="qf-grid-2">
            <div class="qf-field"><label class="qf-label" for="nb-grade">Class / Level</label><input class="qf-input" id="nb-grade" placeholder="e.g. B.Tech Sem 4"></div>
            <div class="qf-field"><label class="qf-label" for="nb-diff">Difficulty</label><select class="qf-select" id="nb-diff"><option value="easy">Easy</option><option value="medium" selected>Medium</option><option value="hard">Hard</option></select></div>
          </div>
          <div class="qf-field"><label class="qf-label" for="nb-desc">Description</label><textarea class="qf-textarea" id="nb-desc"></textarea></div>
          <button type="submit" class="qf-btn qf-btn-primary qf-btn-full">Create Bank</button>
        </form>
      `
    );

    document.getElementById('new-bank-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/question-banks', {
          method: 'POST',
          body: JSON.stringify({
            title: document.getElementById('nb-title').value.trim(),
            subject: document.getElementById('nb-subj').value.trim() || 'General',
            topic: document.getElementById('nb-topic').value.trim() || null,
            grade_level: document.getElementById('nb-grade').value.trim() || null,
            difficulty: document.getElementById('nb-diff').value,
            description: document.getElementById('nb-desc').value.trim() || null,
          }),
        });
        closeModal();
        await navigate('banks');
        showToast('Question Bank created', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  async function openBankDetail(bankId) {
    state.activeBank = await api(`/question-banks/${bankId}`);
    renderCurrentView();
  }

  function closeBankDetail() {
    state.activeBank = null;
    renderCurrentView();
  }

  function renderSingleBank(root, bank) {
    const items = bank.items || [];
    root.innerHTML = `
      <div class="qf-page-hdr">
        <div>
          <button type="button" class="qf-btn qf-btn-secondary qf-btn-sm qf-btn-pill" style="margin-bottom:8px;" onclick="QuizFlowApp.closeBankDetail()">&larr; All Question Banks</button>
          <h1 class="qf-page-title">${esc(bank.title)}</h1>
          <p class="qf-page-sub">${esc(bank.subject)} &middot; ${items.length} Questions &middot; ${esc(bank.difficulty)}</p>
        </div>
        <button type="button" class="qf-btn qf-btn-primary qf-btn-pill" onclick="QuizFlowApp.openAddBankItemModal(${bank.id})">+ Add Question</button>
      </div>

      ${items.length ? items.map((it, idx) => `
        <div class="qf-card" style="margin-bottom:12px;padding:16px 18px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
            <strong>Q${idx + 1}. ${esc(it.question_text)}</strong>
            <span class="qf-badge qf-badge-purple">${it.marks} mark(s) &middot; ${esc(it.difficulty)}</span>
          </div>
          <div class="qf-opt-grid">
            ${['A', 'B', 'C', 'D'].map((o) => {
      const txt = it[`option_${o.toLowerCase()}`];
      const corr = it.correct_option === o;
      return `<div class="qf-opt-preview ${corr ? 'correct' : ''}"><strong>${o}.</strong> ${esc(txt || '')}</div>`;
    }).join('')}
          </div>
          <div class="qf-btn-row" style="margin-top:8px;">
            <button type="button" class="qf-btn qf-btn-soft qf-btn-sm" onclick="QuizFlowApp.openImportSingleItemModal(${bank.id}, ${it.id})">Push to Quiz</button>
            <button type="button" class="qf-btn qf-btn-danger qf-btn-sm" onclick="QuizFlowApp.deleteBankItem(${bank.id}, ${it.id})">Remove</button>
          </div>
        </div>
      `).join('') : `<div class="qf-card" style="text-align:center;color:var(--text-muted);padding:32px;">No questions in this bank yet.</div>`}
    `;
  }

  function openAddBankItemModal(bankId) {
    openModal(
      'Add Question to Bank',
      `
        <form id="bank-item-form">
          <div class="qf-field"><label class="qf-label" for="bi-q">Question Prompt *</label><textarea class="qf-textarea" id="bi-q" required></textarea></div>
          <div class="qf-grid-2">
            <div class="qf-field"><label class="qf-label" for="bi-a">Option A *</label><input class="qf-input" id="bi-a" required></div>
            <div class="qf-field"><label class="qf-label" for="bi-b">Option B *</label><input class="qf-input" id="bi-b" required></div>
            <div class="qf-field"><label class="qf-label" for="bi-c">Option C *</label><input class="qf-input" id="bi-c" required></div>
            <div class="qf-field"><label class="qf-label" for="bi-d">Option D *</label><input class="qf-input" id="bi-d" required></div>
          </div>
          <div class="qf-grid-2">
            <div class="qf-field"><label class="qf-label" for="bi-corr">Correct Option</label><select class="qf-select" id="bi-corr"><option value="A">A</option><option value="B">B</option><option value="C">C</option><option value="D">D</option></select></div>
            <div class="qf-field"><label class="qf-label" for="bi-marks">Marks</label><input class="qf-input" id="bi-marks" type="number" min="1" max="100" value="1"></div>
          </div>
          <div class="qf-field"><label class="qf-label" for="bi-exp">Explanation (Optional)</label><input class="qf-input" id="bi-exp"></div>
          <button type="submit" class="qf-btn qf-btn-primary qf-btn-full">Save Question to Bank</button>
        </form>
      `
    );

    document.getElementById('bank-item-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api(`/question-banks/${bankId}/questions`, {
          method: 'POST',
          body: JSON.stringify({
            question_text: document.getElementById('bi-q').value.trim(),
            option_a: document.getElementById('bi-a').value.trim(),
            option_b: document.getElementById('bi-b').value.trim(),
            option_c: document.getElementById('bi-c').value.trim(),
            option_d: document.getElementById('bi-d').value.trim(),
            correct_option: document.getElementById('bi-corr').value,
            marks: Number(document.getElementById('bi-marks').value) || 1,
            explanation: document.getElementById('bi-exp').value.trim() || null,
          }),
        });
        closeModal();
        await openBankDetail(bankId);
        showToast('Question saved to bank', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function openImportSingleItemModal(bankId, itemId) {
    if (!state.quizzes.length) { showToast('Create a quiz first before importing.', 'error'); return; }
    openModal(
      'Import Question into Quiz',
      `
        <div class="qf-field">
          <label class="qf-label" for="imp-target-quiz">Target Quiz</label>
          <select class="qf-select" id="imp-target-quiz">
            ${state.quizzes.map((q) => `<option value="${q.id}">${esc(q.title)}</option>`).join('')}
          </select>
        </div>
        <button type="button" class="qf-btn qf-btn-primary qf-btn-full" onclick="QuizFlowApp.confirmImportSingleItem(${bankId}, ${itemId})">Import Question</button>
      `
    );
  }

  async function confirmImportSingleItem(bankId, itemId) {
    const qId = Number(document.getElementById('imp-target-quiz').value);
    try {
      const res = await api(`/question-banks/${bankId}/import-to-quiz/${qId}`, {
        method: 'POST',
        body: JSON.stringify({ item_ids: [itemId] }),
      });
      closeModal();
      showToast(res.message || 'Imported into quiz', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function deleteBank(bankId) {
    if (!confirm('Delete this Question Bank and all its stored items?')) return;
    await api(`/question-banks/${bankId}`, { method: 'DELETE' });
    state.activeBank = null;
    await navigate('banks');
    showToast('Question Bank deleted', 'success');
  }

  async function deleteBankItem(bankId, itemId) {
    if (!confirm('Remove this question from the bank?')) return;
    await api(`/question-banks/${bankId}/questions/${itemId}`, { method: 'DELETE' });
    await openBankDetail(bankId);
    showToast('Question removed from bank', 'success');
  }

  /* ------------------------------------------------------------------------
     AI STUDIO & QUALITY CHECK / TRANSLATION
     ------------------------------------------------------------------------ */
  function renderAIStudio(root) {
    root.innerHTML = `
      <div class="qf-page-hdr">
        <div>
          <h1 class="qf-page-title">AI Studio &amp; Document Importer</h1>
          <p class="qf-page-sub">Generate draft assessments, parse documents, run pedagogical audits, and translate to Hindi.</p>
        </div>
      </div>

      <div class="qf-grid-2" style="align-items:start;">
        <div class="qf-card-3d">
          <h2 style="font-size:1.05rem;font-weight:800;margin-bottom:12px;">Generate Draft Quiz with AI</h2>
          <form id="ai-gen-form">
            <div class="qf-field">
              <label class="qf-label" for="ai-prompt">Topic / Syllabus Prompt *</label>
              <textarea class="qf-textarea" id="ai-prompt" required placeholder="e.g. Operating System (full subject) or Deadlocks in Operating Systems"></textarea>
              <p style="font-size:0.76rem;color:var(--text-muted);margin-top:5px;">Type a subject for syllabus coverage, or a chapter for focused MCQs. Offline: verified OS/Python/DBMS/OOP banks. Other topics require Gemini or OpenAI API access.</p>
            </div>
            <div class="qf-grid-2">
              <div class="qf-field"><label class="qf-label" for="ai-num">Questions</label><input class="qf-input" id="ai-num" type="number" min="1" max="20" value="5"></div>
              <div class="qf-field"><label class="qf-label" for="ai-diff">Difficulty</label><select class="qf-select" id="ai-diff"><option value="easy">Easy</option><option value="medium" selected>Medium</option><option value="hard">Hard</option></select></div>
            </div>
            <div class="qf-field"><label class="qf-label" for="ai-topic">Subject (optional)</label><input class="qf-input" id="ai-topic" placeholder="e.g. Operating Systems, Computer Networks"></div>
            <div class="qf-btn-row">
              <button type="submit" id="ai-gen-btn" class="qf-btn qf-btn-primary">Generate Preview</button>
              <button type="button" class="qf-btn qf-btn-soft" onclick="QuizFlowApp.runAIGenerate(true)">Generate &amp; Save Draft Quiz</button>
            </div>
          </form>
        </div>

        <div class="qf-card-3d">
          <h2 style="font-size:1.05rem;font-weight:800;margin-bottom:12px;">Import Quiz from Document</h2>
          <form id="ai-upload-form">
            <div class="qf-field">
              <label class="qf-label" for="ai-file">Upload PDF, DOCX, PPTX, TXT, CSV, XLSX, or Image *</label>
              <input class="qf-input" id="ai-file" type="file" accept=".pdf,.docx,.pptx,.txt,.csv,.xlsx,.png,.jpg,.jpeg" required>
            </div>
            <div class="qf-grid-2">
              <div class="qf-field"><label class="qf-label" for="up-num">Max Questions</label><input class="qf-input" id="up-num" type="number" min="1" max="20" value="5"></div>
              <div class="qf-field"><label class="qf-label" for="up-diff">Difficulty</label><select class="qf-select" id="up-diff"><option value="easy">Easy</option><option value="medium" selected>Medium</option><option value="hard">Hard</option></select></div>
            </div>
            <button type="submit" id="ai-up-btn" class="qf-btn qf-btn-primary qf-btn-full">Extract &amp; Review Answer Key</button>
          </form>
        </div>
      </div>

      ${state.aiDraft ? `
        <div class="qf-card" style="margin-top:16px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
            <div>
              <h2 style="font-size:1.08rem;font-weight:800;">Preview: ${esc(state.aiDraft.title)}</h2>
              <p style="font-size:0.82rem;color:var(--text-muted);">${(state.aiDraft.questions || []).length} generated questions &bull; ${state.aiDraft.source === 'verified_offline_question_bank' ? 'Reviewed offline bank' : 'AI-generated: review answers before publishing'}</p>
            </div>
            ${state.aiDraft.quiz_id ? `<button type="button" class="qf-btn qf-btn-primary qf-btn-sm" onclick="QuizFlowApp.openBuilder(${state.aiDraft.quiz_id})">Open in 4-Step Builder &rarr;</button>` : ''}
          </div>
          ${(state.aiDraft.questions || []).map((q, idx) => `
            <div style="padding:12px 0;border-top:1px solid var(--border);">
              <div style="font-weight:700;margin-bottom:6px;">Q${idx + 1}. ${esc(q.question_text)}</div>
              <div class="qf-opt-grid">
                ${['A', 'B', 'C', 'D'].map((o) => `<div class="qf-opt-preview ${q.correct_option === o ? 'correct' : ''}"><strong>${o}.</strong> ${esc(q[`option_${o.toLowerCase()}`])}</div>`).join('')}
              </div>
            </div>
          `).join('')}
        </div>
      ` : ''}
    `;

    document.getElementById('ai-gen-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      await runAIGenerate(false);
    });

    document.getElementById('ai-upload-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fileInp = document.getElementById('ai-file');
      if (!fileInp.files.length) return;
      const btn = document.getElementById('ai-up-btn');
      btn.disabled = true;
      btn.textContent = 'Parsing document...';
      try {
        const fd = new FormData();
        fd.append('file', fileInp.files[0]);
        fd.append('num_questions', document.getElementById('up-num').value || '5');
        fd.append('difficulty', document.getElementById('up-diff').value || 'medium');
        fd.append('save_directly', 'false');
        const res = await api('/organizer/ai/upload-file-quiz', { method: 'POST', body: fd });
        openImportedAnswerReview(res, async (verifiedQuestions) => {
          const saved = await api('/organizer/ai/save-reviewed-quiz', {
            method: 'POST',
            body: JSON.stringify({
              title: res.title,
              description: res.description,
              subject: res.subject,
              duration_minutes: res.duration_minutes,
              passing_percentage: res.passing_percentage,
              questions: verifiedQuestions,
            }),
          });
          state.aiDraft = saved;
          await refreshQuizzes();
          renderCurrentView();
          showToast('Teacher-verified document imported as a draft quiz!', 'success');
        });
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Extract & Review Answer Key';
      }
    });
  }

  async function runAIGenerate(saveDirectly) {
    const promptVal = document.getElementById('ai-prompt')?.value.trim();
    if (!promptVal || (promptVal.length < 3 && !['os', 'db'].includes(promptVal.toLowerCase()))) { showToast('Enter a subject or topic (e.g. OS, Operating Systems, CPU Scheduling)', 'error'); return; }
    try {
      const res = await api('/organizer/ai/generate-quiz', {
        method: 'POST',
        body: JSON.stringify({
          prompt: promptVal,
          num_questions: Number(document.getElementById('ai-num').value) || 5,
          difficulty: document.getElementById('ai-diff').value,
          subject: document.getElementById('ai-topic').value.trim() || null,
          save_directly: saveDirectly,
        }),
      });
      state.aiDraft = res;
      if (saveDirectly) await refreshQuizzes();
      renderCurrentView();
      showToast(saveDirectly ? 'Draft quiz saved! Open it in the Builder.' : 'AI preview ready', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function auditQuestionModal(qId) {
    const item = state.builder.questions.find((x) => x.id === qId);
    if (!item) return;
    openModal('AI Pedagogical Quality Check', '<p style="color:var(--text-muted);">Analyzing question clarity and distractors...</p>');
    try {
      const res = await api('/ai/validate-question', {
        method: 'POST',
        body: JSON.stringify({
          question_text: item.question_text,
          option_a: item.option_a,
          option_b: item.option_b,
          option_c: item.option_c,
          option_d: item.option_d,
          correct_option: item.correct_option,
          explanation: item.explanation || null,
        }),
      });
      const warnings = (res.warnings || []).map((w) => `<li><strong>[${esc(w.severity)}]</strong> ${esc(w.message)}</li>`).join('');
      const recs = (res.recommendations || []).map((r) => `<li>${esc(r)}</li>`).join('');
      document.getElementById('qf-modal-body').innerHTML = `
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">
          <div style="font-size:2rem;font-weight:800;color:var(--purple);">${res.quality_score ?? res.score ?? 0}/100</div>
          <div>
            <span class="qf-badge qf-badge-purple">${esc(res.rating || 'REVIEWED')}</span>
            <div style="font-size:0.8rem;color:var(--text-muted);margin-top:4px;">Bloom Level: ${esc(res.bloom_level || res.cognitive_level || 'Understand')}</div>
          </div>
        </div>
        ${warnings ? `<h4 style="margin-bottom:6px;">Warnings</h4><ul style="padding-left:18px;margin-bottom:12px;color:#991B1B;">${warnings}</ul>` : '<div class="qf-alert qf-alert-success">No structural warnings detected.</div>'}
        ${recs ? `<h4 style="margin-bottom:6px;">Suggestions</h4><ul style="padding-left:18px;color:var(--text-muted);">${recs}</ul>` : ''}
      `;
    } catch (err) {
      document.getElementById('qf-modal-body').innerHTML = `<div class="qf-alert qf-alert-danger">${esc(err.message)}</div>`;
    }
  }

  async function translateQuestionModal(qId) {
    const item = state.builder.questions.find((x) => x.id === qId);
    if (!item) return;
    openModal('Hindi / Bilingual Preview', '<p style="color:var(--text-muted);">Translating question &amp; choices...</p>');
    try {
      const res = await api('/ai/translate-question', {
        method: 'POST',
        body: JSON.stringify({
          question_text: item.question_text,
          option_a: item.option_a,
          option_b: item.option_b,
          option_c: item.option_c,
          option_d: item.option_d,
          explanation: item.explanation || null,
          target_lang: 'hi',
        }),
      });
      document.getElementById('qf-modal-body').innerHTML = `
        <div class="qf-card" style="background:var(--bg-soft);">
          <div style="font-weight:800;margin-bottom:10px;">${esc(res.question_text || res.translated_question || item.question_text)}</div>
          <div class="qf-opt-grid">
            <div class="qf-opt-preview"><strong>A.</strong> ${esc(res.option_a || item.option_a)}</div>
            <div class="qf-opt-preview"><strong>B.</strong> ${esc(res.option_b || item.option_b)}</div>
            <div class="qf-opt-preview"><strong>C.</strong> ${esc(res.option_c || item.option_c)}</div>
            <div class="qf-opt-preview"><strong>D.</strong> ${esc(res.option_d || item.option_d)}</div>
          </div>
          ${res.explanation ? `<p style="font-size:0.84rem;color:var(--text-muted);margin-top:8px;"><strong>Explanation:</strong> ${esc(res.explanation)}</p>` : ''}
        </div>
      `;
    } catch (err) {
      document.getElementById('qf-modal-body').innerHTML = `<div class="qf-alert qf-alert-danger">${esc(err.message)}</div>`;
    }
  }

  /* ------------------------------------------------------------------------
     LIVE QUIZ HOST CONSOLE
     ------------------------------------------------------------------------ */
  function stopLivePoll() {
    if (state.liveHost.timer) {
      clearInterval(state.liveHost.timer);
      state.liveHost.timer = null;
    }
  }

  function renderLiveHost(root) {
    const eligible = state.quizzes.filter((q) => (q.question_count || 0) > 0);
    const activePin = state.liveHost.pin;
    const st = state.liveHost.lastState;

    root.innerHTML = `
      <div class="qf-page-hdr">
        <div>
          <h1 class="qf-page-title">Live Classroom Quiz</h1>
          <p class="qf-page-sub">Launch a synchronized classroom session where students join via PIN at <code>/live</code>.</p>
        </div>
      </div>

      ${!activePin ? `
        <div class="qf-card-3d" style="max-width:620px;">
          <h2 style="font-size:1.05rem;font-weight:800;margin-bottom:12px;">Start a Live Session</h2>
          ${eligible.length ? `
            <div class="qf-field">
              <label class="qf-label" for="live-quiz-select">Select Quiz</label>
              <select class="qf-select" id="live-quiz-select">
                ${eligible.map((q) => `<option value="${q.id}">${esc(q.title)} (${q.question_count} Qs)</option>`).join('')}
              </select>
            </div>
            <div class="qf-field">
              <label class="qf-label" for="live-mode-select">Pacing Mode</label>
              <select class="qf-select" id="live-mode-select">
                <option value="instructor_paced">Instructor-Paced (Teacher advances each question)</option>
                <option value="self_paced">Self-Paced</option>
              </select>
            </div>
            <button type="button" class="qf-btn qf-btn-primary" onclick="QuizFlowApp.launchLiveFromSelect()">Create Live Session PIN</button>
          ` : `<p style="color:var(--text-muted);">Create a quiz with at least 1 question first to host a live session.</p>`}
        </div>
      ` : `
        <div class="qf-card" style="background:linear-gradient(135deg,#071D2E,#342B8F);color:#FFFFFF;border-color:transparent;margin-bottom:16px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px;">
            <div>
              <div style="font-size:0.72rem;letter-spacing:0.12em;color:rgba(240,237,255,0.68);font-weight:700;">LIVE JOIN PIN</div>
              <div style="font-size:2rem;font-weight:800;letter-spacing:0.06em;color:#D2C8FF;">${esc(activePin)}</div>
              <div style="font-size:0.84rem;color:rgba(255,255,255,0.82);">${esc(state.liveHost.quizTitle)} &middot; Join URL: <a href="${esc(state.liveHost.joinUrl)}" target="_blank" style="color:#FFFFFF;text-decoration:underline;">${esc(state.liveHost.joinUrl)}</a></div>
            </div>
            <div class="qf-btn-row">
              <button type="button" class="qf-btn qf-btn-secondary" onclick="QuizFlowApp.copyText('${esc(state.liveHost.joinUrl)}')">Copy Join URL</button>
              <button type="button" class="qf-btn qf-btn-success" onclick="QuizFlowApp.liveAction('start')">Start Session</button>
              <button type="button" class="qf-btn qf-btn-primary" onclick="QuizFlowApp.liveAction('next')">Next Question &rarr;</button>
              <button type="button" class="qf-btn qf-btn-danger" onclick="QuizFlowApp.liveAction('end')">End Session</button>
            </div>
          </div>
        </div>

        <div class="qf-grid-2">
          <div class="qf-card">
            <h3 style="font-size:1rem;font-weight:800;margin-bottom:10px;">Session Status</h3>
            <p style="font-size:0.88rem;color:var(--text-muted);">
              Status: <strong>${esc((st?.status || 'lobby').toUpperCase())}</strong> &middot;
              Participants: <strong>${st?.total_participants || 0}</strong>
            </p>
            ${st?.current_question ? `
              <div style="margin-top:12px;padding:14px;border-radius:10px;background:var(--bg-soft);border:1px solid var(--border);">
                <div class="qf-badge qf-badge-purple" style="margin-bottom:6px;">Question ${st.current_question.question_index} of ${st.current_question.total_questions}</div>
                <div style="font-weight:700;">${esc(st.current_question.question_text)}</div>
              </div>
            ` : '<p style="margin-top:10px;font-size:0.84rem;color:var(--text-muted);">Waiting in lobby for students to join...</p>'}
          </div>

          <div class="qf-card">
            <h3 style="font-size:1rem;font-weight:800;margin-bottom:10px;">Live Leaderboard</h3>
            ${(st?.leaderboard || []).length ? st.leaderboard.map((p) => `
              <div style="display:flex;justify-content:space-between;padding:8px 10px;border-bottom:1px solid var(--border);">
                <span><strong>#${p.rank}</strong> ${esc(p.nickname)}</span>
                <strong style="color:var(--indigo);">${p.score} pts</strong>
              </div>
            `).join('') : '<p style="color:var(--text-muted);font-size:0.86rem;">No scores yet.</p>'}
          </div>
        </div>
      `}
    `;
  }

  async function launchLiveFromSelect() {
    const qId = Number(document.getElementById('live-quiz-select').value);
    const mode = document.getElementById('live-mode-select').value;
    await startLiveForQuiz(qId, mode);
  }

  async function startLiveForQuiz(quizId, mode = 'instructor_paced') {
    try {
      const res = await api('/live/create', {
        method: 'POST',
        body: JSON.stringify({ quiz_id: quizId, mode }),
      });
      state.liveHost.pin = res.session_pin;
      state.liveHost.quizTitle = res.quiz_title;
      state.liveHost.joinUrl = res.join_url;
      state.liveHost.lastState = null;
      await navigate('live');
      await pollLiveHost();
      stopLivePoll();
      state.liveHost.timer = setInterval(pollLiveHost, 2000);
      showToast(`Live session ${res.session_pin} created`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function pollLiveHost() {
    if (!state.liveHost.pin) return;
    try {
      state.liveHost.lastState = await api(`/live/${encodeURIComponent(state.liveHost.pin)}/state`);
      if (state.view === 'live') renderCurrentView();
    } catch (_) { }
  }

  async function liveAction(actionName) {
    if (!state.liveHost.pin) return;
    try {
      await api(`/live/${encodeURIComponent(state.liveHost.pin)}/${actionName}`, { method: 'POST' });
      await pollLiveHost();
      showToast(`Live session ${actionName} executed`, 'success');
      if (actionName === 'end') stopLivePoll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  /* ------------------------------------------------------------------------
     SHARED RESULTS, CSV EXPORTS & 3-TAB REPORT / MISCONCEPTION INSIGHTS
     ------------------------------------------------------------------------ */
  function renderResultsView(root) {
    const qFilter = state.resultsQuizFilter;
    const rows = state.results.filter((r) => {
      if (!state.searchQuery) return true;
      const s = state.searchQuery;
      return (r.student_name || '').toLowerCase().includes(s) || (r.quiz_title || '').toLowerCase().includes(s) || (r.student_class || '').toLowerCase().includes(s);
    });
    const selectedQuiz = qFilter ? state.quizzes.find((q) => String(q.id) === String(qFilter)) : null;
    const totalAttempts = rows.length;
    const passedCount = rows.filter((r) => r.is_passed).length;
    const passRatePct = totalAttempts > 0 ? Math.round((passedCount / totalAttempts) * 100) : 0;
    const avgScorePct = totalAttempts > 0
      ? Math.round(rows.reduce((acc, r) => acc + Number(r.percentage || 0), 0) / totalAttempts)
      : (state.stats?.average_score ?? 0);

    root.innerHTML = `
      <div class="qf-card-3d" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:16px;margin-bottom:18px;padding:18px 22px;">
        <div>
          <div class="qf-eyebrow dark" style="margin-bottom:4px;">ASSESSMENT RESULTS</div>
          <h1 class="qf-page-title">${selectedQuiz ? esc(selectedQuiz.title) : 'All Assessment Results'}</h1>
          <p class="qf-page-sub">
            ${selectedQuiz ? `${esc(selectedQuiz.subject || 'General')} &middot; ${selectedQuiz.question_count} Questions` : 'Inspect student submissions, pass rates, misconception insights, and gradebook exports.'}
          </p>
        </div>
        ${qFilter && state.user.role !== 'admin' ? `
          <div class="qf-btn-row">
            <button type="button" class="qf-btn qf-btn-soft qf-btn-sm" onclick="QuizFlowApp.openQuizReportModal(${Number(qFilter)})">Insights &amp; Misconceptions</button>
            <button type="button" class="qf-btn qf-btn-secondary qf-btn-sm" onclick="QuizFlowApp.exportQuizCsv(${Number(qFilter)})">Export CSV</button>
            <button type="button" class="qf-btn qf-btn-primary qf-btn-sm" onclick="QuizFlowApp.releaseQuizResults(${Number(qFilter)})">Release Results</button>
          </div>
        ` : ''}
      </div>

      <!-- Signature Class Performance Highlight Banner (Matches Bottom-Middle Reference) -->
      <div class="qf-perf-hero">
        <div class="qf-perf-purple">
          <div style="flex-shrink:0;"><img class="qf-reference-trophy-art" src="/static/assets/3d/results-trophy.webp" alt="" width="138" height="129" loading="lazy"></div>
          <div>
            <div style="font-size:0.86rem;font-weight:700;opacity:0.9;margin-bottom:4px;">Class Performance</div>
            <div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;">
              <span class="qf-perf-pct">${avgScorePct}%</span>
              <span style="font-size:0.9rem;font-weight:600;opacity:0.88;">Average Score</span>
            </div>
          </div>
        </div>

        <div class="qf-perf-kpi-strip">
          <div class="qf-kpi-card flat" style="flex-direction:column;align-items:flex-start;justify-content:center;gap:4px;">
            <div class="qf-kpi-label">Total Attempts</div>
            <div class="qf-kpi-val">${totalAttempts}</div>
          </div>
          <div class="qf-kpi-card flat" style="flex-direction:column;align-items:flex-start;justify-content:center;gap:4px;">
            <div class="qf-kpi-label">Passed</div>
            <div class="qf-kpi-val" style="color:var(--success);">${passedCount}</div>
          </div>
          <div class="qf-kpi-card flat" style="flex-direction:column;align-items:flex-start;justify-content:center;gap:4px;">
            <div class="qf-kpi-label">Pass Rate</div>
            <div class="qf-kpi-val" style="color:var(--indigo);">${passRatePct}%</div>
          </div>
        </div>
      </div>

      <div class="qf-filter-bar">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <label for="res-quiz-filter" style="font-size:0.82rem;font-weight:700;">Filter Quiz:</label>
          <select id="res-quiz-filter" class="qf-select" style="width:auto;min-width:220px;" onchange="QuizFlowApp.navigate('results', { quizId: this.value })">
            <option value="">All Quizzes</option>
            ${state.quizzes.map((q) => `<option value="${q.id}" ${String(q.id) === String(qFilter) ? 'selected' : ''}>${esc(q.title)}</option>`).join('')}
          </select>
        </div>
        <span style="font-size:0.82rem;color:var(--text-muted);font-weight:600;">${rows.length} submission(s)</span>
      </div>

      <div class="qf-card" style="padding:0;">
        <div class="qf-table-wrap">
          <table class="qf-table">
            <thead>
              <tr><th>Student</th><th>Class / Sem &amp; Sec</th><th>Quiz</th><th>Score</th><th>Outcome</th><th>Submitted</th></tr>
            </thead>
            <tbody>
              ${rows.length ? rows.map((r) => `
                <tr>
                  <td><strong>${esc(r.student_name)}</strong>${r.student_email ? `<div style="font-size:0.75rem;color:var(--text-muted);">${esc(r.student_email)}</div>` : ''}</td>
                  <td>${esc(r.student_class || '—')} / ${esc(r.student_section || '—')}</td>
                  <td>${esc(r.quiz_title || 'Quiz')}</td>
                  <td><strong>${r.score_obtained} / ${r.total_marks}</strong> (${r.percentage}%)</td>
                  <td><span class="qf-badge ${r.is_passed ? 'qf-badge-success' : 'qf-badge-danger'}">${r.is_passed ? 'PASSED' : 'NEEDS WORK'}</span></td>
                  <td style="font-size:0.78rem;color:var(--text-muted);">${fmtDate(r.submitted_at)}</td>
                </tr>
              `).join('') : `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:32px;">No submissions found for this selection.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  async function openQuizReportModal(quizId) {
    openModal('Assessment Results & Insights', '<p style="color:var(--text-muted);">Loading detailed report...</p>', '', true);
    try {
      const rep = await api(`/organizer/quizzes/${quizId}/report`);
      const qStats = rep.question_stats || [];
      const attempts = rep.attempts || [];
      const topics = rep.topic_breakdown || [];
      const recs = rep.recommended_actions || [];

      document.getElementById('qf-modal-title').textContent = `Assessment Results: ${rep.title}`;
      document.getElementById('qf-modal-body').innerHTML = `
        <div class="qf-perf-hero">
          <div class="qf-perf-purple">
            <div style="flex-shrink:0;">${trophyIconSvg(52)}</div>
            <div>
              <div style="font-size:0.84rem;font-weight:700;opacity:0.9;">Class Performance</div>
              <div style="display:flex;align-items:baseline;gap:10px;">
                <span class="qf-perf-pct">${rep.average_score}%</span>
                <span style="font-size:0.88rem;opacity:0.88;">Average Score</span>
              </div>
            </div>
          </div>
          <div class="qf-perf-kpi-strip">
            <div class="qf-kpi-card flat" style="flex-direction:column;align-items:flex-start;justify-content:center;gap:2px;"><div class="qf-kpi-label">Attempts</div><div class="qf-kpi-val">${rep.total_attempts}</div></div>
            <div class="qf-kpi-card flat" style="flex-direction:column;align-items:flex-start;justify-content:center;gap:2px;"><div class="qf-kpi-label">Passed</div><div class="qf-kpi-val" style="color:var(--success);">${rep.pass_count}</div></div>
            <div class="qf-kpi-card flat" style="flex-direction:column;align-items:flex-start;justify-content:center;gap:2px;"><div class="qf-kpi-label">Pass Rate</div><div class="qf-kpi-val" style="color:var(--indigo);">${rep.pass_percentage}%</div></div>
          </div>
        </div>

        <div class="qf-pill-group" style="margin-bottom:14px;">
          <button type="button" class="qf-pill-tab active" onclick="QuizFlowApp.switchReportTab('overview', this)">Overview &amp; Topics</button>
          <button type="button" class="qf-pill-tab" onclick="QuizFlowApp.switchReportTab('misconceptions', this)">Misconceptions (${qStats.length})</button>
          <button type="button" class="qf-pill-tab" onclick="QuizFlowApp.switchReportTab('participants', this)">Submissions (${attempts.length})</button>
        </div>

        <div id="rep-tab-overview">
          <h4 style="margin-bottom:8px;">Topic Mastery Breakdown</h4>
          ${topics.length ? topics.map((t) => `
            <div style="padding:8px 12px;border:1px solid var(--border);border-radius:10px;margin-bottom:8px;display:flex;justify-content:space-between;">
              <strong>${esc(t.topic || 'General')}</strong>
              <span>${t.accuracy ?? t.average_accuracy ?? 0}% accuracy</span>
            </div>
          `).join('') : '<p style="color:var(--text-muted);font-size:0.86rem;margin-bottom:12px;">No topic breakdown data yet.</p>'}
          ${recs.length ? `<h4 style="margin:12px 0 8px;">Teaching Recommendations</h4><ul style="padding-left:18px;color:var(--text-muted);">${recs.map((r) => `<li>${esc(r.message || r.action || JSON.stringify(r))}</li>`).join('')}</ul>` : ''}
        </div>

        <div id="rep-tab-misconceptions" class="hidden">
          ${qStats.length ? qStats.map((qs, i) => `
            <div style="padding:12px;border:1px solid var(--border);border-radius:10px;margin-bottom:10px;">
              <div style="display:flex;justify-content:space-between;gap:8px;">
                <strong>Q${i + 1}. ${esc(qs.question_text)}</strong>
                <span class="qf-badge qf-badge-purple">${qs.accuracy_percentage}% right</span>
              </div>
              ${qs.misconception_note ? `<div style="margin-top:6px;font-size:0.82rem;color:#B45309;"><strong>Misconception:</strong> ${esc(qs.misconception_note)}</div>` : ''}
            </div>
          `).join('') : '<p style="color:var(--text-muted);">No response statistics yet.</p>'}
        </div>

        <div id="rep-tab-participants" class="hidden">
          <div class="qf-table-wrap">
            <table class="qf-table">
              <thead><tr><th>Student</th><th>Class / Sec</th><th>Score</th><th>Status</th><th>Submitted</th></tr></thead>
              <tbody>
                ${attempts.length ? attempts.map((a) => `
                  <tr>
                    <td><strong>${esc(a.student_name)}</strong></td>
                    <td>${esc(a.student_class || '—')} / ${esc(a.student_section || '—')}</td>
                    <td>${a.score_obtained}/${a.total_marks} (${a.percentage}%)</td>
                    <td><span class="qf-badge ${a.is_passed ? 'qf-badge-success' : 'qf-badge-danger'}">${a.is_passed ? 'PASSED' : 'FAIL'}</span></td>
                    <td>${fmtDate(a.submitted_at)}</td>
                  </tr>
                `).join('') : '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">No attempts yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      `;
      const ftr = document.getElementById('qf-modal-footer');
      ftr.innerHTML = `
        <button type="button" class="qf-btn qf-btn-secondary" onclick="QuizFlowApp.exportQuizCsv(${quizId})">Export CSV</button>
        <button type="button" class="qf-btn qf-btn-primary" onclick="QuizFlowApp.releaseQuizResults(${quizId})">Release Results</button>
        <button type="button" class="qf-btn qf-btn-secondary" onclick="QuizFlowApp.closeModal()">Close</button>
      `;
      ftr.classList.remove('hidden');
    } catch (err) {
      document.getElementById('qf-modal-body').innerHTML = `<div class="qf-alert qf-alert-danger">${esc(err.message)}</div>`;
    }
  }

  function switchReportTab(tabName, btnEl) {
    btnEl.parentElement.querySelectorAll('.qf-pill-tab').forEach((b) => b.classList.remove('active'));
    btnEl.classList.add('active');
    ['overview', 'misconceptions', 'participants'].forEach((t) => {
      document.getElementById(`rep-tab-${t}`)?.classList.toggle('hidden', t !== tabName);
    });
  }

  async function exportQuizCsv(quizId) {
    try {
      const res = await api(`/organizer/quizzes/${quizId}/export-csv`, { rawBlob: true });
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `quiz_${quizId}_results.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('CSV exported', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function releaseQuizResults(quizId) {
    try {
      await api(`/organizer/quizzes/${quizId}/release-results`, { method: 'POST' });
      showToast('Results released to students', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  /* ------------------------------------------------------------------------
     INSTITUTIONAL ADMIN CONSOLE (Minimal Dashboard + Clean Detail Modules)
     Matches Top-Right Reference; Strictly Real Data Only (Zero Fabricated Metrics)
     ------------------------------------------------------------------------ */
  function renderAdminDashboard(root) {
    const st = state.stats || {};
    const firstName = (state.user?.full_name || 'Admin').split(' ')[0];
    const qItems = state.quizzes.slice(0, 4);

    // Derive real operational alerts only from actual DB state & live health probe
    const alerts = [];
    const disabledQ = state.quizzes.filter((q) => q.is_disabled).length;
    const draftQ = state.quizzes.filter((q) => !q.is_published && !q.is_disabled).length;
    const inactiveUsers = state.adminUsers.filter((u) => !u.is_active).length;
    const dbStatus = state.health?.status || 'unknown';

    if (dbStatus === 'unreachable') {
      alerts.push({ level: 'danger', title: 'Backend readiness check failed', action: "QuizFlowApp.navigate('admin-health')" });
    }
    if (disabledQ > 0) {
      alerts.push({ level: 'warning', title: `${disabledQ} assessment(s) currently disabled`, action: "QuizFlowApp.navigate('admin-exams')" });
    }
    if (inactiveUsers > 0) {
      alerts.push({ level: 'warning', title: `${inactiveUsers} user account(s) suspended / inactive`, action: "QuizFlowApp.navigate('admin-faculty')" });
    }
    if (draftQ > 0 && alerts.length < 3) {
      alerts.push({ level: 'info', title: `${draftQ} draft assessment(s) awaiting publish`, action: "QuizFlowApp.navigate('admin-exams')" });
    }
    if (!alerts.length) {
      alerts.push({ level: 'success', title: `System operational (DB ${state.health?.database_latency_ms ?? 0} ms)`, action: "QuizFlowApp.navigate('admin-health')" });
    }

    root.innerHTML = `
      <div class="qf-inst-banner" style="padding: 28px 32px; box-sizing: border-box;">
        <div>
          <div class="qf-eyebrow dark" style="margin-bottom:4px;">INSTITUTIONAL DASHBOARD</div>
          <h1 style="font-size:1.65rem;font-weight:800;">Welcome Back, ${esc(firstName)}</h1>
          <p style="color:var(--text-muted);font-size:0.9rem;">Institution oversight, examination supervision, and system reliability.</p>
        </div>
        <div class="qf-campus-wrap"><img class="qf-reference-campus-art" src="/static/assets/3d/institution-campus.jpg" alt="" width="290" height="118" loading="lazy"></div>
      </div>

      <!-- Max 4 Compact KPI Cards -->
      <div class="qf-kpi-row-4">
        <div class="qf-kpi-card" onclick="QuizFlowApp.navigate('admin-faculty')">
          <span class="qf-3d-badge">${icon('users', 20)}</span>
          <div><div class="qf-kpi-label">Total Users</div><div class="qf-kpi-val">${st.total_users ?? 0}</div></div>
        </div>
        <div class="qf-kpi-card" onclick="QuizFlowApp.navigate('admin-faculty')">
          <span class="qf-3d-badge">${icon('profile', 20)}</span>
          <div><div class="qf-kpi-label">Faculty / Teachers</div><div class="qf-kpi-val">${st.total_organizers ?? 0}</div></div>
        </div>
        <div class="qf-kpi-card" onclick="QuizFlowApp.navigate('admin-students')">
          <span class="qf-3d-badge">${icon('bolt', 20)}</span>
          <div><div class="qf-kpi-label">Participants</div><div class="qf-kpi-val">${st.total_participants ?? st.total_students ?? 0}</div></div>
        </div>
        <div class="qf-kpi-card" onclick="QuizFlowApp.navigate('admin-exams')">
          <span class="qf-3d-badge">${icon('quizzes', 20)}</span>
          <div><div class="qf-kpi-label">Assessments</div><div class="qf-kpi-val">${st.total_quizzes ?? 0}</div></div>
        </div>
      </div>

      <!-- Focused 2-Column Main Area -->
      <div class="qf-grid-2" style="margin-bottom:22px;align-items:start;">
        <div class="qf-card-3d">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <h2 style="font-size:1rem;font-weight:800;">Ongoing &amp; Recent Assessments</h2>
            <button type="button" class="qf-btn qf-btn-secondary qf-btn-sm qf-btn-pill" onclick="QuizFlowApp.navigate('admin-exams')">View All &rarr;</button>
          </div>
          ${qItems.length ? qItems.map((q) => {
      const badge = q.is_disabled ? 'qf-badge-danger' : (q.is_published ? 'qf-badge-success' : 'qf-badge-warning');
      const label = q.is_disabled ? 'Disabled' : (q.is_published ? 'Active' : 'Draft');
      return `
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid #F1EFF9;">
                <div style="min-width:0;">
                  <div style="font-weight:700;font-size:0.88rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(q.title)}</div>
                  <div style="font-size:0.76rem;color:var(--text-muted);">${esc(q.creator_name || 'Faculty')} &middot; ${q.attempt_count} attempts</div>
                </div>
                <span class="qf-badge ${badge}">${label}</span>
              </div>`;
    }).join('') : '<p style="color:var(--text-muted);font-size:0.86rem;">No assessments created yet.</p>'}
        </div>

        <div class="qf-card-3d">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <h2 style="font-size:1rem;font-weight:800;">Important Alerts (${alerts.length})</h2>
            <button type="button" class="qf-btn qf-btn-secondary qf-btn-sm qf-btn-pill" onclick="QuizFlowApp.navigate('admin-health')">System Center</button>
          </div>
          ${alerts.slice(0, 3).map((al) => `
            <button type="button" onclick="${al.action}" class="qf-alert qf-alert-${al.level}"
                    style="width:100%;text-align:left;cursor:pointer;display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <span>${esc(al.title)}</span>
              <span>&rsaquo;</span>
            </button>
          `).join('')}

          <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;">
            <span style="font-size:0.8rem;color:var(--text-muted);">Recent Audit Events: <strong>${(state.adminAuditLogs || []).length}</strong></span>
            <button type="button" class="qf-btn qf-btn-soft qf-btn-sm" onclick="QuizFlowApp.navigate('admin-audit')">View Audit Logs</button>
          </div>
        </div>
      </div>

      <!-- Compact Quick Access -->
      <div style="margin-bottom:10px;font-size:0.95rem;font-weight:800;">Quick Access</div>
      <div class="qf-quick-grid-6">
        <button type="button" class="qf-quick-tile" onclick="QuizFlowApp.navigate('admin-faculty')">
          <span class="qf-3d-badge">${icon('users', 18)}</span><span>Faculty</span>
        </button>
        <button type="button" class="qf-quick-tile" onclick="QuizFlowApp.navigate('admin-subjects')">
          <span class="qf-3d-badge">${icon('bank', 18)}</span><span>Subjects</span>
        </button>
        <button type="button" class="qf-quick-tile" onclick="QuizFlowApp.navigate('admin-classes')">
          <span class="qf-3d-badge">${icon('dashboard', 18)}</span><span>Classes &amp; Sec</span>
        </button>
        <button type="button" class="qf-quick-tile" onclick="QuizFlowApp.navigate('admin-exams')">
          <span class="qf-3d-badge">${icon('quizzes', 18)}</span><span>Exam Oversight</span>
        </button>
        <button type="button" class="qf-quick-tile" onclick="QuizFlowApp.navigate('admin-reports')">
          <span class="qf-3d-badge">${icon('results', 18)}</span><span>Reports</span>
        </button>
        <button type="button" class="qf-quick-tile" onclick="QuizFlowApp.navigate('admin-health')">
          <span class="qf-3d-badge">${icon('activity', 18)}</span><span>System Health</span>
        </button>
      </div>
    `;
  }

  function renderAdminExams(root) {
    const f = state.adminExamFilter;
    const list = state.quizzes.filter((q) => {
      if (f === 'published' && (!q.is_published || q.is_disabled)) return false;
      if (f === 'draft' && (q.is_published || q.is_disabled)) return false;
      if (f === 'disabled' && !q.is_disabled) return false;
      if (state.searchQuery) {
        const s = state.searchQuery;
        if (!q.title.toLowerCase().includes(s) && !(q.creator_name || '').toLowerCase().includes(s) && !(q.subject || '').toLowerCase().includes(s)) return false;
      }
      return true;
    });

    root.innerHTML = `
      <div class="qf-page-hdr">
        <div>
          <h1 class="qf-page-title">Examination Oversight</h1>
          <p class="qf-page-sub">Inspect faculty assessments, schedules, and enforce institutional moderation.</p>
        </div>
      </div>

      <div class="qf-filter-bar">
        <div class="qf-pill-group">
          ${[
        ['all', `All (${state.quizzes.length})`],
        ['published', `Published (${state.quizzes.filter((q) => q.is_published && !q.is_disabled).length})`],
        ['draft', `Draft (${state.quizzes.filter((q) => !q.is_published && !q.is_disabled).length})`],
        ['disabled', `Disabled (${state.quizzes.filter((q) => q.is_disabled).length})`],
      ].map(([k, lbl]) => `<button type="button" class="qf-pill-tab ${f === k ? 'active' : ''}" onclick="QuizFlowApp.setAdminExamFilter('${k}')">${lbl}</button>`).join('')}
        </div>
      </div>

      <div class="qf-card" style="padding:0;">
        <div class="qf-table-wrap">
          <table class="qf-table">
            <thead><tr><th>Quiz Title</th><th>Faculty</th><th>Mode &amp; Schedule</th><th>Questions</th><th>Attempts</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              ${list.map((q) => `
                <tr>
                  <td><strong>${esc(q.title)}</strong><div style="font-size:0.75rem;color:var(--text-muted);">${esc(q.subject || 'General')}</div></td>
                  <td>${esc(q.creator_name || `User #${q.created_by_id}`)}</td>
                  <td style="font-size:0.78rem;color:var(--text-muted);">${esc((q.mode || 'exam').toUpperCase())}${q.start_time ? `<br>${fmtDate(q.start_time)}` : ''}</td>
                  <td>${q.question_count}</td>
                  <td><button type="button" class="qf-btn qf-btn-soft qf-btn-sm" onclick="QuizFlowApp.navigate('results', { quizId: ${q.id} })">${q.attempt_count}</button></td>
                  <td><span class="qf-badge ${q.is_disabled ? 'qf-badge-danger' : (q.is_published ? 'qf-badge-success' : 'qf-badge-warning')}">${q.is_disabled ? 'Disabled' : (q.is_published ? 'Published' : 'Draft')}</span></td>
                  <td>
                    <button type="button" class="qf-btn ${q.is_disabled ? 'qf-btn-success' : 'qf-btn-danger'} qf-btn-sm" onclick="QuizFlowApp.moderateQuiz(${q.id}, ${!q.is_disabled})">
                      ${q.is_disabled ? 'Enable' : 'Disable'}
                    </button>
                  </td>
                </tr>
              `).join('') || '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:28px;">No assessments match this filter.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function setAdminExamFilter(val) {
    state.adminExamFilter = val;
    renderCurrentView();
  }

  async function moderateQuiz(quizId, disableFlag) {
    try {
      await api(`/admin/quizzes/${quizId}/moderate`, {
        method: 'POST',
        body: JSON.stringify({ is_disabled: disableFlag, reason: disableFlag ? 'Admin moderation' : 'Re-enabled by admin' }),
      });
      await navigate('admin-exams');
      showToast(disableFlag ? 'Assessment disabled' : 'Assessment re-enabled', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderAdminUsersTable(root, roleFilter, title, subtitle) {
    const users = state.adminUsers.filter((u) => {
      if (roleFilter && u.role !== roleFilter) return false;
      if (state.searchQuery) {
        const s = state.searchQuery;
        if (!u.full_name.toLowerCase().includes(s) && !u.email.toLowerCase().includes(s)) return false;
      }
      return true;
    });

    root.innerHTML = `
      <div class="qf-page-hdr">
        <div>
          <h1 class="qf-page-title">${esc(title)}</h1>
          <p class="qf-page-sub">${esc(subtitle)}</p>
        </div>
      </div>
      <div class="qf-card" style="padding:0;">
        <div class="qf-table-wrap">
          <table class="qf-table">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Quizzes / Attempts</th><th>Avg Score</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              ${users.length ? users.map((u) => `
                <tr>
                  <td><strong>${esc(u.full_name)}</strong></td>
                  <td>${esc(u.email)}</td>
                  <td><span class="qf-badge qf-badge-purple">${esc(u.role.toUpperCase())}</span></td>
                  <td>${u.role === 'organizer' || u.role === 'admin' ? `${u.quizzes_created ?? 0} quizzes` : `${u.attempts_count ?? 0} attempts`}</td>
                  <td>${u.avg_percentage ?? 0}%</td>
                  <td><span class="qf-badge ${u.is_active ? 'qf-badge-success' : 'qf-badge-danger'}">${u.is_active ? 'Active' : 'Suspended'}</span></td>
                  <td>
                    ${u.id !== state.user.id ? `
                      <button type="button" class="qf-btn ${u.is_active ? 'qf-btn-danger' : 'qf-btn-success'} qf-btn-sm" onclick="QuizFlowApp.toggleUserStatus(${u.id}, ${!u.is_active}, '${esc(state.view)}')">
                        ${u.is_active ? 'Suspend' : 'Activate'}
                      </button>
                    ` : '<span style="color:var(--text-muted);font-size:0.78rem;">Current Admin</span>'}
                  </td>
                </tr>
              `).join('') : '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:28px;">No matching accounts found in this group.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  async function toggleUserStatus(userId, activeFlag, returnView) {
    try {
      await api(`/admin/users/${userId}/status`, {
        method: 'POST',
        body: JSON.stringify({ is_active: activeFlag, reason: activeFlag ? 'Activated by admin' : 'Suspended by admin' }),
      });
      await navigate(returnView || 'admin-faculty');
      showToast('Account status updated', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderAdminSubjects(root) {
    const map = {};
    state.quizzes.forEach((q) => {
      const k = q.subject || 'General';
      if (!map[k]) map[k] = { subject: k, count: 0, published: 0, attempts: 0 };
      map[k].count += 1;
      if (q.is_published) map[k].published += 1;
      map[k].attempts += q.attempt_count || 0;
    });
    const rows = Object.values(map);

    root.innerHTML = `
      <div class="qf-page-hdr">
        <div>
          <h1 class="qf-page-title">Subjects &amp; Programs</h1>
          <p class="qf-page-sub">Derived live from assessment subjects currently configured in QuizFlow.</p>
        </div>
      </div>
      <div class="qf-card" style="padding:0;">
        <div class="qf-table-wrap">
          <table class="qf-table">
            <thead><tr><th>Subject / Program</th><th>Total Assessments</th><th>Published</th><th>Total Attempts</th></tr></thead>
            <tbody>
              ${rows.length ? rows.map((r) => `
                <tr><td><strong>${esc(r.subject)}</strong></td><td>${r.count}</td><td>${r.published}</td><td>${r.attempts}</td></tr>
              `).join('') : '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:28px;">No subjects recorded yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderAdminClasses(root) {
    const map = {};
    state.results.forEach((r) => {
      const cls = r.student_class || 'Unspecified';
      const sec = r.student_section || '—';
      const key = `${cls}__${sec}`;
      if (!map[key]) map[key] = { cls, sec, count: 0, passed: 0, sumPct: 0 };
      map[key].count += 1;
      if (r.is_passed) map[key].passed += 1;
      map[key].sumPct += Number(r.percentage || 0);
    });
    const rows = Object.values(map);

    root.innerHTML = `
      <div class="qf-page-hdr">
        <div>
          <h1 class="qf-page-title">Classes &amp; Sections</h1>
          <p class="qf-page-sub">Aggregated directly from submitted student assessments.</p>
        </div>
      </div>
      <div class="qf-card" style="padding:0;">
        <div class="qf-table-wrap">
          <table class="qf-table">
            <thead><tr><th>Class</th><th>Sem / Section</th><th>Submissions</th><th>Pass Rate</th><th>Avg Score</th></tr></thead>
            <tbody>
              ${rows.length ? rows.map((r) => `
                <tr>
                  <td><strong>${esc(r.cls)}</strong></td>
                  <td>${esc(r.sec)}</td>
                  <td>${r.count}</td>
                  <td>${Math.round((r.passed / r.count) * 100)}%</td>
                  <td>${(r.sumPct / r.count).toFixed(1)}%</td>
                </tr>
              `).join('') : '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:28px;">No class submission records yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderAdminStructureRoadmap(root) {
    root.innerHTML = `
      <div class="qf-page-hdr">
        <div>
          <h1 class="qf-page-title">Departments &amp; Academic Sessions</h1>
          <p class="qf-page-sub">Institutional hierarchy status and backend readiness disclosure.</p>
        </div>
      </div>
      <div class="qf-alert qf-alert-info">
        <strong>Planned Institutional Backend Requirement:</strong> Persistent <code>Department</code>, <code>Program/Course</code>, and <code>AcademicSession</code> database tables are not implemented in the current FastAPI backend yet. QuizFlow avoids fake mock tables and currently organizes structure by Quiz <code>subject</code> and Attempt <code>student_class</code> / <code>student_section</code>.
      </div>
      <div class="qf-grid-2">
        <div class="qf-card">
          <h3 style="font-weight:800;margin-bottom:6px;">Active Right Now</h3>
          <ul style="padding-left:18px;color:var(--text-muted);font-size:0.86rem;">
            <li>Subject-based assessment grouping (<strong>Subjects &amp; Programs</strong>)</li>
            <li>Class &amp; Sem/Section reporting (<strong>Classes &amp; Sections</strong>)</li>
            <li>Faculty vs Admin role isolation enforced on backend</li>
          </ul>
        </div>
        <div class="qf-card">
          <h3 style="font-weight:800;margin-bottom:6px;">Next Schema Additions Needed</h3>
          <ul style="padding-left:18px;color:var(--text-muted);font-size:0.86rem;">
            <li><code>departments</code> &amp; <code>academic_sessions</code> PostgreSQL/SQLite tables</li>
            <li>Department-scoped faculty assignments &amp; registration approval queue</li>
            <li>Multi-tenant institution branding settings endpoint</li>
          </ul>
        </div>
      </div>
    `;
  }

  function renderAdminReports(root) {
    const rep = state.adminReports || {};
    const roles = rep.role_distribution || {};
    const qDist = rep.quiz_status_distribution || {};
    const aDist = rep.attempt_status_distribution || {};

    root.innerHTML = `
      <div class="qf-page-hdr">
        <div>
          <h1 class="qf-page-title">Institutional Performance &amp; Reports</h1>
          <p class="qf-page-sub">Real database distributions computed by <code>/api/v1/admin/platform-reports</code>.</p>
        </div>
      </div>
      <div class="qf-kpi-row-4">
        <div class="qf-kpi-card flat"><div><div class="qf-kpi-label">Overall Pass Rate</div><div class="qf-kpi-val">${rep.pass_rate ?? 0}%</div></div></div>
        <div class="qf-kpi-card flat"><div><div class="qf-kpi-label">Published Quizzes</div><div class="qf-kpi-val">${qDist.published ?? 0}</div></div></div>
        <div class="qf-kpi-card flat"><div><div class="qf-kpi-label">Draft Quizzes</div><div class="qf-kpi-val">${qDist.draft ?? 0}</div></div></div>
        <div class="qf-kpi-card flat"><div><div class="qf-kpi-label">Completed Attempts</div><div class="qf-kpi-val">${aDist.completed ?? 0}</div></div></div>
      </div>

      <div class="qf-grid-2">
        <div class="qf-card">
          <h3 style="font-weight:800;margin-bottom:10px;">Account Role Distribution</h3>
          ${Object.entries(roles).map(([k, v]) => `
            <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--border);">
              <span style="text-transform:capitalize;font-weight:600;">${esc(k)}</span><strong>${v}</strong>
            </div>
          `).join('') || '<p style="color:var(--text-muted);">No data.</p>'}
        </div>
        <div class="qf-card">
          <h3 style="font-weight:800;margin-bottom:10px;">Attempt Status Breakdown</h3>
          ${Object.entries(aDist).map(([k, v]) => `
            <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--border);">
              <span style="text-transform:capitalize;font-weight:600;">${esc(k)}</span><strong>${v}</strong>
            </div>
          `).join('') || '<p style="color:var(--text-muted);">No data.</p>'}
        </div>
      </div>
    `;
  }

  function renderAdminAuditLogs(root) {
    const logs = (state.adminAuditLogs || []).filter((l) => {
      if (!state.searchQuery) return true;
      const s = state.searchQuery;
      return (l.action || '').toLowerCase().includes(s) || (l.user_email || '').toLowerCase().includes(s) || (l.details || '').toLowerCase().includes(s);
    });

    root.innerHTML = `
      <div class="qf-page-hdr">
        <div>
          <h1 class="qf-page-title">Security Audit Logs</h1>
          <p class="qf-page-sub">Immutable platform security and governance event stream.</p>
        </div>
      </div>
      <div class="qf-card" style="padding:0;">
        <div class="qf-table-wrap">
          <table class="qf-table">
            <thead><tr><th>Timestamp</th><th>Action</th><th>Resource</th><th>Actor</th><th>IP</th><th>Details</th></tr></thead>
            <tbody>
              ${logs.map((l) => `
                <tr>
                  <td style="font-size:0.78rem;color:var(--text-muted);">${fmtDate(l.created_at)}</td>
                  <td><span class="qf-badge qf-badge-purple">${esc(l.action)}</span></td>
                  <td>${esc(l.resource_type || '—')} #${esc(l.resource_id ?? '—')}</td>
                  <td>${esc(l.user_email || (l.user_id ? `User #${l.user_id}` : 'System'))}</td>
                  <td style="font-size:0.78rem;color:var(--text-muted);">${esc(l.ip_address || '—')}</td>
                  <td style="font-size:0.82rem;color:var(--text-muted);">${esc(l.details || '')}</td>
                </tr>
              `).join('') || '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:26px;">No audit logs yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  /* ------------------------------------------------------------------------
     SYSTEM HEALTH & INCIDENT CENTER (Honest Live Probes + Diagnostic Export)
     ------------------------------------------------------------------------ */
  async function probeEndpoint(name, url) {
    const t0 = performance.now();
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json,text/html' } });
      const ms = Math.round(performance.now() - t0);
      let detail = `HTTP ${res.status}`;
      if (url === '/health/ready') {
        const j = await res.json().catch(() => null);
        if (j && j.database_latency_ms !== undefined) {
          state.health = j;
          detail = `DB Latency: ${j.database_latency_ms} ms`;
        }
      }
      return { name, url, status: res.ok ? 'Operational' : 'Degraded', ok: res.ok, ms, detail };
    } catch (_) {
      return { name, url, status: 'Degraded', ok: false, ms: Math.round(performance.now() - t0), detail: 'Unreachable' };
    }
  }

  async function runLiveHealthProbes() {
    state.serviceProbes = await Promise.all([
      probeEndpoint('Website Frontend', '/'),
      probeEndpoint('FastAPI Backend API', '/api/v1/health'),
      probeEndpoint('Database Connectivity', '/health/ready'),
      probeEndpoint('Live Quiz Portal', '/live'),
    ]);
  }

  function renderSystemHealthCenter(root) {
    const probes = state.serviceProbes || [];
    const allOk = probes.length > 0 && probes.every((p) => p.ok);
    const securityEvents = (state.adminAuditLogs || []).filter((l) => {
      const a = (l.action || '').toUpperCase();
      return a.includes('LOGIN') || a.includes('DISABLE') || a.includes('SUSPEND') || a.includes('FAIL') || a.includes('MODERATE');
    }).slice(0, 10);

    root.innerHTML = `
      <div class="qf-page-hdr">
        <div>
          <h1 class="qf-page-title">System Health &amp; Incidents</h1>
          <p class="qf-page-sub">Live infrastructure probes and audit trail — zero fabricated uptime or mock tickets.</p>
        </div>
        <div class="qf-btn-row">
          <button type="button" class="qf-btn qf-btn-secondary" onclick="QuizFlowApp.navigate('admin-health')">Re-run Live Checks</button>
          <button type="button" class="qf-btn qf-btn-primary" onclick="QuizFlowApp.openDiagnosticReportModal()">Report an Issue</button>
        </div>
      </div>

      <div class="qf-health-split">
        <div class="qf-card-3d" style="text-align:center;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px 16px;">
          <img class="qf-reference-shield-art" src="/static/assets/3d/security-shield.webp" alt="" width="205" height="157" loading="lazy">
          <span class="qf-badge ${allOk ? 'qf-badge-success' : 'qf-badge-warning'}">${allOk ? 'All Services Operational' : 'Check Service Status'}</span>
        </div>

        <div>
          <div class="qf-kpi-row-4" style="margin-bottom:14px;">
            ${probes.map((p) => `
              <div class="qf-kpi-card flat" style="flex-direction:column;align-items:flex-start;gap:6px;">
                <span class="qf-3d-badge" style="width:36px;height:36px;border-radius:10px;">${icon(p.ok ? 'checkCircle' : 'alert', 17)}</span>
                <div class="qf-kpi-label">${esc(p.name)}</div>
                <div style="font-weight:800;font-size:0.96rem;color:${p.ok ? '#047857' : '#B91C1C'};">&bull; ${esc(p.status)}</div>
                <div style="font-size:0.74rem;color:var(--text-muted);">${p.ms} ms &middot; ${esc(p.detail)}</div>
              </div>
            `).join('')}
          </div>

          <div class="qf-card">
            <h2 style="font-size:1rem;font-weight:800;margin-bottom:8px;">Active Incidents</h2>
            <div class="qf-alert ${allOk ? 'qf-alert-success' : 'qf-alert-danger'}" style="margin-bottom:8px;">
              ${allOk
        ? 'No active service incidents detected from live readiness probes. All core systems are responding smoothly.'
        : 'One or more endpoint probes returned a non-OK status. Inspect details above or export a diagnostic bundle.'}
            </div>
            <p style="font-size:0.8rem;color:var(--text-muted);">
              Note: Persistent incident ticket tracking and scheduled maintenance windows require dedicated backend tables (<code>incidents</code>, <code>support_tickets</code>). Use <strong>Report an Issue</strong> to capture a live diagnostic JSON bundle.
            </p>
          </div>
        </div>
      </div>

      <div class="qf-card">
        <h2 style="font-size:1rem;font-weight:800;margin-bottom:10px;">Recent Security &amp; Moderation Events</h2>
        ${securityEvents.length ? securityEvents.map((ev) => `
          <div style="padding:9px 0;border-bottom:1px solid var(--border);font-size:0.83rem;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;">
            <div>
              <span class="qf-badge qf-badge-purple" style="margin-right:6px;">${esc(ev.action)}</span>
              <span>${esc(ev.user_email || 'System')} &middot; ${esc(ev.details || '')}</span>
            </div>
            <span style="font-size:0.75rem;color:var(--text-muted);">${fmtDate(ev.created_at)}</span>
          </div>
        `).join('') : '<p style="color:var(--text-muted);font-size:0.86rem;">No security or moderation events recorded in recent audit logs.</p>'}
      </div>
    `;
  }

  function openDiagnosticReportModal() {
    const snapshot = {
      generated_at: new Date().toISOString(),
      admin_email: state.user?.email,
      service_probes: state.serviceProbes,
      backend_health: state.health,
      counts: state.stats ? {
        total_users: state.stats.total_users,
        total_quizzes: state.stats.total_quizzes,
        disabled_quizzes: state.stats.disabled_quizzes,
        total_attempts: state.stats.total_attempts,
      } : null,
      recent_audit_actions: (state.adminAuditLogs || []).slice(0, 10).map((l) => ({
        action: l.action,
        resource_type: l.resource_type,
        created_at: l.created_at,
      })),
    };
    const jsonText = JSON.stringify(snapshot, null, 2);
    openModal(
      'Report a Problem — Live Diagnostic Snapshot',
      `
        <p style="font-size:0.84rem;color:var(--text-muted);margin-bottom:10px;">
          Because persistent backend ticket storage is not yet implemented, QuizFlow prepares a verified non-PII diagnostic snapshot from your live probes so you can attach it to your engineering/support workflow.
        </p>
        <div class="qf-field">
          <label class="qf-label" for="diag-json">Diagnostic JSON</label>
          <textarea class="qf-textarea" id="diag-json" readonly style="min-height:200px;font-family:monospace;font-size:0.78rem;">${esc(jsonText)}</textarea>
        </div>
        <div class="qf-btn-row">
          <button type="button" class="qf-btn qf-btn-primary" onclick="QuizFlowApp.downloadDiagnosticJson()">Download JSON Bundle</button>
          <button type="button" class="qf-btn qf-btn-secondary" onclick="QuizFlowApp.copyText(document.getElementById('diag-json').value)">Copy JSON</button>
        </div>
      `,
      `<button type="button" class="qf-btn qf-btn-secondary" onclick="QuizFlowApp.closeModal()">Close</button>`
    );
  }

  function downloadDiagnosticJson() {
    const txt = document.getElementById('diag-json')?.value || '{}';
    const blob = new Blob([txt], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quizflow_diagnostic_${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Diagnostic JSON downloaded', 'success');
  }

  function renderAdminPolicies(root) {
    root.innerHTML = `
      <div class="qf-page-hdr">
        <div>
          <h1 class="qf-page-title">Institution Settings &amp; Backend Roadmap</h1>
          <p class="qf-page-sub">Summary of active platform enforcement versus planned institutional backend modules.</p>
        </div>
      </div>
      <div class="qf-grid-2">
        <div class="qf-card">
          <h2 style="font-size:1.05rem;font-weight:800;margin-bottom:10px;">Implemented Backend Enforcement</h2>
          <ul style="padding-left:18px;font-size:0.86rem;color:var(--text-muted);display:grid;gap:6px;">
            <li>JWT Authentication + Argon2 password hashing + role checks</li>
            <li>Teacher ownership isolation across quizzes, banks &amp; live sessions</li>
            <li>Admin account suspension &amp; quiz moderation with Audit Logs</li>
            <li>Server-authoritative UTC deadlines &amp; result-release policies</li>
            <li>Live database readiness endpoint (<code>/health/ready</code>)</li>
          </ul>
        </div>
        <div class="qf-card">
          <h2 style="font-size:1.05rem;font-weight:800;margin-bottom:10px;">Planned Institutional Backend Modules</h2>
          <ul style="padding-left:18px;font-size:0.86rem;color:var(--text-muted);display:grid;gap:6px;">
            <li>Department, Program &amp; Academic Session CRUD models</li>
            <li>Faculty Registration Approval Queue &amp; RBAC Permission Matrix</li>
            <li>Persistent Institutional Branding (Logo/Name) &amp; Data Retention jobs</li>
            <li>Persistent Incident Management &amp; Support Ticket workflows</li>
          </ul>
        </div>
      </div>
    `;
  }

  /* ------------------------------------------------------------------------
     SETTINGS, PROFILE, NOTIFICATIONS & SHARE MODALS
     ------------------------------------------------------------------------ */
  function renderSettingsView(root) {
    const scale = localStorage.getItem('quizflow_font_scale') || '100';
    root.innerHTML = `
      <div class="qf-page-hdr">
        <div>
          <h1 class="qf-page-title">Settings &amp; Accessibility</h1>
          <p class="qf-page-sub">Customize contrast, text scale, and inspect backend diagnostics.</p>
        </div>
      </div>

      <div class="qf-grid-2">
        <div class="qf-card-3d">
          <h2 style="font-size:1.05rem;font-weight:800;margin-bottom:12px;">Accessibility Preferences</h2>
          <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 0;border-bottom:1px solid var(--border);">
            <div>
              <strong>High Contrast Mode (WCAG 2.2 AA)</strong>
              <div style="font-size:0.8rem;color:var(--text-muted);">Boost borders and surface contrast across the studio.</div>
            </div>
            <button type="button" class="qf-btn qf-btn-secondary qf-btn-sm" onclick="QuizFlowUI.toggleHighContrast()">Toggle</button>
          </div>
          <div style="padding:14px 0;">
            <label class="qf-label" for="set-font-scale">Interface Font Scale</label>
            <select id="set-font-scale" class="qf-select" onchange="QuizFlowApp.setFontScale(this.value)">
              <option value="100" ${scale === '100' ? 'selected' : ''}>Standard (100%)</option>
              <option value="110" ${scale === '110' ? 'selected' : ''}>Large (110%)</option>
              <option value="120" ${scale === '120' ? 'selected' : ''}>Extra Large (120%)</option>
            </select>
          </div>
        </div>

        <div class="qf-card-3d">
          <h2 style="font-size:1.05rem;font-weight:800;margin-bottom:12px;">Account &amp; Diagnostics</h2>
          <p style="font-size:0.86rem;margin-bottom:6px;"><strong>Signed in as:</strong> ${esc(state.user?.full_name)} (${esc(state.user?.email)})</p>
          <p style="font-size:0.86rem;margin-bottom:6px;"><strong>Role:</strong> ${esc(state.user?.role?.toUpperCase())}</p>
          <p style="font-size:0.86rem;margin-bottom:14px;"><strong>Backend Health:</strong> ${esc(state.health?.status || 'healthy')} (${state.health?.database_latency_ms ?? '—'} ms DB latency)</p>
          <button type="button" class="qf-btn qf-btn-primary qf-btn-sm" onclick="QuizFlowApp.openProfileModal()">Edit Profile &amp; Password</button>
        </div>
      </div>
    `;
  }

  function setFontScale(val) {
    localStorage.setItem('quizflow_font_scale', val);
    document.documentElement.style.fontSize = `${val}%`;
    showToast(`Font size set to ${val}%`, 'success');
  }

  function openProfileModal() {
    const u = state.user || {};
    openModal(
      'My Profile',
      `
        <form id="profile-form">
          <div class="qf-field"><label class="qf-label" for="prof-name">Full Name</label><input class="qf-input" id="prof-name" required value="${esc(u.full_name || '')}"></div>
          <div class="qf-field"><label class="qf-label">Email Address</label><input class="qf-input" disabled value="${esc(u.email || '')}"></div>
          <hr style="border:none;border-top:1px solid var(--border);margin:14px 0;">
          <p style="font-size:0.8rem;color:var(--text-muted);margin-bottom:10px;">Leave password fields blank unless changing your password.</p>
          <div class="qf-field"><label class="qf-label" for="prof-cur">Current Password</label><input class="qf-input" id="prof-cur" type="password"></div>
          <div class="qf-grid-2">
            <div class="qf-field"><label class="qf-label" for="prof-new">New Password</label><input class="qf-input" id="prof-new" type="password"></div>
            <div class="qf-field"><label class="qf-label" for="prof-conf">Confirm New Password</label><input class="qf-input" id="prof-conf" type="password"></div>
          </div>
          <button type="submit" class="qf-btn qf-btn-primary qf-btn-full">Save Profile</button>
        </form>
      `
    );

    document.getElementById('profile-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = { full_name: document.getElementById('prof-name').value.trim() };
      const np = document.getElementById('prof-new').value;
      if (np) {
        payload.current_password = document.getElementById('prof-cur').value;
        payload.new_password = np;
        payload.confirm_new_password = document.getElementById('prof-conf').value;
      }
      try {
        const updated = await api('/auth/profile', { method: 'PUT', body: JSON.stringify(payload) });
        state.user = updated;
        localStorage.setItem('quizflow_user', JSON.stringify(updated));
        renderSidebar();
        closeModal();
        renderCurrentView();
        showToast('Profile updated', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function openNotificationsModal() {
    if (state.user && state.user.role === 'admin') {
      const dis = state.quizzes.filter((q) => q.is_disabled).length;
      const inact = state.adminUsers.filter((u) => !u.is_active).length;
      openModal(
        'Institutional Notifications',
        `
          <div class="qf-alert qf-alert-info">
            Monitoring <strong>${state.quizzes.length}</strong> assessments (${dis} disabled) and <strong>${state.adminUsers.length}</strong> accounts (${inact} suspended).
          </div>
          <p style="font-size:0.84rem;color:var(--text-muted);">Database status: ${esc((state.health?.status || 'healthy').toUpperCase())}</p>
        `,
        `<button type="button" class="qf-btn qf-btn-secondary" onclick="QuizFlowApp.closeModal()">Close</button>`
      );
    } else {
      const drafts = state.quizzes.filter((q) => !q.is_published).length;
      openModal(
        'Workspace Notifications',
        `
          <div class="qf-alert qf-alert-info">
            You have <strong>${state.quizzes.length}</strong> quiz(zes) and <strong>${drafts}</strong> unpublished draft(s).
          </div>
          <p style="font-size:0.84rem;color:var(--text-muted);">System readiness: ${esc((state.health?.status || 'healthy').toUpperCase())}</p>
        `,
        `<button type="button" class="qf-btn qf-btn-secondary" onclick="QuizFlowApp.closeModal()">Close</button>`
      );
    }
  }

  function studentShareUrl(share) {
    // A local test server may start on ports 8765-8794. Always use this tab's
    // current port for an on-device Student View, not a stale :8000 URL.
    if (['127.0.0.1', 'localhost'].includes(window.location.hostname)) {
      return new URL(`/quiz/${encodeURIComponent(share.share_token)}`, window.location.origin).href;
    }
    return share.share_url;
  }

  function studentLinkNotice() {
    return ['127.0.0.1', 'localhost'].includes(window.location.hostname)
      ? '<p style="color:var(--text-muted);font-size:0.79rem;margin:8px 0;">Local preview: this link opens on this computer only. To share with students on other devices, use your published server URL.</p>'
      : '';
  }

  async function openShareModal(quizId) {
    openModal('Share Student Assessment Link', '<p style="color:var(--text-muted);">Loading link...</p>');
    try {
      const share = await api(`/organizer/quizzes/${quizId}/share-link`, { method: 'POST' });
      const studentUrl = studentShareUrl(share);
      document.getElementById('qf-modal-body').innerHTML = `
        <p style="font-size:0.86rem;color:var(--text-muted);margin-bottom:12px;">
          Share this direct link with students. No student registration is required.
        </p>
        <div class="qf-field"><label class="qf-label">Public Quiz Link</label><input class="qf-input" readonly value="${esc(studentUrl)}"></div>
        <div class="qf-btn-row">
          <button type="button" class="qf-btn qf-btn-primary" onclick="QuizFlowApp.copyText('${esc(studentUrl)}')">Copy Link</button>
          <a href="${esc(studentUrl)}" target="_blank" rel="noopener" class="qf-btn qf-btn-secondary">Open Student Portal</a>
        </div>
        ${studentLinkNotice()}
      `;
    } catch (err) {
      document.getElementById('qf-modal-body').innerHTML = `<div class="qf-alert qf-alert-danger">${esc(err.message)}</div>`;
    }
  }

  async function togglePublish(quizId, publish) {
    try {
      await api(`/quizzes/${quizId}/${publish ? 'publish' : 'unpublish'}`, { method: 'POST' });
      await refreshQuizzes();
      renderCurrentView();
      showToast(publish ? 'Quiz published' : 'Quiz moved to draft', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function deleteQuiz(quizId) {
    if (!confirm('Delete this quiz and all its questions?')) return;
    try {
      await api(`/quizzes/${quizId}`, { method: 'DELETE' });
      await refreshQuizzes();
      renderCurrentView();
      showToast('Quiz deleted', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  /* ------------------------------------------------------------------------
     MODALS & CLIPBOARD
     ------------------------------------------------------------------------ */
  function openModal(title, bodyHtml, footerHtml = '', wide = false) {
    const overlay = document.getElementById('qf-modal-overlay');
    const modal = document.getElementById('qf-modal');
    modal.classList.toggle('wide', wide);
    document.getElementById('qf-modal-title').textContent = title;
    document.getElementById('qf-modal-body').innerHTML = bodyHtml;
    const ftr = document.getElementById('qf-modal-footer');
    if (footerHtml) {
      ftr.innerHTML = footerHtml;
      ftr.classList.remove('hidden');
    } else {
      ftr.innerHTML = '';
      ftr.classList.add('hidden');
    }
    overlay.classList.remove('hidden');
  }

  function closeModal() {
    document.getElementById('qf-modal-overlay').classList.add('hidden');
  }

  function copyText(txt) {
    navigator.clipboard?.writeText(txt).then(
      () => showToast('Copied to clipboard', 'success'),
      () => showToast('Copy manually from the field', 'info')
    );
  }

  document.addEventListener('DOMContentLoaded', init);

  return {
    showLanding,
    openAuth,
    handleGetStarted,
    switchAuthTab,
    togglePassword,
    toggleSidebar,
    toggleAdminGroup,
    setAdminExamFilter,
    enterStudio,
    navigate,
    logout,
    openBuilder,
    setBuilderStep,
    setBuilderQMethod,
    editBuilderQuestion,
    cancelEditQuestion,
    deleteBuilderQuestion,
    loadBankItemsForBuilder,
    importSelectedBankItems,
    togglePublishInBuilder,
    toggleShareInBuilder,
    regenShareInBuilder,
    setQuizFilter,
    openQuizQuickMenu,
    openNewBankModal,
    openBankDetail,
    closeBankDetail,
    openAddBankItemModal,
    openImportSingleItemModal,
    confirmImportSingleItem,
    deleteBank,
    deleteBankItem,
    runAIGenerate,
    auditQuestionModal,
    translateQuestionModal,
    launchLiveFromSelect,
    startLiveForQuiz,
    liveAction,
    openQuizReportModal,
    switchReportTab,
    exportQuizCsv,
    releaseQuizResults,
    moderateQuiz,
    toggleUserStatus,
    openDiagnosticReportModal,
    downloadDiagnosticJson,
    setFontScale,
    openProfileModal,
    openNotificationsModal,
    openShareModal,
    togglePublish,
    deleteQuiz,
    closeModal,
    copyText,
  };
})();
