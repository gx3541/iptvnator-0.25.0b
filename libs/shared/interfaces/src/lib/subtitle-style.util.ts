/**
 * Canonical subtitle presentation contract shared by the renderer controls
 * (`libs/ui/playback`) and the Electron main process. The clamp/normalize
 * rules live HERE so the two sides cannot drift: the renderer applies them to
 * user input, and the main process re-applies the exact same rules to
 * untrusted IPC payloads (deliberate defense-in-depth, same implementation).
 *
 * `sizePercent` is clamped to [25, 400] (100 = engine default). `color` is a
 * lowercase CSS hex color, or null for the engine default.
 * `outlineWidth` is clamped to [1.5, 2.5] px in 0.1px steps (default 2px black outline).
 * `horizontalAlign` controls text alignment ('left' | 'center' | 'right').
 * `horizontalOffsetPercent` shifts cues in [-40, 40]%; used as the vertical
 * offset bridge (default -20%) until the schema migrates to `verticalOffsetPercent`.
 */
export type SubtitleHorizontalAlign = 'left' | 'center' | 'right';

export interface PlayerSubtitleStyle {
    sizePercent: number;
    color: string | null;
    outlineWidth: number;
    horizontalAlign: SubtitleHorizontalAlign;
    horizontalOffsetPercent: number;
}

export const SUBTITLE_DELAY_LIMIT_SECONDS = 60;
export const SUBTITLE_SIZE_MIN_PERCENT = 25;
export const SUBTITLE_SIZE_MAX_PERCENT = 400;
export const SUBTITLE_OUTLINE_MIN_PX = 1.5;
export const SUBTITLE_OUTLINE_MAX_PX = 2.5;
export const SUBTITLE_OUTLINE_STEP_PX = 0.1;
export const SUBTITLE_HORIZONTAL_OFFSET_MIN = -40;
export const SUBTITLE_HORIZONTAL_OFFSET_MAX = 40;

export const DEFAULT_SUBTITLE_STYLE: PlayerSubtitleStyle = {
    sizePercent: 100,
    color: null,
    outlineWidth: 2,
    horizontalAlign: 'center',
    horizontalOffsetPercent: -20,
};

const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

export function clampSubtitleDelay(seconds: number): number {
    if (!Number.isFinite(seconds)) {
        return 0;
    }
    const clamped = Math.max(
        -SUBTITLE_DELAY_LIMIT_SECONDS,
        Math.min(SUBTITLE_DELAY_LIMIT_SECONDS, seconds)
    );
    // Avoid float drift from repeated ±0.5 steps ("0.30000000000000004").
    return Math.round(clamped * 1000) / 1000;
}

export function normalizeSubtitleStyle(value: unknown): PlayerSubtitleStyle {
    if (typeof value !== 'object' || value === null) {
        return { ...DEFAULT_SUBTITLE_STYLE };
    }
    const candidate = value as Partial<PlayerSubtitleStyle>;
    const sizePercent =
        typeof candidate.sizePercent === 'number' &&
        Number.isFinite(candidate.sizePercent)
            ? Math.max(
                  SUBTITLE_SIZE_MIN_PERCENT,
                  Math.min(
                      SUBTITLE_SIZE_MAX_PERCENT,
                      Math.round(candidate.sizePercent)
                  )
              )
            : DEFAULT_SUBTITLE_STYLE.sizePercent;
    const color =
        typeof candidate.color === 'string' &&
        HEX_COLOR_PATTERN.test(candidate.color)
            ? candidate.color.toLowerCase()
            : null;
    const outlineWidth =
        typeof candidate.outlineWidth === 'number' &&
        Number.isFinite(candidate.outlineWidth)
            ? Math.max(
                  SUBTITLE_OUTLINE_MIN_PX,
                  Math.min(
                      SUBTITLE_OUTLINE_MAX_PX,
                      Math.round(candidate.outlineWidth * 10) / 10
                  )
              )
            : DEFAULT_SUBTITLE_STYLE.outlineWidth;
    const horizontalAlign: SubtitleHorizontalAlign =
        candidate.horizontalAlign === 'left' ||
        candidate.horizontalAlign === 'right' ||
        candidate.horizontalAlign === 'center'
            ? candidate.horizontalAlign
            : DEFAULT_SUBTITLE_STYLE.horizontalAlign;
    const horizontalOffsetPercent =
        typeof candidate.horizontalOffsetPercent === 'number' &&
        Number.isFinite(candidate.horizontalOffsetPercent)
            ? Math.max(
                  SUBTITLE_HORIZONTAL_OFFSET_MIN,
                  Math.min(
                      SUBTITLE_HORIZONTAL_OFFSET_MAX,
                      Math.round(candidate.horizontalOffsetPercent)
                  )
              )
            : DEFAULT_SUBTITLE_STYLE.horizontalOffsetPercent;

    return {
        sizePercent,
        color,
        outlineWidth,
        horizontalAlign,
        horizontalOffsetPercent,
    };
}

