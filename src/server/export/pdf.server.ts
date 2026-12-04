import { createRequire } from "node:module";
import { dirname } from "node:path";
import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import { isSvgSignature } from "#/signature";
import { formatInstant } from "../../meeting-time";
import { ROLE_LABEL } from "../items";
import {
	attachmentLabel,
	type Block,
	historyLines,
	meetingLines,
	type ProtocolDocument,
} from "./document.server";

// The protocol as a PDF, made with pdfmake on the server. pdfmake reads its
// fonts (Roboto, which has å, ä and ö) from its own package folder, so it is
// kept out of the bundle (see vite.config.ts) and only allowed to read
// there; it never fetches anything from the network.

const require = createRequire(import.meta.url);

type Pdfmake = typeof import("pdfmake");
let pdfmake: Pdfmake | undefined;

function loadPdfmake(): Pdfmake {
	if (pdfmake) return pdfmake;
	const lib = require("pdfmake") as Pdfmake;
	const fonts = require("pdfmake/fonts/Roboto") as {
		Roboto: { normal: string };
	};
	const fontDir = dirname(fonts.Roboto.normal);
	lib.addFonts(fonts);
	lib.setUrlAccessPolicy(() => false);
	lib.setLocalAccessPolicy((path) => path.startsWith(fontDir));
	pdfmake = lib;
	return lib;
}

const GREY = "#57534e";

function paragraphs(text: string): Content[] {
	return text
		.split(/\n{2,}/)
		.filter((p) => p.trim())
		.map((p) => ({ text: p.trim(), margin: [0, 0, 0, 4] }));
}

function block(b: Block): Content[] {
	switch (b.kind) {
		case "text":
			return paragraphs(b.text);
		case "value":
			return [
				{
					text: [`${b.label}: `, { text: b.value, bold: true }],
					margin: [0, 0, 0, 4],
				},
			];
		case "list":
			return [
				{ text: b.label, margin: [0, 0, 0, 2] },
				// A copy: pdfmake fills in the list it is given.
				{ ul: [...b.items], margin: [8, 0, 0, 4] },
			];
		case "quote":
			return [
				{ text: b.label, margin: [0, 0, 0, 2] },
				{
					stack: paragraphs(b.text),
					margin: [12, 0, 0, 4],
					italics: true,
				},
			];
	}
}

function definition(
	doc: ProtocolDocument,
	withAttachments: boolean,
): TDocumentDefinitions {
	const boardLine: Content = {
		text: doc.boardName,
		color: GREY,
		margin: [0, 0, 0, 4],
	};
	const content: Content[] = [
		// The board's logo, if it has one, beside its name.
		doc.logo
			? {
					columns: [
						{
							image: `data:image/png;base64,${Buffer.from(doc.logo).toString("base64")}`,
							fit: [56, 56],
							width: 64,
						},
						{ ...boardLine, margin: [0, 20, 0, 0] },
					],
					margin: [0, 0, 0, 8],
				}
			: boardLine,
		{ text: `Protokoll: ${doc.title}`, style: "h1" },
	];
	const details = meetingLines(doc);
	if (details.length)
		content.push({
			table: {
				body: details.map((d) => [{ text: d.label, color: GREY }, d.value]),
			},
			layout: "noBorders",
			margin: [0, 0, 0, 8],
		});

	doc.points.forEach((point, i) => {
		content.push({
			// A point's heading stays with what follows it.
			stack: [
				{ text: `${i + 1}. ${point.title}`, style: "h2" },
				...(point.description.trim()
					? [{ stack: paragraphs(point.description), color: GREY }]
					: []),
				...point.blocks.flatMap(block),
				...(point.attachments.length > 0
					? [
							{
								text: `Bilagor: ${point.attachments.map(attachmentLabel).join(", ")}`,
								color: GREY,
								margin: [0, 0, 0, 4] as [number, number, number, number],
							},
						]
					: []),
			],
			unbreakable: point.blocks.length < 6,
		});
	});

	if (doc.attachments.length > 0)
		content.push(
			{ text: "Bilagor", style: "h2" },
			{
				text: withAttachments
					? "Bilagorna följer efter protokollet, i den här ordningen."
					: "Bilagorna finns som egna filer och ingår inte i den här PDF:en.",
				margin: [0, 0, 0, 4],
			},
			{ ul: doc.attachments.map(attachmentLabel) },
		);

	content.push(
		{ text: "Historik", style: "h2" },
		{ ul: historyLines(doc), color: GREY },
	);

	if (doc.justering)
		content.push({
			stack: [
				{ text: "Justering", style: "h2" },
				{ text: "Protokollet är justerat av:", margin: [0, 0, 0, 8] },
				{
					columns: doc.justering.reviewers.map((r) => ({
						width: 140,
						stack: [
							r.signature
								? isSvgSignature(r.signature)
									? { svg: r.signature, fit: [140, 55] }
									: { image: r.signature, fit: [140, 55] }
								: { text: " ", margin: [0, 0, 0, 40] },
							{
								canvas: [
									{
										type: "line",
										x1: 0,
										y1: 2,
										x2: 140,
										y2: 2,
										lineWidth: 0.5,
										lineColor: GREY,
									},
								],
							},
							{ text: r.name, margin: [0, 4, 0, 0] },
							{ text: ROLE_LABEL[r.role], color: GREY, fontSize: 9 },
							{
								text: `${r.signature ? "Signerat digitalt" : "Godkänt"} ${formatInstant(r.approvedAt)}`,
								color: GREY,
								fontSize: 9,
							},
						],
					})),
					columnGap: 20,
				},
			],
			unbreakable: true,
		});

	return {
		info: { title: `Protokoll: ${doc.title}`, subject: doc.boardName },
		pageSize: "A4",
		pageMargins: [56, 56, 56, 64],
		defaultStyle: { font: "Roboto", fontSize: 10.5, lineHeight: 1.25 },
		styles: {
			h1: { fontSize: 20, bold: true, margin: [0, 0, 0, 12] },
			h2: { fontSize: 13, bold: true, margin: [0, 14, 0, 4] },
		},
		footer: (page, pages) => ({
			text: `${doc.boardName} · Protokoll: ${doc.title} · Sida ${page} av ${pages}`,
			alignment: "center",
			fontSize: 8,
			color: GREY,
			margin: [56, 24, 56, 0],
		}),
		content,
	};
}

/**
 * The protocol as a PDF. With withAttachments the list of attachments says
 * they follow (see appendAttachments, which adds them).
 */
export async function protocolPdf(
	doc: ProtocolDocument,
	withAttachments = false,
): Promise<Buffer> {
	return loadPdfmake().createPdf(definition(doc, withAttachments)).getBuffer();
}
