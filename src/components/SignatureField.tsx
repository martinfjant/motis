import { useRouter } from "@tanstack/react-router";
import {
	useEffect,
	useId,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import type SignaturePadType from "signature_pad";
import type { PointGroup } from "signature_pad";
import {
	MAX_TYPED_LENGTH,
	TypedSignatureError,
	typedSignature,
} from "#/typed-signature";
import { Button } from "./Button";
import { Radio } from "./Choice";
import { Field, Input } from "./Field";
import { QrCode } from "./QrCode";
import { Signature } from "./Signature";

/**
 * A signature, drawn with mouse, finger or pen, or typed with the keyboard
 * and written in a handwriting font, for those who can't draw. Either way it
 * is reported as SVG (vector, so it is sharp in print and its ink can follow
 * dark mode), or null while there is none. The server reads it strictly and
 * stores its own clean copy.
 *
 * With mobileUrl there is a third way: a QR code that opens the page on a
 * phone, where drawing with a finger is easier. It isn't offered on a touch
 * screen, which can already draw well.
 */
export function SignatureField({
	label,
	onChange,
	mobileUrl,
	onMobile,
}: {
	/** Said above the field, whichever way of signing is chosen. */
	label: string;
	onChange: (signature: string | null) => void;
	/** Where the phone signs (this page); without it, no "Öppna på mobil". */
	mobileUrl?: string;
	/** Told when "Öppna på mobil" is chosen or left, so the page can hide its submit button. */
	onMobile?: (mobile: boolean) => void;
}) {
	const [mode, setMode] = useState<Mode>("draw");
	const name = useId();
	const choose = (next: Mode) => {
		setMode(next);
		onChange(null); // a new way starts empty
		onMobile?.(next === "mobile");
	};
	return (
		// One column: the choice, the field and everything under it share
		// its width, so their edges line up.
		<div className="w-full max-w-2xl space-y-5">
			<p>{label}</p>
			<fieldset>
				<legend className="mb-2">Hur vill du signera?</legend>
				{/* Side by side; one above the other on narrow screens. */}
				<div
					className={`grid gap-2 ${mobileUrl ? "sm:grid-cols-3 pointer-coarse:sm:grid-cols-2" : "sm:grid-cols-2"}`}
				>
					<Radio
						name={name}
						icon="pen-tool"
						label="Rita"
						checked={mode === "draw"}
						onChange={() => choose("draw")}
					/>
					<Radio
						name={name}
						icon="keyboard"
						label="Skriv"
						checked={mode === "type"}
						onChange={() => choose("type")}
					/>
					{mobileUrl && (
						// Not on touch screens: they draw well already.
						<span className="pointer-coarse:hidden">
							<Radio
								name={name}
								icon="smartphone"
								label="Öppna på mobil"
								checked={mode === "mobile"}
								onChange={() => choose("mobile")}
							/>
						</span>
					)}
				</div>
			</fieldset>
			{mode === "draw" && <DrawnSignature onChange={onChange} />}
			{mode === "type" && <TypedSignature onChange={onChange} />}
			{mode === "mobile" && mobileUrl && <MobileHandoff url={mobileUrl} />}
		</div>
	);
}

type Mode = "draw" | "type" | "mobile";

/** How often the page checks whether the phone has signed. */
const MOBILE_CHECK_MS = 4000;

/**
 * A QR code that opens the signing on a phone. Meanwhile this page checks
 * now and then, so it shows the answer once it is given on the phone.
 */
function MobileHandoff({ url }: { url: string }) {
	const router = useRouter();
	useEffect(() => {
		const timer = setInterval(() => router.invalidate(), MOBILE_CHECK_MS);
		return () => clearInterval(timer);
	}, [router]);
	return (
		<div className="space-y-3">
			<p>
				Skanna koden med mobilens kamera. Sidan öppnas där, och du signerar med
				fingret. Den här sidan visar ditt svar när du är klar.
			</p>
			<QrCode value={url} label="QR-kod till signeringen" />
			<p className="text-muted">
				Länken är personlig: visa inte koden för någon annan.
			</p>
		</div>
	);
}

/**
 * Typing the name, shown as it will look: in the handwriting font, as the
 * outlines that are stored.
 */
function TypedSignature({
	onChange,
}: {
	onChange: (signature: string | null) => void;
}) {
	const [preview, setPreview] = useState<string | null>(null);
	const [problem, setProblem] = useState<string | null>(null);
	const latest = useRef("");

	async function update(text: string) {
		latest.current = text;
		try {
			const svg = await typedSignature(text);
			if (latest.current !== text) return; // typed on meanwhile
			setProblem(null);
			setPreview(svg);
			onChange(svg);
		} catch (err) {
			if (latest.current !== text) return;
			setPreview(null);
			onChange(null);
			setProblem(
				err instanceof TypedSignatureError
					? err.message
					: "Handstilen kunde inte hämtas. Försök igen, eller rita signaturen.",
			);
		}
	}

	return (
		<div className="space-y-3">
			<Field label="Skriv ditt namn">
				<Input
					autoComplete="name"
					maxLength={MAX_TYPED_LENGTH}
					onChange={(e) => update(e.currentTarget.value)}
				/>
			</Field>
			{problem && <p className="font-medium">{problem}</p>}
			{/* What will be stored, on white like the drawing field. */}
			<div
				aria-live="polite"
				className={`flex ${FIELD_HEIGHT} w-full items-center justify-center rounded-lg border border-line-strong bg-white px-4 text-stone-900`}
			>
				{preview ? (
					<Signature stored={preview} name="förhandsvisning" />
				) : (
					<span className="text-stone-500">Din signatur visas här.</span>
				)}
			</div>
		</div>
	);
}

/** Drawing the signature with signature_pad. */
function DrawnSignature({
	onChange,
}: {
	onChange: (signature: string | null) => void;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const pad = useRef<SignaturePadType | null>(null);
	const labelId = useId();
	const report = useRef(onChange);
	report.current = onChange;
	// On a phone turned sideways the field fills the screen. It is then
	// drawn at the top of the page (a portal): inside the frosted cards a
	// fixed element would only fill the card. The drawing is carried over.
	const fullscreen = useMediaQuery(FULLSCREEN_QUERY);
	const kept = useRef<{
		data: PointGroup[];
		width: number;
		height: number;
	} | null>(null);

	// biome-ignore lint/correctness/useExhaustiveDependencies: moving to or from full screen makes a new canvas, so the pad starts again on it
	useEffect(() => {
		const element = canvas.current;
		if (!element) return;
		let cancelled = false;
		let observer: ResizeObserver | undefined;
		let size = {
			width: kept.current?.width ?? 0,
			height: kept.current?.height ?? 0,
		};

		// Loaded in the browser only: it draws on a canvas.
		import("signature_pad").then(({ default: SignaturePad }) => {
			if (cancelled) return;
			const signaturePad = new SignaturePad(element, {
				penColor: "#1c1917",
				minWidth: 0.8,
				maxWidth: 2.6,
			});
			pad.current = signaturePad;
			signaturePad.addEventListener("endStroke", () =>
				report.current(signaturePad.toSVG()),
			);

			// Sharp on high-resolution screens. Resizing (and moving to full
			// screen and back) clears the canvas, so the drawing is put back,
			// scaled to the new size and kept on the line.
			let data = kept.current?.data ?? [];
			const resize = () => {
				const width = element.offsetWidth;
				const height = element.offsetHeight;
				if (!width || !height) return; // hidden
				const ratio = Math.max(window.devicePixelRatio || 1, 1);
				if (size.width)
					data = signaturePad.isEmpty() ? data : signaturePad.toData();
				const scale = size.width
					? Math.min(width / size.width, height / size.height)
					: 1;
				const lineFrom = size.height * LINE_AT;
				const lineTo = height * LINE_AT;
				const moved = data.map((group) => ({
					...group,
					points: group.points.map((p) => ({
						...p,
						x: LINE_INSET + (p.x - LINE_INSET) * scale,
						y: lineTo + (p.y - lineFrom) * scale,
					})),
				}));
				element.width = width * ratio;
				element.height = height * ratio;
				element.getContext("2d")?.scale(ratio, ratio);
				signaturePad.clear();
				signaturePad.fromData(moved);
				data = moved;
				size = { width, height };
				// The stored drawing follows the new size.
				if (!signaturePad.isEmpty()) report.current(signaturePad.toSVG());
			};
			resize();
			observer = new ResizeObserver(resize);
			observer.observe(element);
		});

		return () => {
			cancelled = true;
			observer?.disconnect();
			// Keep the drawing for the field that takes over.
			if (pad.current) kept.current = { data: pad.current.toData(), ...size };
			pad.current?.off();
			pad.current = null;
		};
	}, [fullscreen]);

	const clear = () => {
		pad.current?.clear();
		kept.current = null;
		report.current(null);
	};

	const field = (
		<div
			className={
				fullscreen
					? "fixed inset-0 z-50 h-dvh w-full bg-white text-stone-900"
					: `relative ${FIELD_HEIGHT} w-full overflow-hidden rounded-lg border border-line-strong bg-white text-stone-900`
			}
		>
			<canvas
				ref={canvas}
				aria-labelledby={labelId}
				className="block h-full w-full touch-none"
			/>
			{/* The line to sign on, with a cross at its start. Only a guide:
			    it isn't part of the signature. */}
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-x-6 top-[72%] border-t-2 border-stone-300"
			>
				<span className="absolute -top-7 -left-1 text-xl text-stone-400">
					×
				</span>
			</div>
			{/* Rensa in the corner; on full screen with what to do next. */}
			<div className="absolute inset-x-0 top-0 flex items-center justify-end gap-3 p-2">
				{fullscreen && (
					<p className="mr-auto pl-1 text-stone-600">
						Rita din signatur. Vänd tillbaka telefonen när du är klar.
					</p>
				)}
				<Button icon="eraser" onClick={clear}>
					Rensa
				</Button>
			</div>
		</div>
	);

	return (
		<div className="space-y-1.5">
			<p id={labelId}>Rita din signatur med musen, fingret eller en penna.</p>
			{fullscreen ? createPortal(field, document.body) : field}
			<p className="hidden text-muted pointer-coarse:portrait:block">
				Vänd telefonen på sidan för en större yta.
			</p>
		</div>
	);
}

/** A touch screen turned sideways: the drawing field fills it. */
const FULLSCREEN_QUERY = "(pointer: coarse) and (orientation: landscape)";

/** Whether a media query matches; false on the server. */
function useMediaQuery(query: string): boolean {
	return useSyncExternalStore(
		(onChange) => {
			const list = window.matchMedia(query);
			list.addEventListener("change", onChange);
			return () => list.removeEventListener("change", onChange);
		},
		() => window.matchMedia(query).matches,
		() => false,
	);
}

/** The drawing field and the typed preview: the same size. */
const FIELD_HEIGHT = "h-48";

/** Where the line to sign on is: this far down the field. */
const LINE_AT = 0.72;
/** How far in from the sides it starts (inset-x-6). */
const LINE_INSET = 24;
