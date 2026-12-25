import {
    AppUpdateChannel,
    appUpdateReleasesPageUrl,
    appVersionChannel,
    DEFAULT_APP_UPDATE_CHANNEL,
    ELECTRON_BRIDGE_APP_UPDATE_STATUSES,
    ElectronBridgeAppUpdateRelease,
    ElectronBridgeAppUpdateReleaseNotes,
    ElectronBridgeAppUpdateReleaseNotesRequest,
    ElectronBridgeAppUpdateStatus,
} from '@iptvnator/shared/interfaces';
import { AppUpdateFeedTarget } from './app-update-feed';
import { normalizeVersion, ReleaseFetcher } from './app-update-release-catalog';
import { AppUpdateReleaseCatalogs } from './app-update-release-notes';

export const APP_UPDATE_MANUAL_DOWNLOAD_URL = appUpdateReleasesPageUrl(
    DEFAULT_APP_UPDATE_CHANNEL
);

interface AppUpdateAppAdapter {
    getVersion(): string;
    isPackaged: boolean;
}

interface AppUpdateWebContents {
    send(channel: string, payload: ElectronBridgeAppUpdateStatus): void;
}

interface AppUpdateWindow {
    isDestroyed(): boolean;
    webContents: AppUpdateWebContents;
}

interface AppUpdateInfo {
    version: string;
    releaseDate?: string;
    releaseName?: string | null;
    releaseNotes?: string | unknown[] | null;
}

interface AppUpdateProgressInfo {
    bytesPerSecond?: number;
    percent: number;
    total?: number;
    transferred?: number;
}

interface AppUpdaterAdapter extends AppUpdateFeedTarget {
    autoDownload: boolean;
    autoInstallOnAppQuit?: boolean;
    checkForUpdates(): Promise<unknown>;
    downloadUpdate(): Promise<string[]>;
    quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
    on(event: 'checking-for-update', listener: () => void): this;
    on(
        event: 'update-available',
        listener: (info: AppUpdateInfo) => void
    ): this;
    on(
        event: 'update-not-available',
        listener: (info: AppUpdateInfo) => void
    ): this;
    on(
        event: 'download-progress',
        listener: (progress: AppUpdateProgressInfo) => void
    ): this;
    on(
        event: 'update-downloaded',
        listener: (info: AppUpdateInfo) => void
    ): this;
    on(event: 'error', listener: (error: Error) => void): this;
}

type AppUpdaterAdapterProvider = AppUpdaterAdapter | (() => AppUpdaterAdapter);

export interface AppUpdateServiceOptions {
    app: AppUpdateAppAdapter;
    appVersion?: string;
    updater: AppUpdaterAdapterProvider;
    getMainWindow: () => AppUpdateWindow | null | undefined;
    platform?: NodeJS.Platform;
    processEnv?: NodeJS.ProcessEnv;
    releaseFetcher?: ReleaseFetcher;
    /** Persisted update channel at startup; `setChannel` follows later saves. */
    channel?: AppUpdateChannel;
    /**
     * Runs right before `quitAndInstall()`. Lets the unsaved-settings close
     * guard stand down for the updater-driven window close, which on macOS
     * happens before `before-quit` and would otherwise be intercepted as a
     * plain close — abandoning the requested install.
     */
    prepareQuit?: () => void;
    /**
     * Undoes {@link prepareQuit} when `quitAndInstall()` failed synchronously
     * and no quit is coming — the prepared one-shot close bypass must not
     * leak into the next genuine close.
     */
    cancelPreparedQuit?: () => void;
}

function isSelfUpdateSupported(
    isPackaged: boolean,
    platform: NodeJS.Platform,
    processEnv: NodeJS.ProcessEnv
): boolean {
    if (!isPackaged) {
        return false;
    }

    if (platform === 'darwin' || platform === 'win32') {
        return true;
    }

    return platform === 'linux' && Boolean(processEnv.APPIMAGE);
}

function getInitialStatus(supportedSelfUpdate: boolean) {
    return supportedSelfUpdate
        ? ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Idle
        : ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Unsupported;
}

function toRelease(info: AppUpdateInfo): ElectronBridgeAppUpdateRelease {
    return {
        version: info.version,
        releaseDate: info.releaseDate,
        releaseName: info.releaseName,
        releaseNotes:
            typeof info.releaseNotes === 'string' ? info.releaseNotes : null,
    };
}

function normalizeError(error: unknown): string {
    if (error instanceof Error) {
        return error.message;
    }

    return String(error);
}

function resolveCurrentVersion(
    app: AppUpdateAppAdapter,
    appVersion: string | undefined
): string {
    return normalizeVersion(appVersion) || normalizeVersion(app.getVersion());
}

