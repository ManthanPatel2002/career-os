/**
 * Free fonts that go into every PDF. Carlito, Arimo and Tinos have the letter widths of Calibri, Arial and Times New Roman, so a
 * line breaks in the PDF where it breaks in Word. The Noto fonts stand in for signs the chosen font does not have.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const need = createRequire(__filename);
export const FONTS = {
  carlito: { label: 'Carlito (like Calibri)', word: 'Calibri', dir: '@expo-google-fonts/carlito', file: 'Carlito' },
  arimo: { label: 'Arimo (like Arial)', word: 'Arial', dir: '@expo-google-fonts/arimo', file: 'Arimo' },
  tinos: { label: 'Tinos (like Times New Roman)', word: 'Times New Roman', dir: '@expo-google-fonts/tinos', file: 'Tinos' },
} as const;
export type FontKey = keyof typeof FONTS;
const FALLBACK = {
  noto: { dir: '@expo-google-fonts/noto-sans', file: 'NotoSans' },
  devanagari: { dir: '@expo-google-fonts/noto-sans-devanagari', file: 'NotoSansDevanagari' },
  gujarati: { dir: '@expo-google-fonts/noto-sans-gujarati', file: 'NotoSansGujarati' },
} as const;
type AnyFont = FontKey | keyof typeof FALLBACK;
export type FontStyle = 'regular' | 'bold' | 'italic' | 'mono';
const STYLE = { regular: '400Regular', bold: '700Bold', italic: '400Regular_Italic' } as const;

const files = new Map<string, Buffer>();
function fontFile(font: AnyFont, style: FontStyle): Buffer {
  const f = (FONTS as any)[font] ?? (FALLBACK as any)[font];
  // Devanagari and Gujarati have no slanted style.
  const s = STYLE[style === 'mono' || (style === 'italic' && (font === 'devanagari' || font === 'gujarati')) ? 'regular' : style];
  const path = `${f.dir}/${s}/${f.file}_${s}.ttf`;
  let b = files.get(path);
  if (!b) files.set(path, (b = readFileSync(need.resolve(path))));
  return b;
}

const covered = new Map<string, Set<number>>();
/** Signs that may be written in another way when no font has them. */
const SAME: Record<string, string> = { '\u2010': '-', '\u2011': '-', '\u2212': '-', '\u202f': ' ', '\u2009': ' ', '\u200a': ' ', '\u00a0': ' ', '\u2003': ' ', '\u2002': ' ', '\u2007': ' ', '●': '•', '▪': '•', '➜': '→', '➔': '→', '⇒': '→' };
/** Characters that draw nothing. */
const SILENT = /[\u200b\u2060\ufeff\u00ad\ufe0e\ufe0f\u200e\u200f\u0000-\u0008\u000b-\u001f]/g;
const JOINS = /[\p{M}\u200c\u200d]/u;

/** One PDF's fonts: registers them when first used and finds a font for every sign. */
export class FontBook {
  private readonly known = new Set<string>();
  readonly missing = new Set<string>();
  constructor(
    private readonly doc: PDFKit.PDFDocument,
    readonly main: FontKey,
  ) {}

  name(font: AnyFont, style: FontStyle): string {
    const key = `${font}-${style}`;
    if (!this.known.has(key)) {
      this.doc.registerFont(key, fontFile(font, style));
      this.known.add(key);
    }
    return key;
  }
  private has(font: AnyFont, cp: number): boolean {
    let set = covered.get(font);
    if (!set) {
      this.doc.font(this.name(font, 'regular'));
      covered.set(font, (set = new Set<number>((this.doc as any)._font.font.characterSet)));
    }
    return set.has(cp);
  }
  /** The text cut into pieces that one font can write. Signs that no font has are left out and noted. */
  pieces(text: string, style: FontStyle): Array<{ text: string; font: string }> {
    const out: Array<{ text: string; key: AnyFont }> = [];
    const order: AnyFont[] = [this.main, 'devanagari', 'gujarati', 'noto'];
    // Code in plain characters is written in Courier, which every PDF program brings along.
    if (style === 'mono' && /^[\x20-\x7e]*$/.test(text)) return text ? [{ text, font: 'Courier' }] : [];
    for (let ch of text.normalize('NFC').replace(SILENT, '')) {
      const last = out[out.length - 1];
      // A mark or joiner stays with the letter it belongs to, a space with the word before it.
      if (last && ((JOINS.test(ch) && this.has(last.key, ch.codePointAt(0)!)) || ch === ' ')) {
        last.text += ch;
        continue;
      }
      let font = order.find((f) => this.has(f, ch.codePointAt(0)!));
      if (!font && SAME[ch]) font = order.find((f) => this.has(f, (ch = SAME[ch]!).codePointAt(0)!));
      if (!font) {
        this.missing.add(ch);
        continue;
      }
      if (last?.key === font) last.text += ch;
      else out.push({ text: ch, key: font });
    }
    return out.map((p) => ({ text: p.text, font: this.name(p.key, style) }));
  }
}

/** Ligatures are switched off for Latin fonts: "ti" as one sign is read wrongly by some programs. */
export const featuresOf = (font: string) => (/^(devanagari|gujarati)/.test(font) ? undefined : ({ liga: false, clig: false, dlig: false } as any));
