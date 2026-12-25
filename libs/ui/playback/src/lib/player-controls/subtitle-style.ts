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