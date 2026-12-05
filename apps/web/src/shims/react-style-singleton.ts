/**
 * A no-op stand-in for react-style-singleton, which RainbowKit's modal reaches through react-remove-scroll. The real
 * package appends a <style> element to lock page scroll and pad for the scrollbar; the app's CSP (style-src 'self')
 * refuses it and reports a violation. The lock lives in styles.css instead (body:has([data-rk] [role="dialog"])).
 * Aliased in vite.config.ts and the test config. Same exports as the package.
 */
export const stylesheetSingleton = () => ({ add: (_css: string) => undefined, remove: () => undefined });
export const styleHookSingleton = () => (_styles: string, _isDynamic?: boolean) => undefined;
export const styleSingleton = () => (_props: { styles: string; dynamic?: boolean }) => null;
