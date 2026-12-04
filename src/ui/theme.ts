export type ThemeMode = 'light' | 'dark';

const STORAGE_KEY = 'apatel-theme';
const THEME_COLORS: Record<ThemeMode, string> = {
  light: '#edf2f4',
  dark: '#090f1d',
};

export class ThemeController {
  private readonly button: HTMLButtonElement;
  private readonly metaThemeColor: HTMLMetaElement | null;
  private readonly mediaQuery: MediaQueryList;
  private readonly reducedMotionQuery: MediaQueryList;
  private readonly onChange?: (theme: ThemeMode) => void;
  private currentTheme: ThemeMode;

  constructor(
    button: HTMLButtonElement,
    onChange?: (theme: ThemeMode) => void,
  ) {
    this.button = button;
    this.onChange = onChange;
    this.metaThemeColor = document.querySelector('meta[name="theme-color"]');
    this.mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    this.currentTheme =
      document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';

    this.syncUi(this.currentTheme);
    this.button.addEventListener('click', this.onToggleClick);
    this.mediaQuery.addEventListener('change', this.onSystemChange);
  }

  public getTheme(): ThemeMode {
    return this.currentTheme;
  }

  public destroy(): void {
    this.button.removeEventListener('click', this.onToggleClick);
    this.mediaQuery.removeEventListener('change', this.onSystemChange);
  }

  private readonly onToggleClick = (): void => {
    const next: ThemeMode = this.currentTheme === 'dark' ? 'light' : 'dark';
    this.savePreference(next);

    // A brief cross-fade where the browser supports it; otherwise an instant swap.
    if (typeof document.startViewTransition === 'function' && !this.reducedMotionQuery.matches) {
      document.startViewTransition(() => this.applyTheme(next));
    } else {
      this.applyTheme(next);
    }
  };

  private readonly onSystemChange = (event: MediaQueryListEvent): void => {
    if (this.hasExplicitPreference()) return;
    this.applyTheme(event.matches ? 'dark' : 'light');
  };

  private applyTheme(theme: ThemeMode): void {
    this.currentTheme = theme;
    document.documentElement.dataset.theme = theme;
    this.syncUi(theme);
    this.onChange?.(theme);
  }

  private syncUi(theme: ThemeMode): void {
    if (this.metaThemeColor) {
      this.metaThemeColor.content = THEME_COLORS[theme];
    }
    const label = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
    this.button.setAttribute('aria-label', label);
    this.button.setAttribute('title', label);
  }

  private hasExplicitPreference(): boolean {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return stored === 'light' || stored === 'dark';
    } catch {
      return false;
    }
  }

  private savePreference(theme: ThemeMode): void {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }
}
