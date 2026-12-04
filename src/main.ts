import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource-variable/inter';
import './styles/tokens.css';
import './styles/main.css';

import { Surface } from './engine/surface';
import { ThemeController } from './ui/theme';

const canvas = document.getElementById('surface') as HTMLCanvasElement | null;
const themeButton = document.getElementById('theme-toggle') as HTMLButtonElement | null;

if (canvas && themeButton) {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  const surface = new Surface(canvas, theme);
  if (!surface.isSupported()) document.documentElement.dataset.webgl = 'false';
  new ThemeController(themeButton, (next) => surface.setTheme(next));
}
