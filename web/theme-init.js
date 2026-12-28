// Loaded as a blocking classic script (not inline) so the CSP can keep script-src 'self'.
// Apply a chosen theme before first paint; IndexedDB settings load later.
try {
  const theme = localStorage.getItem("lyrica-theme");
  if (theme === "light" || theme === "dark")
    document.documentElement.dataset.theme = theme;
  // Match the browser bar to the home screen's colour before first paint; app.mjs keeps it in sync.
  const dark = theme
    ? theme === "dark"
    : matchMedia("(prefers-color-scheme: dark)").matches;
  document.querySelector('meta[name="theme-color"]').content = dark
    ? "#43101f"
    : "#ffd02e";
} catch {}
