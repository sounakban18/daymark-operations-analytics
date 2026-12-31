// Paint the saved theme's canvas before the app loads (no flash of the
// wrong theme). Keys/colors mirror src/theme/ThemeProvider.tsx + tokens.ts.
// A separate file so the Content-Security-Policy in vercel.json can forbid inline scripts.
try {
  var bg = {
    daymark: ['#F2F2F7', '#000000'],
    yy: ['#F2F2F7', '#000000'],
    ocean: ['#F2F2F7', '#000000'],
    forest: ['#F2F2F7', '#000000'],
    dusk: ['#F2F2F7', '#000000'],
  };
  var pref = localStorage.getItem('daymark.theme');
  var theme = localStorage.getItem('daymark.colorTheme');
  if (!bg[theme]) theme = 'daymark';
  var dark = pref === 'dark' || (pref !== 'light' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  var root = document.documentElement;
  if (pref === 'light' || pref === 'dark') root.setAttribute('data-theme', pref);
  root.setAttribute('data-color-theme', theme);
  root.style.colorScheme = dark ? 'dark' : 'light';
  root.style.backgroundColor = bg[theme][dark ? 1 : 0];
} catch (e) {}