export class AppUpdateService {
    private readonly currentVersion: string;
    private readonly isPackaged: boolean;
    private readonly supportedSelfUpdate: boolean;
    private readonly catalogs: AppUpdateReleaseCatalogs;
    private readonly updater: AppUpdaterAdapter | null = null;
    private channel: AppUpdateChannel;
    private status: ElectronBridgeAppUpdateStatus;
    /** True between prepareQuit() and the quit — or the error that voids it. */
    private quitPreparationPending = false;

    constructor(private readonly options: AppUpdateServiceOptions) {
        this.currentVersion = resolveCurrentVersion(
            options.app,
            options.appVersion
        );
        this.isPackaged = options.app.isPackaged;
        this.channel = options.channel ?? DEFAULT_APP_UPDATE_CHANNEL;
        this.supportedSelfUpdate = isSelfUpdateSupported(
            options.app.isPackaged,
            options.platform ?? process.platform,
            options.processEnv ?? process.env
        );
        const releaseFetcher: ReleaseFetcher =
            options.releaseFetcher ??
            ((url, init) =>
                fetch(url, init) as unknown as ReturnType<ReleaseFetcher>);
        this.catalogs = new AppUpdateReleaseCatalogs(
            releaseFetcher,
            `iptvnator/${this.currentVersion}`
        );
        this.status = {
            currentVersion: this.currentVersion,
            manualDownloadUrl: appUpdateReleasesPageUrl(this.channel),
            status: getInitialStatus(this.supportedSelfUpdate),
            supportedSelfUpdate: this.supportedSelfUpdate,
            channel: this.channel,
            installedChannel: appVersionChannel(this.currentVersion),
        };
    }

    getStatus(): ElectronBridgeAppUpdateStatus {
        return { ...this.status };
    }

    setChannel(channel: AppUpdateChannel): void {
        if (channel === this.channel) {
            return;
        }

        this.channel = channel;
        this.setStatus({ latestVersion: undefined, release: undefined });
    }

    async checkForUpdates(): Promise<ElectronBridgeAppUpdateStatus> {
        return this.getStatus();
    }

    async checkForUpdatesOnStartup(): Promise<ElectronBridgeAppUpdateStatus> {
        return this.getStatus();
    }

    /** Release notes for a version; see `AppUpdateReleaseCatalogs`. */
    getReleaseNotes(
        request: ElectronBridgeAppUpdateReleaseNotesRequest = {}
    ): Promise<ElectronBridgeAppUpdateReleaseNotes> {
        return this.catalogs.getReleaseNotes(this.channel, request);
    }

    async downloadUpdate(): Promise<ElectronBridgeAppUpdateStatus> {
        return this.getStatus();
    }

    installUpdate(): ElectronBridgeAppUpdateStatus {
        if (
            this.updater &&
            this.status.status ===
                ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Downloaded
        ) {
            this.quitPreparationPending = true;
            this.options.prepareQuit?.();

            try {
                this.updater.quitAndInstall();
            } catch (error) {
                this.handleError(error);
            }
        }

        return this.getStatus();
    }

    handleUpdateAvailable(info: AppUpdateInfo): void {
        const release = toRelease(info);
        this.catalogs.clear();
        this.status = {
            ...this.status,
            error: undefined,
            latestVersion: release.version,
            release,
            status: ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Available,
        };
    }

    handleUpdateNotAvailable(info: AppUpdateInfo): void {
        this.status = {
            ...this.status,
            error: undefined,
            latestVersion: info.version,
            release: toRelease(info),
            status: ELECTRON_BRIDGE_APP_UPDATE_STATUSES.NotAvailable,
        };
    }

    handleDownloadProgress(progress: AppUpdateProgressInfo): void {
        this.status = {
            ...this.status,
            progress: {
                bytesPerSecond: progress.bytesPerSecond,
                percent: progress.percent,
                total: progress.total,
                transferred: progress.transferred,
            },
            status: ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Downloading,
        };
    }

    handleUpdateDownloaded(info: AppUpdateInfo): void {
        const release = toRelease(info);
        this.status = {
            ...this.status,
            latestVersion: release.version,
            release,
            status: ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Downloaded,
        };
    }

    handleError(error: unknown): void {
        if (this.quitPreparationPending) {
            this.quitPreparationPending = false;
            this.options.cancelPreparedQuit?.();
        }

        this.status = {
            ...this.status,
            error: normalizeError(error),
            status: ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Error,
        };
    }

    private setStatus(
        update: Partial<
            Omit<
                ElectronBridgeAppUpdateStatus,
                | 'currentVersion'
                | 'manualDownloadUrl'
                | 'supportedSelfUpdate'
                | 'channel'
                | 'installedChannel'
            >
        >
    ): void {
        this.status = {
            ...this.status,
            ...update,
            currentVersion: this.currentVersion,
            manualDownloadUrl: appUpdateReleasesPageUrl(this.channel),
            supportedSelfUpdate: this.supportedSelfUpdate,
            channel: this.channel,
            installedChannel: this.status.installedChannel,
        };
    }
}