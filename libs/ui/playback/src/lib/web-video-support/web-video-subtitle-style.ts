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