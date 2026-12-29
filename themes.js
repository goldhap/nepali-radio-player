/* Restore the chosen skin before styles load. Theme changes never reload the
   page or replace player elements, so the radio and saved stations keep state. */
(() => {
  'use strict';

  const STORAGE_KEY = 'moklav-theme';
  const THEMES = {
    atlas: {
      name: 'Himal Atlas', scheme: 'dark', color: '#12272b',
      kicker: 'Nepali Radio', tagline: 'Himal Atlas.',
      receiver: 'INTERNET RADIO RECEIVER', footer: 'NEPALI RADIO'
    },
    patrika: {
      name: 'Patrika', scheme: 'light', color: '#f5efe1',
      kicker: 'Nepali Radio', tagline: 'Patrika.',
      receiver: 'INTERNET RADIO RECEIVER', footer: 'NEPALI RADIO'
    },
    vinyl: {
      name: 'Valley Vinyl', scheme: 'dark', color: '#241b2a',
      kicker: 'Nepali Radio', tagline: 'Valley Vinyl.',
      receiver: 'INTERNET RADIO RECEIVER', footer: 'NEPALI RADIO'
    },
    dhaka: {
      name: 'Dhaka Loom', scheme: 'dark', color: '#31212b',
      kicker: 'Nepali Radio', tagline: 'Dhaka Loom.',
      receiver: 'INTERNET RADIO RECEIVER', footer: 'NEPALI RADIO'
    },
    ticket: {
      name: 'Sajha Ticket', scheme: 'light', color: '#e2ede6',
      kicker: 'Nepali Radio', tagline: 'Sajha Ticket.',
      receiver: 'INTERNET RADIO RECEIVER', footer: 'NEPALI RADIO'
    },
    sakura: {
      name: 'Sakura Fuji', scheme: 'dark', color: '#101426',
      kicker: 'Japan Radio · 日本', tagline: 'Sakura Fuji.',
      receiver: 'TOKYO NIGHT RECEIVER', footer: 'SAKURA FUJI · 桜'
    }
  };
  const isTheme = key => Object.prototype.hasOwnProperty.call(THEMES, key);

  const legacyThemes = { retro: 'atlas', studio: 'patrika', midnight: 'vinyl', aurora: 'dhaka', pop: 'ticket' };
  function resolveTheme(key) {
    return isTheme(key) ? key : Object.prototype.hasOwnProperty.call(legacyThemes, key) ? legacyThemes[key] : null;
  }

  function readPreference() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return resolveTheme(saved);
    } catch (_) {
      return null;
    }
  }

  function readPreviewTheme() {
    try {
      const requested = new URLSearchParams(location.search).get('theme');
      return resolveTheme(requested);
    } catch (_) {
      return null;
    }
  }

  let currentTheme = readPreviewTheme() || readPreference() || 'atlas';

  function applyDocumentTheme(key) {
    if (!isTheme(key)) return;
    currentTheme = key;
    const theme = THEMES[key];
    document.documentElement.dataset.theme = key;
    document.documentElement.style.colorScheme = theme.scheme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme.color;
  }
  applyDocumentTheme(currentTheme);

  document.addEventListener('DOMContentLoaded', () => {
    const dialog = document.getElementById('themeDialog');
    const closeButton = document.getElementById('themeClose');
    const openers = Array.from(document.querySelectorAll('[data-open-themes]'));
    const choices = Array.from(document.querySelectorAll('button[data-theme-choice]'));
    const status = document.getElementById('themeStatus');
    let lastOpener = null;

    function renderTheme() {
      const theme = THEMES[currentTheme];
      const text = {
        themeCurrentName: theme.name,
        themeKicker: theme.kicker,
        themeReceiverLabel: theme.receiver,
        themeFooter: theme.footer
      };
      Object.entries(text).forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (element) element.textContent = value;
      });
      const tagline = document.getElementById('themeTagline');
      if (tagline) {
        const split = theme.tagline.lastIndexOf(' ') + 1;
        const emphasis = document.createElement('span');
        emphasis.textContent = theme.tagline.slice(split);
        tagline.replaceChildren(document.createTextNode(theme.tagline.slice(0, split)), emphasis);
      }
      choices.forEach(button => {
        const selected = button.dataset.themeChoice === currentTheme;
        button.setAttribute('aria-pressed', String(selected));
        const check = button.querySelector('.theme-option-check');
        if (check) {
          check.textContent = selected ? '✓' : '';
          check.hidden = !selected;
          check.setAttribute('aria-hidden', 'true');
        }
      });
    }

    function announce(message) {
      if (!status) return;
      status.setAttribute('role', 'status');
      status.setAttribute('aria-live', 'polite');
      status.setAttribute('aria-atomic', 'true');
      status.textContent = message;
    }

    choices.forEach(button => {
      button.addEventListener('click', event => {
        event.stopPropagation();
        const key = button.dataset.themeChoice;
        if (!isTheme(key)) return;
        autoSakura = false;
        applyDocumentTheme(key);
        renderTheme();
        let saved = false;
        try {
          localStorage.setItem(STORAGE_KEY, key);
          saved = true;
        } catch (_) { /* The selected theme still works for this visit. */ }

        // An explicit choice ends a URL-only preview. Preserve station links
        // and every unrelated query parameter, with no navigation or reload.
        try {
          const url = new URL(location.href);
          if (url.searchParams.has('theme')) {
            url.searchParams.delete('theme');
            history.replaceState(history.state, '', url.href);
          }
        } catch (_) { /* Restricted history does not block theme selection. */ }
        announce(THEMES[key].name + (saved ? ' selected.' : ' selected for this visit.'));
      });
    });

    function setExpanded(open) {
      openers.forEach(button => button.setAttribute('aria-expanded', String(open)));
    }

    function closeDialog() {
      if (dialog && dialog.open) dialog.close();
    }

    openers.forEach(button => {
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-controls', 'themeDialog');
      button.setAttribute('aria-expanded', 'false');
      button.addEventListener('click', event => {
        event.stopPropagation();
        if (!dialog || dialog.open || typeof dialog.showModal !== 'function') return;
        lastOpener = button;
        dialog.showModal();
        document.body.classList.add('theme-open');
        setExpanded(true);
        const selected = choices.find(choice => choice.dataset.themeChoice === currentTheme);
        if (selected) selected.focus({ preventScroll: true });
        else if (closeButton) closeButton.focus({ preventScroll: true });
      });
    });
    if (closeButton) closeButton.addEventListener('click', closeDialog);

    if (dialog) {
      // Let native controls handle their keys without reaching radio shortcuts
      // or the underlying Now Playing sheet's keyboard handler.
      dialog.addEventListener('keydown', event => event.stopPropagation());
      dialog.addEventListener('cancel', event => {
        event.preventDefault();
        closeDialog();
      });
      dialog.addEventListener('click', event => {
        event.stopPropagation();
        if (event.target !== dialog) return;
        const bounds = dialog.getBoundingClientRect();
        const outside = event.clientX < bounds.left || event.clientX > bounds.right
          || event.clientY < bounds.top || event.clientY > bounds.bottom;
        if (outside) closeDialog();
      });
      dialog.addEventListener('close', () => {
        document.body.classList.remove('theme-open');
        setExpanded(false);
        if (lastOpener && lastOpener.isConnected) lastOpener.focus({ preventScroll: true });
        lastOpener = null;
      });
    }

    renderTheme();
    announce(THEMES[currentTheme].name + ' is active.');

    /* Sakura Fuji auto-theme: JP filter or a JP station brings the
       Japanese theme; going back to All / a Nepali station restores the
       previous theme. A manual picker choice is never overridden until
       the next JP trigger. Playback code is untouched. */
    var autoSakura = false;
    var themeBeforeSakura = null;
    function setSakura(on) {
      if (on) {
        if (currentTheme === 'sakura') return;
        themeBeforeSakura = currentTheme;
        autoSakura = true;
        applyDocumentTheme('sakura');
        renderTheme();
        announce('Sakura Fuji is active for Japan stations.');
      } else if (autoSakura && currentTheme === 'sakura') {
        autoSakura = false;
        applyDocumentTheme(themeBeforeSakura && isTheme(themeBeforeSakura) ? themeBeforeSakura : 'atlas');
        renderTheme();
      }
    }
    const provinceFilter = document.getElementById('provinceFilter');
    function syncFromFilter() {
      if (provinceFilter) setSakura(provinceFilter.value === 'JP');
    }
    ['jpQuickBtn', 'allQuickBtn'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', () => setTimeout(syncFromFilter, 0));
    });
    if (provinceFilter) {
      provinceFilter.addEventListener('change', () => setTimeout(syncFromFilter, 0));
      provinceFilter.addEventListener('input', () => setTimeout(syncFromFilter, 0));
    }
    document.addEventListener('click', event => {
      const select = event.target.closest && event.target.closest('.station-select');
      if (!select) return;
      const loc = select.querySelector('.loc-text');
      setSakura(!!loc && loc.textContent.trim() === 'Japan');
    });
  });
})();
