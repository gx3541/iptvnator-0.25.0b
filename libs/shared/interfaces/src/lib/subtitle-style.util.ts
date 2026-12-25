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