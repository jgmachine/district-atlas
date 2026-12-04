/**
 * Poster typesetting. Text on the poster is set with the fonts' own metrics and
 * emitted as vector outlines, so the preview, the SVG, the PDF and the PNG are
 * identical and no font has to be embedded or installed at the print shop.
 * The trade-off is that text in the exported PDF is not selectable.
 */
import * as opentypeModule from 'opentype.js';

// Bundlers resolve the package's ES module; Node resolves its CommonJS build, where the API sits on `default`.
const opentype: typeof opentypeModule =
  'parse' in opentypeModule
    ? opentypeModule
    : (opentypeModule as unknown as { default: typeof opentypeModule }).default;

export const FONT_KEYS = [
  'cond-regular',
  'cond-medium',
  'cond-semibold',
  'cond-italic',
  'sans-regular',
  'sans-medium',
  'mono',
] as const;
export type FontKey = (typeof FONT_KEYS)[number];
export type FontBuffers = Record<FontKey, ArrayBuffer>;

export type TextOptions = {
  font: FontKey;
  size: number;
  /** Extra space between letters, in em. */
  tracking?: number;
  anchor?: 'start' | 'middle' | 'end';
};

const fmt = (value: number): string => String(Math.round(value * 100) / 100);

const SUBSTITUTIONS: Record<string, string> = {
  '‘': "'",
  '’': "'",
  '“': '"',
  '”': '"',
  '→': '>',
  '‐': '-',
  '‑': '-',
  ' ': ' ',
};

export class Typesetter {
  private readonly fonts: Record<FontKey, opentypeModule.Font>;

  constructor(buffers: FontBuffers) {
    this.fonts = Object.fromEntries(
      FONT_KEYS.map((key) => [key, opentype.parse(buffers[key])]),
    ) as Record<FontKey, opentypeModule.Font>;
  }

  /** Replaces characters the font cannot draw; returns null if the text would be mangled. */
  prepare(text: string, font: FontKey): string | null {
    const face = this.fonts[font];
    let out = '';
    let missing = 0;
    for (const char of text.normalize('NFC')) {
      const candidate = SUBSTITUTIONS[char] ?? char;
      if (candidate === ' ' || face.charToGlyphIndex(candidate) > 0) out += candidate;
      else {
        const plain = candidate.normalize('NFKD').replace(/[̀-ͯ]/g, '');
        if (plain && [...plain].every((c) => face.charToGlyphIndex(c) > 0)) out += plain;
        else missing += 1;
      }
    }
    return missing > 0 && missing / Math.max(1, text.length) > 0.2 ? null : out;
  }

  width(text: string, options: TextOptions): number {
    return this.fonts[options.font].getAdvanceWidth(text, options.size, {
      letterSpacing: options.tracking ?? 0,
    } as opentypeModule.RenderOptions);
  }

  /** Cap height in output units, for vertical centring. */
  capHeight(options: Pick<TextOptions, 'font' | 'size'>): number {
    const face = this.fonts[options.font];
    const cap = (face.tables.os2 as { sCapHeight?: number } | undefined)?.sCapHeight ?? 700;
    return (cap / face.unitsPerEm) * options.size;
  }

  /** SVG path data for text whose baseline starts (or centres, or ends) at x, y. */
  outline(text: string, x: number, y: number, options: TextOptions): { d: string; width: number } {
    const width = this.width(text, options);
    const startX =
      options.anchor === 'middle' ? x - width / 2 : options.anchor === 'end' ? x - width : x;
    const path = this.fonts[options.font].getPath(text, startX, y, options.size, {
      letterSpacing: options.tracking ?? 0,
    } as opentypeModule.RenderOptions);
    // Serialised here instead of with the library's toPathData(), which can emit NaN when rounding.
    let d = '';
    for (const command of path.commands) {
      if (command.type === 'M') d += `M${fmt(command.x)} ${fmt(command.y)}`;
      else if (command.type === 'L') d += `L${fmt(command.x)} ${fmt(command.y)}`;
      else if (command.type === 'Q')
        d += `Q${fmt(command.x1)} ${fmt(command.y1)} ${fmt(command.x)} ${fmt(command.y)}`;
      else if (command.type === 'C')
        d += `C${fmt(command.x1)} ${fmt(command.y1)} ${fmt(command.x2)} ${fmt(command.y2)} ${fmt(command.x)} ${fmt(command.y)}`;
      else d += 'Z';
    }
    return { d, width };
  }
}