export function isDefaultSubtitleStyle(style: PlayerSubtitleStyle): boolean {
    return (
        style.sizePercent === DEFAULT_SUBTITLE_STYLE.sizePercent &&
        style.color === DEFAULT_SUBTITLE_STYLE.color &&
        style.outlineWidth === DEFAULT_SUBTITLE_STYLE.outlineWidth &&
        style.horizontalAlign === DEFAULT_SUBTITLE_STYLE.horizontalAlign &&
        style.horizontalOffsetPercent ===
            DEFAULT_SUBTITLE_STYLE.horizontalOffsetPercent
    );
}
```[cite: 2]

### 2. `libs/ui/playback/src/lib/player-controls/subtitle-style.ts`

```ts
import {
    DEFAULT_SUBTITLE_STYLE,
    SUBTITLE_HORIZONTAL_OFFSET_MAX,
    SUBTITLE_HORIZONTAL_OFFSET_MIN,
    SUBTITLE_OUTLINE_MAX_PX,
    SUBTITLE_OUTLINE_MIN_PX,
    SUBTITLE_OUTLINE_STEP_PX,
    type PlayerSubtitleStyle,
    type SubtitleHorizontalAlign,
    isDefaultSubtitleStyle,
    normalizeSubtitleStyle,
} from '@iptvnator/shared/interfaces';
import type { PlayerPreset } from './player-controls.model';

export {
    DEFAULT_SUBTITLE_STYLE,
    SUBTITLE_DELAY_LIMIT_SECONDS,
    SUBTITLE_HORIZONTAL_OFFSET_MAX,
    SUBTITLE_HORIZONTAL_OFFSET_MIN,
    SUBTITLE_OUTLINE_MAX_PX,
    SUBTITLE_OUTLINE_MIN_PX,
    SUBTITLE_OUTLINE_STEP_PX,
    SUBTITLE_SIZE_MAX_PERCENT,
    SUBTITLE_SIZE_MIN_PERCENT,
    clampSubtitleDelay,
    isDefaultSubtitleStyle,
    normalizeSubtitleStyle,
} from '@iptvnator/shared/interfaces';
export type { SubtitleHorizontalAlign };

export const SUBTITLE_STYLE_STORAGE_KEY = 'subtitleStyle';

export const SUBTITLE_SIZE_PRESETS: ReadonlyArray<PlayerPreset<number>> = [
    { value: 75, label: '75%' },
    { value: 100, label: '100%' },
    { value: 125, label: '125%' },
    { value: 150, label: '150%' },
    { value: 200, label: '200%' },
];

const OUTLINE_PRESET_COUNT =
    Math.round(
        (SUBTITLE_OUTLINE_MAX_PX - SUBTITLE_OUTLINE_MIN_PX) /
            SUBTITLE_OUTLINE_STEP_PX
    ) + 1;

export const SUBTITLE_OUTLINE_WIDTH_PRESETS: ReadonlyArray<
    PlayerPreset<number>
> = Array.from({ length: OUTLINE_PRESET_COUNT }, (_, idx) => {
    const value = Number(
        (SUBTITLE_OUTLINE_MIN_PX + idx * SUBTITLE_OUTLINE_STEP_PX).toFixed(1)
    );
    return { value, label: `${value.toFixed(1)}px` };
});

export const SUBTITLE_HORIZONTAL_ALIGN_PRESETS: ReadonlyArray<
    PlayerPreset<SubtitleHorizontalAlign>
> = [
    { value: 'left', label: 'Left' },
    { value: 'center', label: 'Center' },
    { value: 'right', label: 'Right' },
];

/** Swatch values; null = engine default. Labels are translation keys. */
export const SUBTITLE_COLOR_PRESETS: ReadonlyArray<PlayerPreset<string | null>> =
    [
        { value: null, label: 'EMBEDDED_MPV.PLAYER.SUBTITLE_COLOR_DEFAULT' },
        { value: '#ffffff', label: 'EMBEDDED_MPV.PLAYER.SUBTITLE_COLOR_WHITE' },
        {
            value: '#ffe94f',
            label: 'EMBEDDED_MPV.PLAYER.SUBTITLE_COLOR_YELLOW',
        },
        { value: '#7fdbff', label: 'EMBEDDED_MPV.PLAYER.SUBTITLE_COLOR_CYAN' },
    ];

export const SUBTITLE_DELAY_STEP_SECONDS = 0.5;

export function readStoredSubtitleStyle(): PlayerSubtitleStyle {
    try {
        const raw = localStorage.getItem(SUBTITLE_STYLE_STORAGE_KEY);
        if (!raw) {
            return { ...DEFAULT_SUBTITLE_STYLE };
        }
        return normalizeSubtitleStyle(JSON.parse(raw));
    } catch {
        return { ...DEFAULT_SUBTITLE_STYLE };
    }
}

