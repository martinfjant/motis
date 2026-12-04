import { readFile } from "node:fs/promises";
import { afterEach, expect, test, vi } from "vitest";
import { cleanSignature } from "./server/signature.server";
import { readSignature } from "./signature";
import { TypedSignatureError, typedSignature } from "./typed-signature";

// The font files are fetched by the browser; here they come from disk.
afterEach(() => vi.unstubAllGlobals());
function fontsFromDisk() {
	vi.stubGlobal("fetch", async (url: string) => {
		const file = url.slice(url.indexOf("/node_modules/") + 1).split("?")[0];
		const data = await readFile(file);
		return new Response(new Uint8Array(data));
	});
}

test("a typed name becomes letter outlines the server stores as they are", async () => {
	fontsFromDisk();
	const svg = await typedSignature("  Åsa  Öberg ");
	expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 \d+ \d+"/);
	const shape = readSignature(svg ?? "");
	expect(shape?.parts).toHaveLength(1);
	expect(shape?.parts[0].kind).toBe("outline");
	// Accepted, and stored the same (only the path written plainly).
	expect(readSignature(cleanSignature(svg ?? ""))).toEqual(shape);
	// Letters outside the first part of the font come from the second.
	expect(await typedSignature("Łukasz")).toMatch(/^<svg/);
	expect(await typedSignature("   ")).toBeNull();
	await expect(typedSignature("Anna ☺")).rejects.toThrow(TypedSignatureError);
});

test("outlines are read strictly", () => {
	const svg = (d: string, extra = "") =>
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><path d="${d}" fill="#000" stroke="none"${extra}/></svg>`;
	expect(readSignature(svg("M1 2L3-4Q5 6 7 8C1,2 3,4 5,6Z"))?.parts).toEqual([
		{ kind: "outline", d: "M1 2L3 -4Q5 6 7 8C1 2 3 4 5 6Z" },
	]);
	for (const bad of [
		"L1 2", // must start with a move
		"M1 2A1 1 0 0 1 3 4", // no arcs
		"M1 2l3 4", // no relative commands
		"M1 2L3", // too few numbers
		"M1 2L3 4 5", // too many
		"M1 2L3 4x",
		"M1 2L99999 4", // far outside
		"",
	])
		expect(readSignature(svg(bad)), bad).toBeNull();
	expect(readSignature(svg("M1 2L3 4Z", ' onload="x"'))).toBeNull();
});
