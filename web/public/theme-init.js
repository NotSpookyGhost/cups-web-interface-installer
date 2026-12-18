// Applies the saved theme before the page draws, so dark mode doesn't flash
// light first. A file rather than an inline script: the page's Content
// Security Policy only runs scripts from this server.
(function () {
  try {
    if (localStorage.getItem('theme') === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  } catch (_) {
    // Storage blocked: the app applies the theme once it starts.
  }
})();