export function persistSubtitleStyle(style: PlayerSubtitleStyle): void {
    try {
        const normalized = normalizeSubtitleStyle(style);
        if (isDefaultSubtitleStyle(normalized)) {
            localStorage.removeItem(SUBTITLE_STYLE_STORAGE_KEY);
            return;
        }
        localStorage.setItem(
            SUBTITLE_STYLE_STORAGE_KEY,
            JSON.stringify(normalized)
        );
    } catch {
        // Storage may be unavailable (private mode); the style stays session-local.
    }
}

export function subtitleDelayLabel(seconds: number): string {
    if (!Number.isFinite(seconds)) {
        return '0 s';
    }
    const rounded = Math.round(seconds * 10) / 10;
    if (rounded === 0) {
        return '0 s';
    }
    const magnitude = Math.abs(rounded).toFixed(1);
    return `${rounded > 0 ? '+' : '-'}${magnitude} s`;
}
```[cite: 2]

### 3. `libs/ui/playback/src/lib/web-video-support/web-video-subtitle-style.ts`

```ts
import type { PlayerSubtitleStyle } from '../player-controls/player-controls.model';
import {
    normalizeSubtitleStyle,
    persistSubtitleStyle,
    readStoredSubtitleStyle,
} from '../player-controls/subtitle-style';

const OUTLINE_COLOR = '#000000';

let nextStyleScopeId = 0;

/**
 * Applies the shared subtitle style to a web engine's native cue rendering
 * through a scoped `::cue` rule and WebKit display container overrides, while
 * keeping the cue background transparent, adding a black outline (1.5-2.5px in
 * 0.1px steps, default 2px), supporting horizontal alignment, and applying
 * vertical offset (default -20%).
 *
 * The style is read from and persisted to the shared localStorage preference,
 * so it survives sessions and is shared with the Embedded MPV engine.
 */
export class WebVideoSubtitleStyle {
    private style: PlayerSubtitleStyle = readStoredSubtitleStyle();
    private styleElement: HTMLStyleElement | null = null;
    private video: HTMLVideoElement | null = null;
    private readonly scopeClass = `iptv-subtitle-style-${nextStyleScopeId++}`;

    attach(video: HTMLVideoElement): void {
        if (this.video === video) {
            return;
        }
        this.detachVideoState();
        this.video = video;
        video.classList.add(this.scopeClass);
        this.applyCss();
    }

    current(): PlayerSubtitleStyle {
        return this.style;
    }

    set(style: PlayerSubtitleStyle): void {
        this.style = normalizeSubtitleStyle(style);
        persistSubtitleStyle(this.style);
        this.applyCss();
    }

    destroy(): void {
        this.detachVideoState();
        this.styleElement?.remove();
        this.styleElement = null;
    }

    private detachVideoState(): void {
        if (!this.video) {
            return;
        }
        this.video.classList.remove(this.scopeClass);
        this.video.style.removeProperty('--subtitle-outline-px');
        this.video.style.removeProperty('--subtitle-offset-y');
        this.video.style.removeProperty('--subtitle-offset-x');
        this.video = null;
    }

    private applyCss(): void {
        const video = this.video;
        if (!video) {
            return;
        }

        const style = normalizeSubtitleStyle(this.style);
        const shadowCss = buildOutlineShadow(style.outlineWidth, OUTLINE_COLOR);

        // Bridge field until PlayerSubtitleStyle migrates to verticalOffsetPercent.
        const verticalOffsetPercent = style.horizontalOffsetPercent;

        video.style.setProperty(
            '--subtitle-outline-px',
            `${style.outlineWidth}px`
        );
        video.style.setProperty(
            '--subtitle-offset-y',
            `${verticalOffsetPercent}%`
        );
        video.style.removeProperty('--subtitle-offset-x');

        const declarations: string[] = [
            'background: transparent !important',
            'background-color: transparent !important',
            `text-shadow: ${shadowCss} !important`,
            `text-align: ${style.horizontalAlign} !important`,
        ];

        if (style.sizePercent !== 100) {
            declarations.push(`font-size: ${style.sizePercent}%`);
        }
        if (style.color) {
            declarations.push(`color: ${style.color}`);
        }

        const doc = video.ownerDocument;
        if (!this.styleElement || !this.styleElement.isConnected) {
            this.styleElement?.remove();
            this.styleElement = doc.createElement('style');
            doc.head.appendChild(this.styleElement);
        }

        const justifyContent =
            style.horizontalAlign === 'left'
                ? 'flex-start'
                : style.horizontalAlign === 'right'
                  ? 'flex-end'
                  : 'center';

        const rules: string[] = [
            `.${this.scopeClass}::cue { ${declarations.join('; ')}; }`,
            `.${this.scopeClass}::-webkit-media-text-track-container { display: flex; align-items: flex-end; justify-content: ${justifyContent}; }`,
            `.${this.scopeClass}::-webkit-media-text-track-display { position: relative; left: auto; right: auto; transform: translateY(${verticalOffsetPercent}%) !important; text-align: ${style.horizontalAlign} !important; }`,
        ];

        this.styleElement.textContent = rules.join('\n');
    }
}

