/* ==========================================================================
   QuizFlow 2.0 — Brand Assets, Dimensional SVG Artwork & UI Helpers
   ========================================================================== */

window.QuizFlowUI = (() => {
  const API_BASE = '/api/v1';

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[m]));
  }

  function fmtDate(val) {
    if (!val) return '—';
    const s = String(val).replace('T', ' ');
    return s.includes('.') ? s.split('.')[0] : s.slice(0, 16);
  }

  function logoSvg(size = 28, light = false) {
    const c1 = light ? '#73EEE6' : '#08AAB3';
    const c2 = light ? '#D0FFFC' : '#0B587B';
    return `
      <svg width="${size}" height="${size}" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path d="M18 11.5C15.5 8.5 10.5 7 5 7.5V25.5C10.5 25 15.2 26.5 18 29.5V11.5Z" fill="${c1}"/>
        <path d="M18 11.5C20.5 8.5 25.5 7 31 7.5V25.5C25.5 25 20.8 26.5 18 29.5V11.5Z" fill="${c2}"/>
        <path d="M18 11.5C16.2 9.4 13.4 8 10 7.7V25.2C13.3 25.6 16.1 27 18 29.5C19.9 27 22.7 25.6 26 25.2V7.7C22.6 8 19.8 9.4 18 11.5Z" fill="#FFFFFF" opacity="0.24"/>
      </svg>
    `;
  }

  function campusIllustrationSvg() {
    return `
      <svg viewBox="0 0 240 120" width="215" height="106" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="instWall" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#FFFFFF"/>
            <stop offset="100%" stop-color="#DCEFF4"/>
          </linearGradient>
          <linearGradient id="instRoof" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#14B8A6"/>
            <stop offset="100%" stop-color="#087B94"/>
          </linearGradient>
        </defs>
        <ellipse cx="122" cy="108" rx="92" ry="9" fill="#E0F1F4"/>
        <!-- Side Wings -->
        <rect x="28" y="54" width="50" height="52" rx="6" fill="url(#instWall)" stroke="#CADFE6"/>
        <rect x="162" y="54" width="50" height="52" rx="6" fill="url(#instWall)" stroke="#CADFE6"/>
        <rect x="38" y="64" width="10" height="12" rx="2" fill="#81D4DC"/>
        <rect x="56" y="64" width="10" height="12" rx="2" fill="#81D4DC"/>
        <rect x="174" y="64" width="10" height="12" rx="2" fill="#81D4DC"/>
        <rect x="192" y="64" width="10" height="12" rx="2" fill="#81D4DC"/>
        <!-- Main Center Hall -->
        <rect x="68" y="38" width="104" height="68" rx="8" fill="#FFFFFF" stroke="#CADFE6"/>
        <polygon points="120,16 62,40 178,40" fill="url(#instRoof)"/>
        <circle cx="120" cy="30" r="5" fill="#E5F5F8"/>
        <rect x="82" y="48" width="12" height="44" rx="4" fill="#EFEBFF"/>
        <rect x="102" y="48" width="12" height="44" rx="4" fill="#EFEBFF"/>
        <rect x="126" y="48" width="12" height="44" rx="4" fill="#EFEBFF"/>
        <rect x="146" y="48" width="12" height="44" rx="4" fill="#EFEBFF"/>
        <rect x="109" y="76" width="22" height="30" rx="11" fill="#0BA9A4"/>
      </svg>
    `;
  }

  function clipboardArtSvg() {
    return `
      <svg viewBox="0 0 110 124" width="96" height="108" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="cbGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#9A89FF"/>
            <stop offset="100%" stop-color="#5B4AE0"/>
          </linearGradient>
        </defs>
        <ellipse cx="55" cy="116" rx="34" ry="5" fill="#DFD9FA"/>
        <rect x="14" y="16" width="82" height="96" rx="16" fill="url(#cbGrad)"/>
        <rect x="22" y="26" width="66" height="78" rx="10" fill="#FFFFFF"/>
        <rect x="38" y="8" width="34" height="14" rx="7" fill="#3B2FA8"/>
        <circle cx="35" cy="46" r="6" fill="#E5F5F8" stroke="#0BA9A4" stroke-width="2"/>
        <path d="M32 46l2 2 4-4" stroke="#0BA9A4" stroke-width="1.8" stroke-linecap="round"/>
        <rect x="47" y="43" width="30" height="6" rx="3" fill="#CFC8F4"/>
        <circle cx="35" cy="66" r="6" fill="#E5F5F8" stroke="#0BA9A4" stroke-width="2"/>
        <path d="M32 66l2 2 4-4" stroke="#0BA9A4" stroke-width="1.8" stroke-linecap="round"/>
        <rect x="47" y="63" width="26" height="6" rx="3" fill="#CFC8F4"/>
        <circle cx="35" cy="86" r="6" fill="#0BA9A4"/>
        <path d="M32 86l2 2 4-4" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/>
        <rect x="47" y="83" width="30" height="6" rx="3" fill="#12283A" opacity="0.72"/>
      </svg>
    `;
  }

  function trophyIconSvg(size = 54) {
    return `
      <svg viewBox="0 0 64 64" width="${size}" height="${size}" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="gold3D" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#FFE57F"/>
            <stop offset="50%" stop-color="#FBBF24"/>
            <stop offset="100%" stop-color="#D97706"/>
          </linearGradient>
        </defs>
        <path d="M18 14h28v16c0 9-6.2 15-14 15s-14-6-14-15V14z" fill="url(#gold3D)"/>
        <path d="M18 18h-7c0 9 3 13 7 14M46 18h7c0 9-3 13-7 14" stroke="#FCD34D" stroke-width="3.5" stroke-linecap="round"/>
        <rect x="28" y="44" width="8" height="8" rx="2" fill="#F59E0B"/>
        <rect x="20" y="51" width="24" height="6" rx="3" fill="url(#gold3D)"/>
      </svg>
    `;
  }

  function ascendingBarsArtSvg() {
    return `
      <svg viewBox="0 0 150 94" width="136" height="84" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="barP1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#A594FF"/><stop offset="100%" stop-color="#0BA9A4"/></linearGradient>
          <linearGradient id="barP2" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#FBBF24"/><stop offset="100%" stop-color="#EA580C"/></linearGradient>
        </defs>
        <ellipse cx="75" cy="84" rx="64" ry="7" fill="#E0F1F4"/>
        <rect x="18" y="54" width="20" height="28" rx="6" fill="url(#barP1)" opacity="0.55"/>
        <rect x="46" y="42" width="20" height="40" rx="6" fill="url(#barP1)" opacity="0.72"/>
        <rect x="74" y="28" width="20" height="54" rx="6" fill="url(#barP1)" opacity="0.88"/>
        <rect x="102" y="14" width="22" height="68" rx="6" fill="url(#barP2)"/>
        <path d="M22 46 L56 32 L84 20 L118 8" stroke="#0BA9A4" stroke-width="2.5" stroke-linecap="round" opacity="0.55"/>
      </svg>
    `;
  }

  function shieldHealthSvg() {
    return `
      <svg viewBox="0 0 140 150" width="122" height="130" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="shBg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#8B78FF"/><stop offset="100%" stop-color="#4A3BC9"/></linearGradient>
          <linearGradient id="shCheck" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#6EE7B7"/><stop offset="100%" stop-color="#059669"/></linearGradient>
        </defs>
        <ellipse cx="70" cy="138" rx="46" ry="7" fill="#DFD9FA"/>
        <path d="M70 14 L120 34 V74 C120 104 96 124 70 134 C44 124 20 104 20 74 V34 Z" fill="url(#shBg)"/>
        <path d="M70 24 L110 40 V73 C110 97 91 114 70 123 C49 114 30 97 30 73 V40 Z" fill="#FFFFFF" opacity="0.16"/>
        <circle cx="70" cy="74" r="24" fill="url(#shCheck)"/>
        <path d="M59 74 L67 82 L83 65" stroke="#FFFFFF" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    `;
  }

  function targetSetupSvg() {
    return `
      <svg viewBox="0 0 72 72" width="58" height="58" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <circle cx="36" cy="36" r="26" fill="#DEF4F8" stroke="#0BA9A4" stroke-width="4"/>
        <circle cx="36" cy="36" r="16" fill="#FFFFFF" stroke="#14B8A6" stroke-width="4"/>
        <circle cx="36" cy="36" r="6" fill="#0BA9A4"/>
        <path d="M56 14 L38 32" stroke="#071B2E" stroke-width="3" stroke-linecap="round"/>
      </svg>
    `;
  }

  const ICONS = {
    dashboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></svg>',
    quizzes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
    bank: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>',
    ai: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z"/><path d="M5 19l1 2 2 1-2 1-1 2-1-2-2-1 2-1 1-2z"/></svg>',
    live: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14"/></svg>',
    results: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    profile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
    logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
    building: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/><path d="M9 9v.01"/><path d="M9 12v.01"/><path d="M9 15v.01"/></svg>',
    activity: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>',
    alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    checkCircle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    chevronDown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>',
  };

  function icon(name, size = 18) {
    const svg = ICONS[name] || ICONS.doc;
    return svg.replace('<svg ', `<svg width="${size}" height="${size}" `);
  }

  function showToast(msg, type = 'info') {
    let stack = document.getElementById('qf-toast-stack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'qf-toast-stack';
      stack.className = 'qf-toast-stack';
      stack.setAttribute('aria-live', 'polite');
      document.body.appendChild(stack);
    }
    const el = document.createElement('div');
    el.className = `qf-toast ${type}`;
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 3600);
  }

  function toggleHighContrast() {
    const enabled = document.body.classList.toggle('high-contrast');
    localStorage.setItem('quizflow_hc', enabled ? '1' : '0');
    showToast(enabled ? 'High contrast enabled (WCAG 2.2 AA)' : 'Standard contrast restored');
  }

  return {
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
    toggleHighContrast,
  };
})();
