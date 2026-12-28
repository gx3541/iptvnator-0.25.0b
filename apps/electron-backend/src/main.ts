import { installApplicationMenu } from './app/services/application-menu';
// Select persistence before eager imports (notably electron-conf) cache userData.
import './app/services/electron-profile-bootstrap';
import { app, BrowserWindow, ipcMain, session } from 'electron';
import App from './app/app';
import PlaylistOpenEvents from './app/events/playlist-open.events';
import SquirrelEvents from './app/events/squirrel.events';
import {
    isPerformanceCaptureEnabled,
    isSqlStatementCountEnabled,
    isStartupTraceEnabled,
    performanceCounters,
    traceStartupPhase,
} from './app/services/debug-trace';
import { registerPerformanceCountersHandler } from './app/services/performance-counters';
import { countMainProcessSqlStatements } from './app/services/main-sql-statement-count';
import { readCompileCacheOutcome } from './app/services/compile-cache';
import { applyElectronNetworkDefaults } from './app/util/network-defaults';
import { registerStaticHeaderShims } from './app/services/request-header-overrides.service';
import WindowEvents from './app/events/window.events';
import { bootstrapWindowCloseGuard } from './app/services/window-close-guard.service';
import { environment } from './environments/environment';
import {
    createDeferredBootstrap,
    type DeferredBootstrap,
} from './app/startup/deferred-bootstrap';
import type {
    DeferredEventsHandles,
    DeferredEventsModule,
} from './app/startup/deferred-events';
import {
    isFrameCopyRuntimeUsable,
    shouldPromotePersistedFrameCopyOptIn,
} from './app/services/embedded-mpv-frame-copy-platform.util';
import { isEmbeddedMpvFeatureEnabled } from './app/services/embedded-mpv-runtime-policy.util';
import { runEmbeddedMpvRuntimeDiagnosticOrContinue } from './app/services/embedded-mpv-runtime-diagnostic';
import { acquireSingleInstanceLock } from './app/services/single-instance';
import {
    createPlaylistOpenRequest,
    extractPlaylistOpenRequestsFromArgv,
    playlistOpenRequests,
} from './app/services/playlist-open-request';
import {
    EMBEDDED_MPV_FRAME_COPY,
    HOSTED_SERVER_ENABLED,
    store,
} from './app/services/store.service';
import {
    registerHostedServerEvents,
    restoreHostedServer,
    stopHostedServerOnQuit,
} from './app/services/hosted-server.service';

app.setName('iptvnator');

traceStartupPhase('compile-cache', () => readCompileCacheOutcome());
// Before anything can open the shared database connection.
countMainProcessSqlStatements(
    performanceCounters,
    isSqlStatementCountEnabled()
);

// Before the first portal, playlist or update request leaves this process.
applyElectronNetworkDefaults((line) => {
    if (isStartupTraceEnabled()) {
        console.log(`[IPTVnator Trace][startup] ${line}`);
    }
});

if (
    process.platform === 'linux' &&
    !app.commandLine.hasSwitch('ozone-platform') &&
    !process.env.ELECTRON_OZONE_PLATFORM_HINT
) {
    app.commandLine.appendSwitch('ozone-platform', 'x11');
}

if (
    isEmbeddedMpvFeatureEnabled() &&
    shouldPromotePersistedFrameCopyOptIn(
        store.get(EMBEDDED_MPV_FRAME_COPY, false),
        process.env.IPTVNATOR_ENABLE_EMBEDDED_MPV_FRAME_COPY,
        isFrameCopyRuntimeUsable
    )
) {
    process.env.IPTVNATOR_ENABLE_EMBEDDED_MPV_FRAME_COPY = '1';
}

/** Set once bootstrapAppEvents() arms the deferred group; read at quit. */
let deferredEvents: DeferredBootstrap<
    DeferredEventsModule,
    DeferredEventsHandles
> | null = null;

let headerInterceptorAttached = false;