function buildOutlineShadow(px: number, color: string): string {
    const clamped = Number.isFinite(px) ? Math.max(0, px) : 0;
    if (clamped === 0) {
        return `0 0 0 ${color}`;
    }

    const radius = Math.max(1, Math.ceil(clamped));
    const shadows: string[] = [];

    for (let x = -radius; x <= radius; x++) {
        for (let y = -radius; y <= radius; y++) {
            if (x === 0 && y === 0) {
                continue;
            }
            const dist = Math.hypot(x, y);
            if (dist <= clamped + 0.35) {
                const ox = Number(((x / radius) * clamped).toFixed(2));
                const oy = Number(((y / radius) * clamped).toFixed(2));
                shadows.push(`${ox}px ${oy}px 0 ${color}`);
            }
        }
    }

    return shadows.length > 0 ? shadows.join(', ') : `0 0 0 ${color}`;
}
```[cite: 1, 2]

### 4. `libs/ui/playback/src/lib/player-controls/player-settings-panel.component.ts`

```ts
import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    OnDestroy,
    afterNextRender,
    computed,
    effect,
    inject,
    input,
    output,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';
import type { ControlsMenuSelection } from './controls-menu-selection';
import type { ControlsSettings } from './controls-settings';
import type { SettingsGroup } from './controls-settings-groups';
import type { ControlsSubtitleSettings } from './controls-subtitle-settings';
import type { PlayerController } from './player-controls.model';
import {
    SettingsRadioDirective,
    SettingsRadioGroupDirective,
} from './settings-radio-group.directive';
import {
    SUBTITLE_COLOR_PRESETS,
    SUBTITLE_DELAY_STEP_SECONDS,
    SUBTITLE_HORIZONTAL_ALIGN_PRESETS,
    SUBTITLE_HORIZONTAL_OFFSET_MAX,
    SUBTITLE_HORIZONTAL_OFFSET_MIN,
    SUBTITLE_OUTLINE_MAX_PX,
    SUBTITLE_OUTLINE_MIN_PX,
    SUBTITLE_OUTLINE_STEP_PX,
    SUBTITLE_SIZE_PRESETS,
    subtitleDelayLabel,
} from './subtitle-style';

export type PlayerSettingsPanelMode = 'panel' | 'sheet';

let nextPanelId = 0;

/**
 * The settings surface behind the dock's `tune` button: audio, subtitles
 * (tracks, file loading, delay, size, color, outline, alignment and vertical
 * offset), quality, speed and aspect ratio in one place. Wide players show it
 * as a right-hand panel beside the video, compact players as a bottom sheet.
 * It only renders state and forwards choices to the collaborators the controls
 * component owns.
 */
@Component({
    selector: 'app-player-settings-panel',
    templateUrl: './player-settings-panel.component.html',
    styleUrl: './player-settings-panel.component.scss',
    imports: [
        MatButtonModule,
        MatIconModule,
        MatTooltipModule,
        SettingsRadioDirective,
        SettingsRadioGroupDirective,
        TranslatePipe,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        class: 'player-settings',
        role: 'dialog',
        tabindex: '-1',
        '[class.player-settings--sheet]': 'mode() === "sheet"',
        '[attr.aria-labelledby]': 'headingId("title")',
        '(focusin)': 'focusInside = true',
        '(focusout)': 'onFocusOut($event)',
    },
})
export class PlayerSettingsPanelComponent implements OnDestroy {
    private readonly host: HTMLElement =
        inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    /** Several players can be mounted at once: heading ids stay unique. */
    private readonly idPrefix = `player-settings-${nextPanelId++}`;
    readonly controller = input.required<PlayerController>();
    readonly settings = input.required<ControlsSettings>();
    readonly selection = input.required<ControlsMenuSelection>();
    readonly subtitleSettings = input.required<ControlsSubtitleSettings>();
    readonly mode = input<PlayerSettingsPanelMode>('panel');
    readonly title = input('');
    readonly closeRequested = output<void>();

    readonly state = computed(() => this.controller().state());
    readonly capabilities = computed(() => this.controller().capabilities());
    readonly groups = computed(() => this.settings().groups());
    readonly focusGroup = computed(() => this.settings().focusGroup());
    readonly defaultAspect = computed(() => this.settings().defaultAspect());

