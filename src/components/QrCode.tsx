import { encode } from "uqr";

/**
 * A QR code for a link, drawn as one SVG path (no inline markup, so it fits
 * the security policy), black on white with the quiet zone around it that
 * cameras need.
 */
export function QrCode({ value, label }: { value: string; label: string }) {
	const { data, size } = encode(value, { border: 0 });
	const quiet = 4;
	const d = data
		.flatMap((row, y) =>
			row.flatMap((dark, x) =>
				dark ? [`M${x + quiet} ${y + quiet}h1v1h-1z`] : [],
			),
		)
		.join("");
	const full = size + 2 * quiet;
	return (
		<svg
			role="img"
			aria-label={label}
			viewBox={`0 0 ${full} ${full}`}
			shapeRendering="crispEdges"
			className="size-56 rounded-lg bg-white"
		>
			<path d={d} fill="#000" />
		</svg>
	);
}
