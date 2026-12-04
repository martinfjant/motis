import latinUrl from "@fontsource/dancing-script/files/dancing-script-latin-400-normal.woff?url";
import latinExtUrl from "@fontsource/dancing-script/files/dancing-script-latin-ext-400-normal.woff?url";
import type { Font, Glyph, Path } from "opentype.js";
import { writeSignature } from "./signature";

// A signature typed with the keyboard, for those who can't draw one: the
// name written in a handwriting font (Dancing Script, SIL Open Font
// License) and turned into the letters' outlines, so it is stored and shown
// as SVG just like a drawn one (see signature.ts). Browser only: the font
// files are fetched from this site and read with opentype.js.

/** The longest name that can be typed as a signature. */
export const MAX_TYPED_LENGTH = 60;

/** Letter height, in the units of the SVG. */
const SIZE = 64;
/** Space around the letters. */
const PAD = 8;

let fonts: Promise<Font[]> | undefined;

/** The font, in two parts: ordinary letters (with å, ä, ö), and other Latin ones. */
function loadFonts(): Promise<Font[]> {
	fonts ??= Promise.all([
		import("opentype.js"),
		...[latinUrl, latinExtUrl].map((url) =>
			fetch(url).then((r) => {
				if (!r.ok) throw new Error("Handstilen kunde inte hämtas.");
				return r.arrayBuffer();
			}),
		),
	])
		.then(([opentype, ...files]) => files.map((file) => opentype.parse(file)))
		.catch((err) => {
			fonts = undefined; // try again next time
			throw err;
		});
	return fonts;
}

export class TypedSignatureError extends Error {}

/**
 * A letter's outline as SVG path data, written here rather than with
 * opentype.js's toPathData, which in version 2.0 writes NaN for some
 * letters (e, g in Dancing Script) although the outline itself is fine.
 */
function pathData(path: Path): string {
	const n = (v: number) => String(Math.round(v * 100) / 100);
	return path.commands
		.map((c) => {
			switch (c.type) {
				case "M":
				case "L":
					return `${c.type}${n(c.x)} ${n(c.y)}`;
				case "Q":
					return `Q${n(c.x1)} ${n(c.y1)} ${n(c.x)} ${n(c.y)}`;
				case "C":
					return `C${n(c.x1)} ${n(c.y1)} ${n(c.x2)} ${n(c.y2)} ${n(c.x)} ${n(c.y)}`;
				default:
					return "Z";
			}
		})
		.join("");
}

/**
 * The name as a signature: clean SVG with the letters' outlines, or null for
 * an empty name. Throws TypedSignatureError for a letter the handwriting
 * doesn't have.
 */
export async function typedSignature(name: string): Promise<string | null> {
	const text = name.trim().replace(/\s+/g, " ").slice(0, MAX_TYPED_LENGTH);
	if (!text) return null;
	const parts = await loadFonts();

	// Each letter from the part of the font that has it.
	const glyphs: { font: Font; glyph: Glyph }[] = [];
	for (const char of text) {
		const font = parts.find((f) => f.charToGlyph(char).index !== 0);
		if (!font)
			throw new TypedSignatureError(
				`Handstilen har inte tecknet ”${char}”. Rita signaturen i stället.`,
			);
		glyphs.push({ font, glyph: font.charToGlyph(char) });
	}

	// Lays the letters out from (x, y) on the baseline, with kerning.
	const layout = (x: number, y: number) =>
		glyphs.map(({ font, glyph }, i) => {
			const prev = glyphs[i - 1];
			const scale = SIZE / font.unitsPerEm;
			if (prev?.font === font)
				x += font.getKerningValue(prev.glyph, glyph) * scale;
			const path = glyph.getPath(x, y, SIZE);
			x += (glyph.advanceWidth ?? 0) * scale;
			return path;
		});

	// Measure first, then place the letters so the outlines start at PAD.
	const box = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
	for (const path of layout(0, 0)) {
		const b = path.getBoundingBox();
		if (b.x1 === b.x2) continue; // a space has no outline
		box.x1 = Math.min(box.x1, b.x1);
		box.y1 = Math.min(box.y1, b.y1);
		box.x2 = Math.max(box.x2, b.x2);
		box.y2 = Math.max(box.y2, b.y2);
	}
	if (!Number.isFinite(box.x1)) return null;
	const d = layout(PAD - box.x1, PAD - box.y1)
		.map(pathData)
		.join("");
	const round = (n: number) => Math.ceil(n);
	return writeSignature({
		width: round(box.x2 - box.x1 + 2 * PAD),
		height: round(box.y2 - box.y1 + 2 * PAD),
		parts: [{ kind: "outline", d }],
	});
}