    readonly subtitleSizePresets = SUBTITLE_SIZE_PRESETS;
    readonly subtitleColorPresets = SUBTITLE_COLOR_PRESETS;
    readonly subtitleDelayStep = SUBTITLE_DELAY_STEP_SECONDS;
    readonly subtitleDelayLabel = subtitleDelayLabel;
    readonly subtitleOutlineMin = SUBTITLE_OUTLINE_MIN_PX;
    readonly subtitleOutlineMax = SUBTITLE_OUTLINE_MAX_PX;
    readonly subtitleOutlineStep = SUBTITLE_OUTLINE_STEP_PX;
    readonly subtitleHorizontalAlignPresets = SUBTITLE_HORIZONTAL_ALIGN_PRESETS;
    // Bridge to horizontalOffsetPercent constants until the schema exposes verticalOffsetPercent.
    readonly subtitleVerticalOffsetMin = SUBTITLE_HORIZONTAL_OFFSET_MIN;
    readonly subtitleVerticalOffsetMax = SUBTITLE_HORIZONTAL_OFFSET_MAX;

    /** The control that opened the panel, and whether the keyboard did. */
    private readonly opener = document.activeElement;
    private readonly openedByKeyboard =
        this.opener instanceof HTMLElement &&
        this.opener !== document.body &&
        !!this.opener.closest('.player-controls-host') &&
        matchesFocusVisible(this.opener);
    focusInside = false;
    /** Recorded after render: on destroy the panel is already detached. */
    private controlsHost: Element | null = null;

    constructor() {
        // Keyboard users land inside the dialog; a pointer open leaves focus
        // alone (a focused control would capture Space from the shortcuts).
        afterNextRender(() => {
            this.controlsHost = this.host.closest('.player-controls-host');
            if (this.openedByKeyboard) {
                this.host.focus({ preventScroll: true });
                this.focusInside = this.host.contains(document.activeElement);
            }
        });
        // A chip click opens the panel on its group: bring that group into
        // view so a long audio list cannot push the speed row off-screen.
        effect(() => {
            const group = this.focusGroup();
            if (!group) {
                return;
            }
            queueMicrotask(() => this.scrollGroupIntoView(group));
        });
    }

    onFocusOut(event: FocusEvent): void {
        const next = event.relatedTarget;
        if (next instanceof Node) {
            this.focusInside = this.host.contains(next);
            return;
        }
        // No related target: focus went to the page, or the panel is being
        // removed with focus inside, which Chromium reports with this event
        // while the panel is still attached. The close destroys the panel in
        // the same task, before this microtask runs, so a removal leaves the
        // flag for ngOnDestroy to act on.
        queueMicrotask(() => {
            this.focusInside =
                this.host.isConnected &&
                this.host.contains(document.activeElement);
        });
    }

    /**
     * Closing with focus inside (Escape, the close button by keyboard)
     * returns it to the `tune` button rather than dropping it on the page.
     * The chip that may have opened the panel is re-rendered on close, so
     * `tune` is the stable target. Tracked by flag, not `activeElement`:
     * the view's DOM is already detached when this hook runs.
     */
    ngOnDestroy(): void {
        if (!this.focusInside) {
            return;
        }
        const controls = this.controlsHost;
        queueMicrotask(() =>
            controls
                ?.querySelector<HTMLElement>('.player-controls__tune')
                ?.focus({ preventScroll: true })
        );
    }

    isFocused(group: SettingsGroup): boolean {
        return this.focusGroup() === group;
    }

    /** The id of a heading that names the dialog or one of its groups. */
    headingId(name: string): string {
        return `${this.idPrefix}-${name}`;
    }

    loadExternalSubtitle(): void {
        if (!this.capabilities().externalSubtitles) {
            return;
        }
        this.selection().externalSubtitle();
    }

    private scrollGroupIntoView(group: SettingsGroup): void {
        const element = this.host.querySelector(`[data-group="${group}"]`);
        if (
            element instanceof HTMLElement &&
            typeof element.scrollIntoView === 'function'
        ) {
            element.scrollIntoView({ block: 'nearest' });
        }
    }
}

function matchesFocusVisible(element: Element | null): boolean {
    try {
        return (
            element instanceof HTMLElement && element.matches(':focus-visible')
        );
    } catch {
        return false;
    }
}
```[cite: 4]

### 5. `libs/ui/playback/src/lib/player-controls/player-settings-panel.component.html`

```html
@if (mode() === 'sheet') {
    <div class="player-settings__grip" aria-hidden="true"></div>
}
<div class="player-settings__header">
    <h2 class="player-settings__title" [id]="headingId('title')">
        {{ title() }}
    </h2>
    <button
        mat-icon-button
        type="button"
        class="player-settings__close"
        data-test-id="player-settings-close"
        (click)="closeRequested.emit()"
        [attr.aria-label]="'EMBEDDED_MPV.PLAYER.CLOSE_SETTINGS' | translate"
        [matTooltip]="'EMBEDDED_MPV.PLAYER.CLOSE_SETTINGS' | translate"
    >
        <mat-icon>close</mat-icon>
    </button>
</div>

