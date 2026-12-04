import type { Client } from "@libsql/client";
import { Marked } from "marked";
import { requireSiteAdmin } from "./admin.server";
import { mailConfig } from "./config.server";
import { renderEmail } from "./mail/layout.server";
import { MailError, sendMail } from "./mail/send.server";

// Emails a site admin writes themselves at /admin/mejl, to every account,
// to the boards' administrators, or to chosen boards. They go out like the
// app's own emails (Resend, or the outbox in development), one per person,
// so nobody sees who else got it. Only accounts get them: people added to a
// board without an account never signed up for anything.

export class AdminMailError extends Error {}

export type Audience =
	| { kind: "all" }
	/** Everyone who administers at least one board. */
	| { kind: "boardAdmins" }
	| { kind: "boards"; boardIds: string[]; adminsOnly: boolean };

export type Recipient = {
	name: string;
	email: string;
	/** The board they get it through, for the mail log (chosen boards only). */
	boardId?: string;
};

/** Who would get an email sent to the audience, by name. */
export async function recipients(
	db: Client,
	audience: Audience,
): Promise<Recipient[]> {
	if (audience.kind === "all") {
		const res = await db.execute(
			"SELECT name, email FROM users ORDER BY name COLLATE NOCASE, email",
		);
		return res.rows.map((r) => ({
			name: String(r.name),
			email: String(r.email),
		}));
	}
	if (audience.kind === "boardAdmins") {
		const res = await db.execute(
			`SELECT name, email FROM users u
       WHERE EXISTS (SELECT 1 FROM board_memberships m WHERE m.user_id = u.id AND m.role = 'admin')
       ORDER BY name COLLATE NOCASE, email`,
		);
		return res.rows.map((r) => ({
			name: String(r.name),
			email: String(r.email),
		}));
	}
	const ids = [...new Set(audience.boardIds)];
	if (ids.length === 0) return [];
	// Someone in several of the boards gets one email, logged under one of them.
	const res = await db.execute({
		sql: `SELECT u.name, u.email, MIN(m.board_id) AS board_id
          FROM users u JOIN board_memberships m ON m.user_id = u.id
          WHERE m.board_id IN (${ids.map(() => "?").join(", ")})
            ${audience.adminsOnly ? "AND m.role = 'admin'" : ""}
          GROUP BY u.id ORDER BY u.name COLLATE NOCASE, u.email`,
		args: ids,
	});
	return res.rows.map((r) => ({
		name: String(r.name),
		email: String(r.email),
		boardId: String(r.board_id),
	}));
}

/** How many accounts each choice reaches, and the boards to choose from. */
export async function audienceOptions(db: Client) {
	const [all, boardAdmins, boards] = await Promise.all([
		db.execute("SELECT COUNT(*) AS n FROM users"),
		db.execute(
			"SELECT COUNT(DISTINCT user_id) AS n FROM board_memberships WHERE role = 'admin'",
		),
		db.execute(
			`SELECT b.id, b.name,
              (SELECT COUNT(*) FROM board_memberships m WHERE m.board_id = b.id) AS members,
              (SELECT COUNT(*) FROM board_memberships m WHERE m.board_id = b.id AND m.role = 'admin') AS admins
       FROM boards b ORDER BY b.name COLLATE NOCASE, b.id`,
		),
	]);
	return {
		all: Number(all.rows[0]?.n ?? 0),
		boardAdmins: Number(boardAdmins.rows[0]?.n ?? 0),
		boards: boards.rows.map((r) => ({
			id: String(r.id),
			name: String(r.name),
			members: Number(r.members),
			admins: Number(r.admins),
		})),
	};
}

const escapeHtml = (s: string) =>
	s
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");

/** Only addresses that are safe to put in an email. */
const safeUrl = (href: string) => /^(https?:|mailto:)/i.test(href.trim());

/**
 * Markdown to HTML for an email. HTML written in the text is shown as text,
 * and links and pictures must be web (or mailto) addresses, so a stolen
 * admin login can't hide anything in the emails beyond what they show.
 */
