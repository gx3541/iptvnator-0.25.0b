import { app, BrowserWindow, Menu, screen, session, shell } from 'electron';
import {
    ElectronBridgeWindowState,
    MACOS_TRAFFIC_LIGHTS_POSITION,
    WINDOW_STATE_CHANGED,
} from '@iptvnator/shared/interfaces';
import { join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { rendererAppName, rendererAppPort } from './constants';
import {
    isPerformanceCaptureEnabled,
    isRendererConsoleTraceEnabled,
    isSqlStatementCountEnabled,
    isWindowTraceEnabled,
    performanceCounters,
    trace,
    traceStartupPhase,
} from './services/debug-trace';
import {
    MAIN_WINDOW_BACKGROUND_COLOR,
    showMainWindowWhenLoaded,
} from './services/main-window-first-show';
import { attachMainWindowPerformanceCounters } from './services/performance-counters';
import {
    STARTUP_WINDOW_MODE,
    store,
    WINDOW_BOUNDS,
} from './services/store.service';
import { isFrameCopyRuntimeUsable } from './services/embedded-mpv-frame-copy-platform.util';
import {
    attachZoomLevelPersistence,
    persistZoomLevel,
} from './services/window-zoom-level';
import {
    attachRendererReloadFallback,
    resolveRoutedRendererUrl,
    restoreRendererRoute,
} from './services/renderer-reload-fallback';
import { isEmbeddedMpvFeatureEnabled } from './services/embedded-mpv-runtime-policy.util';
import {
    FULLSCREEN_LAUNCH_SWITCH,
    resolveStartupWindowMode,
} from './services/startup-window-mode';
import {
    requestFullScreen,
    trackNativeFullScreen,
} from './services/native-fullscreen-transitions';
import { attachWindowBackGestures } from './services/window-back-gestures';

const externalBrowserProtocols = new Set(['http:', 'https:']);
const trustedDevRendererHosts = new Set([
    'localhost',
    '127.0.0.1',
    '[::1]',
    '::1',
]);

function parseUrl(url: string): URL | null {
    try {
        return new URL(url);
    } catch {
        return null;
    }
}

function getPackagedRendererIndexPath(): string {
    return resolve(__dirname, '..', rendererAppName, 'index.html');
}

function getFilePathFromUrl(url: URL): string | null {
    try {
        return fileURLToPath(url);
    } catch {
        return null;
    }
}

export function isExternalBrowserUrl(url: string): boolean {
    const parsedUrl = parseUrl(url);
    return Boolean(
        parsedUrl && externalBrowserProtocols.has(parsedUrl.protocol)
    );
}

export function isTrustedRendererNavigationUrl(
    url: string,
    isDevelopmentMode: boolean,
    packagedRendererIndexPath = getPackagedRendererIndexPath()
): boolean {
    const parsedUrl = parseUrl(url);

    if (!parsedUrl) {
        return false;
    }

    if (parsedUrl.protocol === 'file:') {
        const filePath = getFilePathFromUrl(parsedUrl);

        if (isDevelopmentMode || !filePath) {
            return false;
        }

        return resolve(filePath) === resolve(packagedRendererIndexPath);
    }

    if (!isDevelopmentMode) {
        return false;
    }

    return (
        parsedUrl.protocol === 'http:' &&
        trustedDevRendererHosts.has(parsedUrl.hostname) &&
        parsedUrl.port === String(rendererAppPort)
    );
}

export function getMainWindowWebPreferences(): Electron.BrowserWindowConstructorOptions['webPreferences'] {
    const frameCopyExperiment =
        isEmbeddedMpvFeatureEnabled() &&
        ['1', 'true', 'yes', 'on'].includes(
            (process.env.IPTVNATOR_ENABLE_EMBEDDED_MPV_FRAME_COPY ?? '')
                .trim()
                .toLowerCase()
        ) && isFrameCopyRuntimeUsable();
    return {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: !frameCopyExperiment,
        webSecurity: true,
        backgroundThrottling: true,
        preload: join(__dirname, 'main.preload.js'),
    };
}

export async function clearElectronServiceWorkerStorage(
    electronSession: Pick<Electron.Session, 'clearStorageData'> = session.defaultSession
): Promise<void> {
    try {
        await electronSession.clearStorageData({
            storages: ['serviceworkers', 'cachestorage'],
        });

        traceStartupPhase('electron-service-worker-storage:cleared');
    } catch (error) {
        console.warn('Failed to clear Electron service worker storage:', error);

        traceStartupPhase(
            'electron-service-worker-storage:clear-failed',
            () => error
        );
    }
}

function attachWindowTrace(mainWindow: Electron.BrowserWindow): void {
    if (!isWindowTraceEnabled()) {
        return;
    }

    const webContents = mainWindow.webContents;

    trace('window', 'created', { id: mainWindow.id });

    mainWindow.on('unresponsive', () => {
        trace('window', 'unresponsive', {
            id: mainWindow.id,
            url: webContents.getURL(),
        });
    });
    mainWindow.on('responsive', () => {
        trace('window', 'responsive', {
            id: mainWindow.id,
            url: webContents.getURL(),
        });
    });

    webContents.on('did-start-loading', () => {
        trace('window', 'did-start-loading', {
            id: mainWindow.id,
            url: webContents.getURL(),
        });
    });
    webContents.on('dom-ready', () => {
        trace('window', 'dom-ready', {
            id: mainWindow.id,
            url: webContents.getURL(),
        });
    });
    webContents.on('did-finish-load', () => {
        trace('window', 'did-finish-load', {
            id: mainWindow.id,
            url: webContents.getURL(),
        });
    });
    webContents.on(
        'did-fail-load',
        (_event, errorCode, errorDescription, validatedURL) => {
            trace('window', 'did-fail-load', {
                errorCode,
                errorDescription,
                id: mainWindow.id,
                validatedURL,
            });
        }
    );
    webContents.on('did-navigate', (_event, url) => {
        trace('window', 'did-navigate', {
            id: mainWindow.id,
            url,
        });
    });
    webContents.on('render-process-gone', (_event, details) => {
        trace('window', 'render-process-gone', {
            details,
            id: mainWindow.id,
            url: webContents.getURL(),
        });
    });

    if (isRendererConsoleTraceEnabled()) {
        webContents.on(
            'console-message',
            (_event, level, message, line, sourceId) => {
                trace('renderer-console', 'message', {
                    level,
                    line,
                    message,
                    sourceId,
                });
            }
        );
    }
}

export default class App {
    static mainWindow: Electron.BrowserWindow | null = null;
    private static readonly mainWindowListeners: Array<
        (mainWindow: Electron.BrowserWindow) => void
    > = [];
    static application: Electron.App;
    static BrowserWindow;
    private static loadedMainWindow: Electron.BrowserWindow | null = null;
    private static mainWindowLoadPromise: Promise<void> | null = null;
    private static launchFullscreenSwitchConsumed = false;
    private static rendererLoadingEnabled = false;

    private static shouldOpenDevTools() {
        return process.env.ELECTRON_OPEN_DEVTOOLS === '1';
    }

    public static isDevelopmentMode() {
        if ('ELECTRON_IS_DEV' in process.env) {
            return parseInt(process.env.ELECTRON_IS_DEV, 10) === 1;
        }
        return !app.isPackaged;
    }

    private static onWindowAllClosed() {
        if (process.platform !== 'darwin') {
            App.application.quit();
        }
    }

    private static startMainWindowLoad(): void {
        void App.loadMainWindow().catch((error) => {
            console.error('Failed to load main window:', error);
        });
    }

    private static onReady() {
        if (rendererAppName) {
            App.initMainWindow();
            if (App.rendererLoadingEnabled) {
                App.startMainWindowLoad();
            }
        }
    }

    static onMainWindowCreated(
        listener: (mainWindow: Electron.BrowserWindow) => void
    ): void {
        App.mainWindowListeners.push(listener);

        if (App.mainWindow && !App.mainWindow.isDestroyed()) {
            listener(App.mainWindow);
        }
    }

    private static notifyMainWindowCreated(
        mainWindow: Electron.BrowserWindow
    ): void {
        for (const listener of App.mainWindowListeners) {
            listener(mainWindow);
        }
    }

    static ensureMainWindow() {
        if (App.mainWindow === null) {
            App.onReady();
        }
        if (App.rendererLoadingEnabled) {
            App.startMainWindowLoad();
        }
    }

    private static onActivate() {
        App.ensureMainWindow();
    }

    private static handleRendererNavigation(
        event: Electron.Event,
        url: string
    ): void {
        if (isTrustedRendererNavigationUrl(url, App.isDevelopmentMode())) {
            return;
        }

        event.preventDefault();

        if (!App.isDevelopmentMode() && App.mainWindow) {
            const rendererIndexPath = getPackagedRendererIndexPath();
            const route = resolveRoutedRendererUrl(url, rendererIndexPath);

            if (route !== null) {
                restoreRendererRoute(App.mainWindow, rendererIndexPath, route);
                return;
            }
        }

        if (isExternalBrowserUrl(url)) {
            shell.openExternal(url);
        }
    }

    private static getPlatformTitleBarOptions(): Electron.BrowserWindowConstructorOptions {
        if (process.platform === 'darwin') {
            return {
                titleBarStyle: 'hidden',
                titleBarOverlay: true,
                trafficLightPosition: { ...MACOS_TRAFFIC_LIGHTS_POSITION },
            };
        }

        return { titleBarStyle: 'hidden' };
    }

    private static attachWindowStateEvents(win: Electron.BrowserWindow): void {
        if (process.platform === 'darwin') {
            return;
        }

        const state: ElectronBridgeWindowState = {
            isMaximized: win.isMaximized(),
            isFullScreen: win.isFullScreen(),
        };

        const fullscreen = { native: state.isFullScreen, html: false };

        const push = (patch: Partial<ElectronBridgeWindowState>) => {
            Object.assign(state, patch);

            if (win.isDestroyed()) {
                return;
            }

            win.webContents.send(WINDOW_STATE_CHANGED, { ...state });
        };
        const pushFullScreen = () =>
            push({ isFullScreen: fullscreen.native || fullscreen.html });

        win.on('maximize', () => push({ isMaximized: true }));
        win.on('unmaximize', () => push({ isMaximized: false }));
        win.on('enter-full-screen', () => {
            fullscreen.native = true;
            pushFullScreen();
        });
        win.on('leave-full-screen', () => {
            fullscreen.native = false;
            pushFullScreen();
        });
        win.on('enter-html-full-screen', () => {
            fullscreen.html = true;
            pushFullScreen();
        });
        win.on('leave-html-full-screen', () => {
            fullscreen.html = false;
            pushFullScreen();
        });
    }

    private static persistWindowState(win: Electron.BrowserWindow): void {
        store.set(WINDOW_BOUNDS, win.getNormalBounds());
        persistZoomLevel(win);
    }

    private static initMainWindow() {
        const workAreaSize = screen.getPrimaryDisplay().workAreaSize;
        const width = Math.min(1280, workAreaSize.width || 1280);
        const height = Math.min(720, workAreaSize.height || 720);

        const savedWindowBounds = store.get(WINDOW_BOUNDS);
        const startupWindowMode = resolveStartupWindowMode({
            cliHasFullscreenSwitch:
                !App.launchFullscreenSwitchConsumed &&
                app.commandLine.hasSwitch(FULLSCREEN_LAUNCH_SWITCH),
            storedMode: store.get(STARTUP_WINDOW_MODE),
        });
        App.launchFullscreenSwitchConsumed = true;

        App.mainWindow = new BrowserWindow({
            title: 'IPTVnator',
            width: width,
            height: height,
            show: false,
            backgroundColor: MAIN_WINDOW_BACKGROUND_COLOR,
            webPreferences: getMainWindowWebPreferences(),
            ...savedWindowBounds,
            ...(startupWindowMode === 'fullscreen' ? { fullscreen: true } : {}),
            minHeight: 600,
            minWidth: 900,
            ...App.getPlatformTitleBarOptions(),
        });
        App.mainWindow.setMenu(null);
        attachMainWindowPerformanceCounters(
            App.mainWindow,
            performanceCounters,
            {
                capture: isPerformanceCaptureEnabled(),
                sqlStatements: isSqlStatementCountEnabled(),
            }
        );
        attachWindowTrace(App.mainWindow);
        App.attachWindowStateEvents(App.mainWindow);
        attachWindowBackGestures(App.mainWindow);
        trackNativeFullScreen(App.mainWindow);
        App.notifyMainWindowCreated(App.mainWindow);
        if (!savedWindowBounds) {
            App.mainWindow.center();
        }

        const mainWindow = App.mainWindow;
        showMainWindowWhenLoaded(mainWindow, () => {
            if (startupWindowMode === 'maximized') {
                mainWindow.maximize();
            }
            mainWindow.show();
            if (
                startupWindowMode === 'fullscreen' &&
                !mainWindow.isFullScreen()
            ) {
                requestFullScreen(mainWindow, true);
            }
        });

        App.mainWindow.webContents.setWindowOpenHandler(({ url }) => {
            if (isExternalBrowserUrl(url)) {
                shell.openExternal(url);
            }
            return { action: 'deny' };
        });

        App.mainWindow.webContents.on(
            'will-navigate',
            App.handleRendererNavigation
        );
        App.mainWindow.webContents.on(
            'will-redirect',
            App.handleRendererNavigation
        );

        attachZoomLevelPersistence(App.mainWindow);
        attachRendererReloadFallback(
            App.mainWindow,
            getPackagedRendererIndexPath()
        );

        App.mainWindow.on('closed', () => {
            App.mainWindow = null;
            App.loadedMainWindow = null;
            App.mainWindowLoadPromise = null;
        });

        App.mainWindow.on('close', () => {
            if (App.mainWindow) {
                App.persistWindowState(App.mainWindow);
            }
        });

        App.mainWindow.webContents.on('context-menu', (event, params) => {
            const { isEditable, editFlags } = params;

            if (isEditable && editFlags.canPaste) {
                const menu = Menu.buildFromTemplate([
                    { label: 'Cut', role: 'cut', enabled: editFlags.canCut },
                    { label: 'Copy', role: 'copy', enabled: editFlags.canCopy },
                    { label: 'Paste', role: 'paste', enabled: editFlags.canPaste },
                    { type: 'separator' },
                    {
                        label: 'Select All',
                        role: 'selectAll',
                        enabled: editFlags.canSelectAll,
                    },
                ]);

                menu.popup();
            }
        });
    }

    private static async loadMainWindowContent(
        mainWindow: Electron.BrowserWindow
    ): Promise<void> {
        if (App.isDevelopmentMode()) {
            const loadPromise = mainWindow.loadURL(
                `http://localhost:${rendererAppPort}`
            );
            if (App.shouldOpenDevTools()) {
                mainWindow.webContents.openDevTools();
            }
            await loadPromise;
        } else {
            await clearElectronServiceWorkerStorage();
            await mainWindow.loadFile(getPackagedRendererIndexPath());
        }
    }

    static async loadMainWindow(): Promise<void> {
        App.rendererLoadingEnabled = true;

        if (!rendererAppName || !App.mainWindow) {
            return;
        }

        if (App.loadedMainWindow === App.mainWindow) {
            return;
        }

        if (!App.mainWindowLoadPromise) {
            const mainWindow = App.mainWindow;
            App.mainWindowLoadPromise = App.loadMainWindowContent(mainWindow)
                .then(() => {
                    App.loadedMainWindow = mainWindow;
                })
                .finally(() => {
                    App.mainWindowLoadPromise = null;
                });
        }

        await App.mainWindowLoadPromise;
    }

    static main(app: Electron.App, browserWindow: typeof BrowserWindow) {
        App.BrowserWindow = browserWindow;
        App.application = app;

        App.application.on('window-all-closed', App.onWindowAllClosed);
        if (App.application.isReady()) {
            App.onReady();
        } else {
            App.application.on('ready', App.onReady);
        }
        App.application.on('activate', App.onActivate);
        App.application.on('before-quit', () => {
            if (App.mainWindow) App.persistWindowState(App.mainWindow);
        });
    }
}