<div class="player-settings__body">
    @if (groups().audio) {
        <section
            class="player-settings__group"
            [class.player-settings__group--focused]="isFocused('audio')"
            data-group="audio"
            data-test-id="player-settings-audio"
        >
            <h3 class="player-settings__heading" [id]="headingId('audio')">
                <span
                    class="player-settings__dot player-settings__dot--cyan"
                    aria-hidden="true"
                ></span>
                {{ 'EMBEDDED_MPV.PLAYER.AUDIO_TRACKS' | translate }}
            </h3>
            <div
                class="player-settings__options"
                appSettingsRadioGroup
                [attr.aria-labelledby]="headingId('audio')"
            >
                @for (track of state().audioTracks; track track.id) {
                    <button
                        type="button"
                        class="player-settings__option"
                        [appSettingsRadio]="track.selected"
                        [class.player-settings__option--selected]="
                            track.selected
                        "
                        (click)="selection().audioTrack(track.id)"
                    >
                        <span>{{ track.label }}</span>
                        @if (track.selected) {
                            <mat-icon>check</mat-icon>
                        }
                    </button>
                }
            </div>
        </section>
    }

    @if (groups().subtitles) {
        <section
            class="player-settings__group"
            [class.player-settings__group--focused]="isFocused('subtitles')"
            data-group="subtitles"
            data-test-id="player-settings-subtitles"
        >
            <h3 class="player-settings__heading" [id]="headingId('subtitles')">
                <span
                    class="player-settings__dot player-settings__dot--cyan"
                    aria-hidden="true"
                ></span>
                {{ 'EMBEDDED_MPV.PLAYER.SUBTITLES' | translate }}
            </h3>
            @if (state().subtitleTracks.length > 0) {
                <div
                    class="player-settings__options"
                    appSettingsRadioGroup
                    [attr.aria-labelledby]="headingId('subtitles')"
                >
                    @if (capabilities().subtitles) {
                        <button
                            type="button"
                            class="player-settings__option player-settings__option--default"
                            [appSettingsRadio]="!state().subtitlesEnabled"
                            [class.player-settings__option--selected]="
                                !state().subtitlesEnabled
                            "
                            (click)="selection().subtitleTrack(-1)"
                        >
                            <span>{{
                                'EMBEDDED_MPV.PLAYER.SUBTITLES_OFF' | translate
                            }}</span>
                            @if (!state().subtitlesEnabled) {
                                <mat-icon>check</mat-icon>
                            }
                        </button>
                    }
                    @for (track of state().subtitleTracks; track track.id) {
                        <button
                            type="button"
                            class="player-settings__option"
                            [appSettingsRadio]="track.selected"
                            [class.player-settings__option--selected]="
                                track.selected
                            "
                            (click)="selection().subtitleTrack(track.id)"
                        >
                            <span>{{ track.label }}</span>
                            @if (track.selected) {
                                <mat-icon>check</mat-icon>
                            }
                        </button>
                    }
                </div>
            }
            @if (capabilities().externalSubtitles) {
                <!-- An action, not a choice: kept out of the radio group. -->
                <button
                    type="button"
                    class="player-settings__option player-settings__option--action"
                    data-test-id="player-controls-load-subtitle"
                    (click)="loadExternalSubtitle()"
                >
                    <span>{{
                        'EMBEDDED_MPV.PLAYER.LOAD_SUBTITLE_FILE' | translate
                    }}</span>
                    <mat-icon>upload_file</mat-icon>
                </button>
            }

            @if (capabilities().subtitleDelay) {
                <div
                    class="player-settings__subsection"
                    data-test-id="player-controls-subtitle-delay"
                >
                    <h4
                        class="player-settings__subheading"
                        [id]="headingId('subtitle-delay')"
                    >
                        {{ 'EMBEDDED_MPV.PLAYER.SUBTITLE_DELAY' | translate }}
                    </h4>
                    <div
                        class="player-settings__delay-row"
                        role="group"
                        [attr.aria-labelledby]="headingId('subtitle-delay')"
                    >
                        <button
                            mat-icon-button
                            type="button"
                            (click)="
                                subtitleSettings().adjustDelay(
                                    -subtitleDelayStep
                                )
                            "
                            [attr.aria-label]="
                                'EMBEDDED_MPV.PLAYER.SUBTITLE_DELAY_DECREASE'
                                    | translate
                            "
                            [matTooltip]="
                                'EMBEDDED_MPV.PLAYER.SUBTITLE_DELAY_DECREASE'
                                    | translate
                            "
                        >
                            <mat-icon>remove</mat-icon>
                        </button>
                        <span
                            class="player-settings__delay-value"
                            aria-live="polite"
                            >{{
                                subtitleDelayLabel(state().subtitleDelaySeconds)
                            }}</span
                        >
                        <button
                            mat-icon-button
                            type="button"
                            (click)="
                                subtitleSettings().adjustDelay(
                                    subtitleDelayStep
                                )
                            "
                            [attr.aria-label]="
                                'EMBEDDED_MPV.PLAYER.SUBTITLE_DELAY_INCREASE'
                                    | translate
                            "
                            [matTooltip]="
                                'EMBEDDED_MPV.PLAYER.SUBTITLE_DELAY_INCREASE'
                                    | translate
                            "
                        >
                            <mat-icon>add</mat-icon>
                        </button>
                        <button
                            mat-icon-button
                            type="button"
                            [disabled]="state().subtitleDelaySeconds === 0"
                            (click)="subtitleSettings().resetDelay()"
                            [attr.aria-label]="
                                'EMBEDDED_MPV.PLAYER.SUBTITLE_DELAY_RESET'
                                    | translate
                            "
                            [matTooltip]="
                                'EMBEDDED_MPV.PLAYER.SUBTITLE_DELAY_RESET'
                                    | translate
                            "
                        >
                            <mat-icon>restart_alt</mat-icon>
                        </button>
                    </div>
                </div>
            }

            @if (capabilities().subtitleStyle) {
                <div
                    class="player-settings__subsection"
                    data-test-id="player-controls-subtitle-style"
                >
                    <h4
                        class="player-settings__subheading"
                        [id]="headingId('subtitle-size')"
                    >
                        {{ 'EMBEDDED_MPV.PLAYER.SUBTITLE_SIZE' | translate }}
                    </h4>
                    <div
                        class="player-settings__seg"
                        appSettingsRadioGroup
                        [attr.aria-labelledby]="headingId('subtitle-size')"
                    >
                        @for (
                            preset of subtitleSizePresets;
                            track preset.value
                        ) {
                            <button
                                type="button"
                                class="player-settings__seg-item"
                                [appSettingsRadio]="
                                    preset.value ===
                                    state().subtitleStyle.sizePercent
                                "
                                [class.player-settings__seg-item--selected]="
                                    preset.value ===
                                    state().subtitleStyle.sizePercent
                                "
                                (click)="
                                    subtitleSettings().setSize(preset.value)
                                "
                            >
                                {{ preset.label }}
                            </button>
                        }
                    </div>
                    <h4
                        class="player-settings__subheading"
                        [id]="headingId('subtitle-color')"
                    >
                        {{ 'EMBEDDED_MPV.PLAYER.SUBTITLE_COLOR' | translate }}
                    </h4>
                    <div
                        class="player-settings__swatches"
                        appSettingsRadioGroup
                        [attr.aria-labelledby]="headingId('subtitle-color')"
                    >
                        @for (
                            preset of subtitleColorPresets;
                            track preset.label
                        ) {
                            <button
                                type="button"
                                class="player-settings__swatch"
                                [appSettingsRadio]="
                                    preset.value === state().subtitleStyle.color
                                "
                                [class.player-settings__swatch--default]="
                                    preset.value === null
                                "
                                [class.player-settings__swatch--selected]="
                                    preset.value === state().subtitleStyle.color
                                "
                                [style.--swatch-color]="preset.value"
                                [attr.aria-label]="preset.label | translate"
                                [matTooltip]="preset.label | translate"
                                (click)="
                                    subtitleSettings().setColor(preset.value)
                                "
                            ></button>
                        }
                    </div>
                    <h4
                        class="player-settings__subheading"
                        [id]="headingId('subtitle-outline')"
                    >
                        Outline ({{ state().subtitleStyle.outlineWidth }}px)
                    </h4>
                    <div class="player-settings__slider-row">
                        <input
                            type="range"
                            [min]="subtitleOutlineMin"
                            [max]="subtitleOutlineMax"
                            [step]="subtitleOutlineStep"
                            [value]="state().subtitleStyle.outlineWidth"
                            [attr.aria-labelledby]="
                                headingId('subtitle-outline')
                            "
                            (input)="
                                subtitleSettings().setOutlineWidth(
                                    +$any($event.target).value
                                )
                            "
                        />
                    </div>
                    <h4
                        class="player-settings__subheading"
                        [id]="headingId('subtitle-horizontal-align')"
                    >
                        Horizontal Align
                    </h4>
                    <div
                        class="player-settings__seg"
                        appSettingsRadioGroup
                        [attr.aria-labelledby]="
                            headingId('subtitle-horizontal-align')
                        "
                    >
                        @for (
                            preset of subtitleHorizontalAlignPresets;
                            track preset.value
                        ) {
                            <button
                                type="button"
                                class="player-settings__seg-item"
                                [appSettingsRadio]="
                                    preset.value ===
                                    state().subtitleStyle.horizontalAlign
                                "
                                [class.player-settings__seg-item--selected]="
                                    preset.value ===
                                    state().subtitleStyle.horizontalAlign
                                "
                                (click)="
                                    subtitleSettings().setHorizontalAlign(
                                        preset.value
                                    )
                                "
                            >
                                {{ preset.label }}
                            </button>
                        }
                    </div>
                    <h4
                        class="player-settings__subheading"
                        [id]="headingId('subtitle-vertical-offset')"
                    >
                        Vertical Offset ({{
                            state().subtitleStyle.horizontalOffsetPercent
                        }}%)
                    </h4>
                    <div class="player-settings__slider-row">
                        <input
                            type="range"
                            [min]="subtitleVerticalOffsetMin"
                            [max]="subtitleVerticalOffsetMax"
                            step="5"
                            [value]="
                                state().subtitleStyle.horizontalOffsetPercent
                            "
                            [attr.aria-labelledby]="
                                headingId('subtitle-vertical-offset')
                            "
                            (input)="
                                subtitleSettings().setHorizontalOffsetPercent(
                                    +$any($event.target).value
                                )
                            "
                        />
                    </div>
                </div>
            }
        </section>
    }

    @if (groups().quality) {
        <section
            class="player-settings__group"
            [class.player-settings__group--focused]="isFocused('quality')"
            data-group="quality"
            data-test-id="player-settings-quality"
        >
            <h3 class="player-settings__heading" [id]="headingId('quality')">
                <span
                    class="player-settings__dot player-settings__dot--violet"
                    aria-hidden="true"
                ></span>
                {{ 'EMBEDDED_MPV.PLAYER.QUALITY' | translate }}
            </h3>
            <div
                class="player-settings__options"
                appSettingsRadioGroup
                [attr.aria-labelledby]="headingId('quality')"
            >
                <button
                    type="button"
                    class="player-settings__option player-settings__option--default"
                    [appSettingsRadio]="state().qualityAutoEnabled"
                    [class.player-settings__option--selected]="
                        state().qualityAutoEnabled
                    "
                    (click)="selection().qualityLevel(-1)"
                >
                    <span>{{
                        'EMBEDDED_MPV.PLAYER.QUALITY_AUTO' | translate
                    }}</span>
                    @if (state().qualityAutoEnabled) {
                        <mat-icon>check</mat-icon>
                    }
                </button>
                @for (level of state().qualityLevels; track level.id) {
                    <button
                        type="button"
                        class="player-settings__option"
                        [appSettingsRadio]="level.selected"
                        [class.player-settings__option--selected]="
                            level.selected
                        "
                        (click)="selection().qualityLevel(level.id)"
                    >
                        <span>{{ level.label }}</span>
                        @if (level.selected) {
                            <mat-icon>check</mat-icon>
                        }
                    </button>
                }
            </div>
        </section>
    }

    @if (groups().speed) {
        <section
            class="player-settings__group"
            [class.player-settings__group--focused]="isFocused('speed')"
            data-group="speed"
            data-test-id="player-settings-speed"
        >
            <h3 class="player-settings__heading" [id]="headingId('speed')">
                <span
                    class="player-settings__dot player-settings__dot--violet"
                    aria-hidden="true"
                ></span>
                {{ 'EMBEDDED_MPV.PLAYER.PLAYBACK_SPEED' | translate }}
            </h3>
            <div
                class="player-settings__seg"
                appSettingsRadioGroup
                [attr.aria-labelledby]="headingId('speed')"
            >
                @for (preset of state().speedPresets; track preset.value) {
                    <button
                        type="button"
                        class="player-settings__seg-item"
                        [appSettingsRadio]="
                            preset.value === state().playbackSpeed
                        "
                        [class.player-settings__seg-item--default]="
                            preset.value === 1
                        "
                        [class.player-settings__seg-item--selected]="
                            preset.value === state().playbackSpeed
                        "
                        (click)="selection().speed(preset.value)"
                    >
                        {{ preset.label }}
                    </button>
                }
            </div>
        </section>
    }

    @if (groups().aspect) {
        <section
            class="player-settings__group"
            [class.player-settings__group--focused]="isFocused('aspect')"
            data-group="aspect"
            data-test-id="player-settings-aspect"
        >
            <h3 class="player-settings__heading" [id]="headingId('aspect')">
                <span
                    class="player-settings__dot player-settings__dot--neutral"
                    aria-hidden="true"
                ></span>
                {{ 'EMBEDDED_MPV.PLAYER.ASPECT_RATIO' | translate }}
            </h3>
            <div
                class="player-settings__seg"
                appSettingsRadioGroup
                [attr.aria-labelledby]="headingId('aspect')"
            >
                @for (preset of state().aspectPresets; track preset.value) {
                    <button
                        type="button"
                        class="player-settings__seg-item"
                        [appSettingsRadio]="
                            preset.value === state().aspectRatio
                        "
                        [class.player-settings__seg-item--default]="
                            preset.value === defaultAspect()
                        "
                        [class.player-settings__seg-item--selected]="
                            preset.value === state().aspectRatio
                        "
                        (click)="selection().aspect(preset.value)"
                    >
                        {{
                            preset.value === 'no'
                                ? ('EMBEDDED_MPV.PLAYER.ASPECT_DEFAULT'
                                  | translate)
                                : preset.label
                        }}
                    </button>
                }
            </div>
        </section>
    }
</div>