function attachAuthHeaderInterceptor(targetSession: Electron.Session): void {
    const filter: Electron.URLFilter = {
        urls: ['*://*.example.com/*'], // 改成實際目標網域
    };

    targetSession.webRequest.onBeforeSendHeaders(filter, (details, callback) => {
        const headers: Record<string, string | string[]> = {
            ...details.requestHeaders,
        };

        const authToken = process.env.AUTHORIZATION_TOKEN;
        const mkSignature = process.env.MK_SIGNATURE;

        if (authToken) {
            headers['AuthorizationToken'] = authToken;
        }
        if (mkSignature) {
            headers['x-mk-signature'] = mkSignature;
        }

        console.log('[onBeforeSendHeaders]', details.method, details.url, {
            hasAuth: Boolean(
                headers['AuthorizationToken'] || headers['authorizationtoken']
            ),
            hasSig: Boolean(
                headers['x-mk-signature'] || headers['X-Mk-Signature']
            ),
        });

        callback({ requestHeaders: headers });
    });

    targetSession.webRequest.onCompleted(filter, (details) => {
        if (details.statusCode === 400) {
            console.warn('[400]', details.method, details.url);
        }
    });
}

export default class Main {
    static initialize() {
        if (SquirrelEvents.handleEvents()) {
            app.quit();
        }
    }

    static bootstrapApp() {
        traceStartupPhase('bootstrap-app');
        App.main(app, BrowserWindow);
    }

    static async bootstrapAppEvents() {
        traceStartupPhase('bootstrap-events:start');
        registerPerformanceCountersHandler(
            ipcMain,
            performanceCounters,
            isPerformanceCaptureEnabled()
        );

        const windowCloseGuard = bootstrapWindowCloseGuard((listener) =>
            App.onMainWindowCreated(listener)
        );
        App.onMainWindowCreated(installApplicationMenu);
        registerStaticHeaderShims();
        WindowEvents.bootstrapWindowEvents();
        PlaylistOpenEvents.bootstrapPlaylistOpenEvents();
        registerHostedServerEvents(() => App.mainWindow);
        if (store.get(HOSTED_SERVER_ENABLED, false)) await restoreHostedServer();

        const deferred = createDeferredBootstrap<
            DeferredEventsModule,
            DeferredEventsHandles
        >({
            load: () =>
                import(
                    /* webpackChunkName: "deferred-events" */ './app/startup/deferred-events.js'
                ),
            run: (module) =>
                module.bootstrapDeferredEvents({
                    appVersion: environment.version,
                    windowCloseGuard,
                }),
            onTrigger: (source) => {
                traceStartupPhase('deferred-events:start', () => ({
                    source,
                }));
            },
            onDone: (durationMs) => {
                traceStartupPhase('deferred-events:done', () => ({
                    durationMs,
                }));
            },
            onError: (error) => {
                console.error(
                    'Deferred main-process startup failed; portal, EPG, database and download handlers are unavailable:',
                    error
                );
                traceStartupPhase('deferred-events:failed', () => error);
            },
        });
        deferredEvents = deferred;
        deferred.armOn(App.mainWindow?.webContents);

        const loadingMainWindow = App.loadMainWindow();
        void loadingMainWindow
            .catch(() => undefined)
            .then(() => deferred.trigger())
            .catch(() => undefined);
        await loadingMainWindow;
        const { module } = await deferred.trigger();

        await module.finishStartupAfterFirstLoad();

        traceStartupPhase('bootstrap-events:done');
        module.scheduleDeferredFixPath();
    }
}

runEmbeddedMpvRuntimeDiagnosticOrContinue(process.argv, () => {
    app.on('open-file', (event, filePath) => {
        event.preventDefault();
        playlistOpenRequests.enqueue(createPlaylistOpenRequest(filePath));
    });

    playlistOpenRequests.enqueueAll(
        extractPlaylistOpenRequestsFromArgv(process.argv)
    );

    Main.initialize();

    if (
        !acquireSingleInstanceLock(
            app,
            () => App.mainWindow,
            () => App.ensureMainWindow(),
            {
                onSecondInstance: (argv, workingDirectory) => {
                    playlistOpenRequests.enqueueAll(
                        extractPlaylistOpenRequestsFromArgv(
                            argv,
                            workingDirectory
                        )
                    );
                },
            }
        )
    ) {
        return;
    }

    Main.bootstrapApp();

    app.whenReady().then(async () => {
        traceStartupPhase('app.whenReady');
        if (!headerInterceptorAttached) {
            headerInterceptorAttached = true;
            attachAuthHeaderInterceptor(session.defaultSession);
        }
        await Main.bootstrapAppEvents();
    });

    app.on('will-quit', () => {
        stopHostedServerOnQuit();
        deferredEvents?.module?.shutdownDeferredServices();
    });
});