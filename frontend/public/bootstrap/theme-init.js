// Apply persisted appearance preferences before first paint without inline script execution.
(function () {
  try {
    var THEMES = ['light', 'dark', 'system', 'midnight', 'emerald', 'purple', 'neutral'];
    var storedTheme = localStorage.getItem('ksrce_theme_mode');
    var theme = THEMES.indexOf(storedTheme) >= 0 ? storedTheme : 'system';
    var prefersDark =
      window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    var resolved = theme === 'system' ? (prefersDark ? 'dark' : 'light') : theme;
    var mode = resolved === 'light' ? 'light' : 'dark';

    var density = localStorage.getItem('ksrce_density_mode');
    density = density === 'compact' ? 'compact' : 'comfortable';

    var fontSize = localStorage.getItem('ksrce_font_size');
    fontSize = ['normal', 'medium', 'large'].indexOf(fontSize) >= 0 ? fontSize : 'normal';

    var reduceAnimations = localStorage.getItem('ksrce_reduce_animations') === 'true';

    var root = document.documentElement;
    root.setAttribute('data-theme', resolved);
    root.setAttribute('data-theme-mode', mode);
    root.setAttribute('data-density', density);
    root.setAttribute('data-font-size', fontSize);
    root.setAttribute('data-reduce-animations', reduceAnimations ? 'true' : 'false');
    root.style.colorScheme = mode;
    if (mode === 'dark') root.classList.add('dark');
  } catch (e) {
    /* private mode / blocked storage: CSS defaults still apply */
  }
})();