const marked = new Marked({
	gfm: true,
	breaks: true,
	renderer: {
		html({ text }) {
			return escapeHtml(text);
		},
		link({ href, title, tokens }) {
			const text = this.parser.parseInline(tokens);
			if (!safeUrl(href)) return text;
			const t = title ? ` title="${escapeHtml(title)}"` : "";
			return `<a href="${escapeHtml(href)}"${t} style="color:#0369a1">${text}</a>`;
		},
		image({ href, text }) {
			if (!/^https:/i.test(href.trim())) return escapeHtml(text);
			return `<img src="${escapeHtml(href)}" alt="${escapeHtml(text)}" style="max-width:100%;height:auto">`;
		},
	},
});

export function markdownToEmailHtml(markdown: string): string {
	return marked.parse(markdown, { async: false });
}

export type AdminMailInput = { subject: string; markdown: string };

function cleanInput(input: AdminMailInput) {
	const subject = input.subject.trim();
	const markdown = input.markdown.trim();
	if (!subject) throw new AdminMailError("Skriv ett ämne.");
	if (subject.length > 200) throw new AdminMailError("Ämnet är för långt.");
	if (!markdown) throw new AdminMailError("Skriv något i mejlet.");
	if (markdown.length > 20_000) throw new AdminMailError("Texten är för lång.");
	return { subject, markdown };
}

const FOOTER = "Du får det här mejlet eftersom du har ett konto på Mötis.";

/** The email as one person gets it. */
export function adminMail(to: string, input: AdminMailInput) {
	const { subject, markdown } = cleanInput(input);
	return {
		to,
		subject,
		html: renderEmail(
			<>
				{/* Made safe in markdownToEmailHtml. */}
				<div
					// biome-ignore lint/security/noDangerouslySetInnerHtml: rendered from Markdown with HTML escaped
					dangerouslySetInnerHTML={{ __html: markdownToEmailHtml(markdown) }}
				/>
				<p style={{ color: "#78716c", fontSize: "14px", marginTop: "24px" }}>
					{FOOTER}
				</p>
			</>,
		),
		text: `${markdown}\n\n--\n${FOOTER}`,
	};
}

/** What the email will look like, and who will get it. */
export async function previewAdminMail(
	db: Client,
	actorId: string,
	input: AdminMailInput,
	audience: Audience,
) {
	await requireSiteAdmin(db, actorId);
	const mail = adminMail("", input);
	return { html: mail.html, recipients: await recipients(db, audience) };
}

/** Resend allows a few requests a second; stay under it. */
const RESEND_GAP_MS = 600;

/**
 * Sends the email to everyone in the audience, or with toSelf only to the
 * admin, to see it in a real inbox first. One person's email failing
 * doesn't stop the rest; those who didn't get it are returned.
 */
export async function sendAdminMail(
	db: Client,
	actorId: string,
	input: AdminMailInput,
	audience: Audience | "self",
	{ wait = (ms: number) => new Promise((r) => setTimeout(r, ms)) } = {},
): Promise<{ sent: number; failed: string[] }> {
	await requireSiteAdmin(db, actorId);
	cleanInput(input);
	let list: Recipient[];
	if (audience === "self") {
		const me = await db.execute({
			sql: "SELECT name, email FROM users WHERE id = ?",
			args: [actorId],
		});
		list = me.rows.map((r) => ({
			name: String(r.name),
			email: String(r.email),
		}));
	} else list = await recipients(db, audience);
	if (list.length === 0)
		throw new AdminMailError("Det finns ingen att skicka till.");

	const viaResend = mailConfig() !== null;
	let sent = 0;
	const failed: string[] = [];
	for (const [i, r] of list.entries()) {
		if (viaResend && i > 0) await wait(RESEND_GAP_MS);
		try {
			await sendMail(db, adminMail(r.email, input), { boardId: r.boardId });
			sent++;
		} catch (err) {
			if (!(err instanceof MailError)) throw err;
			failed.push(r.email);
		}
	}
	return { sent, failed };
}
