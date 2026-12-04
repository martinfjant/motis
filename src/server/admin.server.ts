import type { Client } from "@libsql/client";

// Site administration (/admin): statistics, and removing accounts without
// going into the database. Site admins are listed in site_admins; they are
// not the same as a board's administrators.

export class AdminError extends Error {}

/** Throws unless the user is a site admin. */
export async function requireSiteAdmin(db: Client, userId: string) {
	const res = await db.execute({
		sql: "SELECT 1 FROM site_admins WHERE user_id = ?",
		args: [userId],
	});
	if (res.rows.length === 0)
		throw new AdminError("Bara webbplatsens administratörer kan göra det här.");
}

export type SiteStats = {
	users: number;
	/** Have confirmed their email address. */
	verifiedUsers: number;
	/** Registered in the last 30 days. */
	newUsers: number;
	/** Logged in during the last 30 days. */
	activeUsers: number;
	boards: number;
	agendas: number;
	protocols: number;
	/** Meetings that were closed ("Avsluta mötet"). */
	closedProtocols: number;
	/** Protocols sent for justering at least once. */
	reviewedProtocols: number;
	/** Protocols everyone in the latest round approved. */
	justeradeProtocols: number;
	/** Meetings started in the last 30 days. */
	newProtocols: number;
	/** Emails sent since mail_log was added, and in the last 30 days. */
	mails: number;
	newMails: number;
};

/**
 * True for a protocol (alias p) that everyone in its latest justering
 * round has approved. Unlike isJusterat it doesn't check the content is
 * unchanged since; a justerat protocol is locked, so it is close enough
 * for counting.
 */
const JUSTERAT = `EXISTS (SELECT 1 FROM protocol_reviews r WHERE r.protocol_id = p.id)
  AND NOT EXISTS (
    SELECT 1 FROM protocol_reviews r WHERE r.protocol_id = p.id AND r.status != 'approved'
      AND r.round = (SELECT MAX(round) FROM protocol_reviews WHERE protocol_id = p.id))`;

/** SQLite datetime() text ("2026-12-04 10:00:00", UTC) as ISO 8601. */
const sqliteToIso = (v: unknown) => `${String(v).replace(" ", "T")}Z`;

const count = async (db: Client, sql: string, args: string[] = []) =>
	Number((await db.execute({ sql, args })).rows[0]?.n ?? 0);

/** The moment 30 days ago, as ISO 8601 and as SQLite datetime() text. */
function monthAgo(now: Date) {
	const iso = new Date(now.getTime() - 30 * 86_400_000).toISOString();
	return { iso, sqlite: iso.slice(0, 19).replace("T", " ") };
}

export async function getStats(
	db: Client,
	now = new Date(),
): Promise<SiteStats> {
	// created_at columns are SQLite datetime() text ("YYYY-MM-DD HH:MM:SS"),
	// last_login_at and sent_at ISO 8601; each is compared in its own format.
	const since = monthAgo(now);
	const [
		users,
		verifiedUsers,
		newUsers,
		activeUsers,
		boards,
		agendas,
		protocols,
		closedProtocols,
		reviewedProtocols,
		justeradeProtocols,
		newProtocols,
		mails,
		newMails,
	] = await Promise.all([
		count(db, "SELECT COUNT(*) AS n FROM users"),
		count(
			db,
			"SELECT COUNT(*) AS n FROM users WHERE email_verified_at IS NOT NULL",
		),
		count(db, "SELECT COUNT(*) AS n FROM users WHERE created_at >= ?", [
			since.sqlite,
		]),
		count(db, "SELECT COUNT(*) AS n FROM users WHERE last_login_at >= ?", [
			since.iso,
		]),
		count(db, "SELECT COUNT(*) AS n FROM boards"),
		count(db, "SELECT COUNT(*) AS n FROM agendas"),
		count(db, "SELECT COUNT(*) AS n FROM protocols"),
		count(
			db,
			"SELECT COUNT(*) AS n FROM protocols WHERE closed_at IS NOT NULL",
		),
		count(db, "SELECT COUNT(DISTINCT protocol_id) AS n FROM protocol_reviews"),
		count(db, `SELECT COUNT(*) AS n FROM protocols p WHERE ${JUSTERAT}`),
		count(db, "SELECT COUNT(*) AS n FROM protocols WHERE created_at >= ?", [
			since.sqlite,
		]),
		count(db, "SELECT COUNT(*) AS n FROM mail_log"),
		count(db, "SELECT COUNT(*) AS n FROM mail_log WHERE sent_at >= ?", [
			since.iso,
		]),
	]);
	return {
		users,
		verifiedUsers,
		newUsers,
		activeUsers,
		boards,
		agendas,
		protocols,
		closedProtocols,
		reviewedProtocols,
		justeradeProtocols,
		newProtocols,
		mails,
		newMails,
	};
}

/** How many rows a page of the admin lists shows. */
export const PAGE_SIZE = 25;

/** A page of a list, and how many rows there are in all with the filter. */
export type Page<T> = { rows: T[]; total: number; page: number; pages: number };

/**
 * A sort order from the address: a column key, with "-" in front for
 * largest (or newest) first. Unknown keys give the default.
 */
function sortOrder<K extends string>(
	sort: string,
	columns: Record<K, string>,
	fallback: string,
) {
	const parse = (s: string) => {
		const desc = s.startsWith("-");
		const key = (desc ? s.slice(1) : s) as K;
		return key in columns ? `${columns[key]} ${desc ? "DESC" : "ASC"}` : null;
	};
	return parse(sort) ?? (parse(fallback) as string);
}

/**
 * Text lowered for searching, also Å, Ä, Ö and É (SQLite's lower() only
 * knows A–Z).
 */
const fold = (column: string) =>
	`replace(replace(replace(replace(lower(${column}), 'Å', 'å'), 'Ä', 'ä'), 'Ö', 'ö'), 'É', 'é')`;

/** A search for LIKE: lowered, with % and _ taken literally. */
const likeArg = (q: string) =>
	`%${q
		.trim()
		.toLowerCase()
		.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

function pageOf(page: number, total: number) {
	const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
	const current = Math.min(Math.max(1, Math.floor(page) || 1), pages);
	return { page: current, pages, offset: (current - 1) * PAGE_SIZE };
}

export type SiteBoard = {
	id: string;
	name: string;
	/** The kind of association (board_types), if it has one. */
	type: { name: string; short: string; icon: string } | null;
	/** ISO 8601 UTC. */
	createdAt: string;
	/** Members with an account. */
	members: number;
	/** Members without an account (board_unregistered_members). */
	unregisteredMembers: number;
	agendas: number;
	protocols: number;
	justeradeProtocols: number;
	/** Emails sent for the board, in all and in the last 30 days. */
	mails: number;
	newMails: number;
};

/** What the board list can be sorted by, as in the address. */
const BOARD_SORT = {
	namn: "name COLLATE NOCASE",
	skapad: "created_at",
	ledamoter: "members + unregistered",
	dagordningar: "agendas",
	protokoll: "protocols",
	justerade: "justerade",
	mejl: "mails",
	mejl30: "new_mails",
};
export type BoardSort = keyof typeof BOARD_SORT;

export type BoardQuery = {
	/** Part of the name. */
	q?: string;
	/** A board_types id, or "" for every kind. */
	type?: string;
	/** A BoardSort key, "-" in front for descending. */
	sort?: string;
	page?: number;
};

/** A page of boards with their numbers, filtered and sorted. */
export async function listBoards(
	db: Client,
	query: BoardQuery = {},
	now = new Date(),
): Promise<Page<SiteBoard>> {
	const q = query.q?.trim() ?? "";
	const type = query.type ?? "";
	const where = `WHERE (?1 = '' OR ${fold("name")} LIKE ?2 ESCAPE '\\')
                   AND (?3 = '' OR type_id = ?3)`;
	const base = `SELECT b.id, b.name, b.created_at, b.type_id,
            t.name AS type_name, t.short AS type_short, t.icon AS type_icon,
            (SELECT COUNT(*) FROM board_memberships m WHERE m.board_id = b.id) AS members,
            (SELECT COUNT(*) FROM board_unregistered_members m WHERE m.board_id = b.id) AS unregistered,
            (SELECT COUNT(*) FROM agendas a WHERE a.board_id = b.id) AS agendas,
            (SELECT COUNT(*) FROM protocols p WHERE p.board_id = b.id) AS protocols,
            (SELECT COUNT(*) FROM protocols p WHERE p.board_id = b.id AND ${JUSTERAT}) AS justerade,
            (SELECT COUNT(*) FROM mail_log l WHERE l.board_id = b.id) AS mails,
            (SELECT COUNT(*) FROM mail_log l WHERE l.board_id = b.id AND l.sent_at >= ?4) AS new_mails
          FROM boards b LEFT JOIN board_types t ON t.id = b.type_id`;
	const args = [q, likeArg(q), type, monthAgo(now).iso];
	const total = Number(
		(
			await db.execute({
				sql: `SELECT COUNT(*) AS n FROM boards ${where}`,
				args: args.slice(0, 3),
			})
		).rows[0]?.n ?? 0,
	);
	const { page, pages, offset } = pageOf(query.page ?? 1, total);
	const order = sortOrder(query.sort ?? "", BOARD_SORT, "namn");
	const res = await db.execute({
		sql: `SELECT * FROM (${base}) ${where}
          ORDER BY ${order}, name COLLATE NOCASE, id LIMIT ${PAGE_SIZE} OFFSET ${offset}`,
		args,
	});
	return {
		total,
		page,
		pages,
		rows: res.rows.map((r) => ({
			id: String(r.id),
			name: String(r.name),
			type:
				r.type_name == null
					? null
					: {
							name: String(r.type_name),
							short: String(r.type_short),
							icon: String(r.type_icon),
						},
			createdAt: sqliteToIso(r.created_at),
			members: Number(r.members),
			unregisteredMembers: Number(r.unregistered),
			agendas: Number(r.agendas),
			protocols: Number(r.protocols),
			justeradeProtocols: Number(r.justerade),
			mails: Number(r.mails),
			newMails: Number(r.new_mails),
		})),
	};
}

export type SiteUser = {
	id: string;
	name: string;
	email: string;
	emailVerified: boolean;
	/** ISO 8601 UTC. */
	createdAt: string;
	/** ISO 8601 UTC, or null if not since logins were recorded. */
	lastLoginAt: string | null;
	siteAdmin: boolean;
	/** The boards they are in, by name. */
	boards: string[];
};

const USER_SORT = {
	namn: "name COLLATE NOCASE",
	epost: "email",
	skapat: "created_at",
	inloggad: "last_login_at IS NULL, last_login_at",
	foreningar: "board_count",
};
export type UserSort = keyof typeof USER_SORT;

/** Which accounts to show. */
export const USER_FILTERS = {
	alla: "1",
	obekraftade: "email_verified_at IS NULL",
	"utan-forening": "board_count = 0",
	administratorer: "site_admin = 1",
};
export type UserFilter = keyof typeof USER_FILTERS;

export type UserQuery = {
	/** Part of the name or email. */
	q?: string;
	show?: string;
	/** A UserSort key, "-" in front for descending. */
	sort?: string;
	page?: number;
};

/** A page of accounts, filtered and sorted (newest first unless asked). */
export async function listUsers(
	db: Client,
	query: UserQuery = {},
): Promise<Page<SiteUser>> {
	const q = query.q?.trim() ?? "";
	const show =
		USER_FILTERS[(query.show ?? "alla") as UserFilter] ?? USER_FILTERS.alla;
	const base = `SELECT u.id, u.name, u.email, u.email_verified_at, u.created_at, u.last_login_at,
            EXISTS (SELECT 1 FROM site_admins a WHERE a.user_id = u.id) AS site_admin,
            (SELECT COUNT(*) FROM board_memberships m WHERE m.user_id = u.id) AS board_count,
            (SELECT json_group_array(b.name) FROM board_memberships m
               JOIN boards b ON b.id = m.board_id WHERE m.user_id = u.id) AS boards
     FROM users u`;
	const where = `WHERE (?1 = '' OR ${fold("name")} LIKE ?2 ESCAPE '\\' OR ${fold("email")} LIKE ?2 ESCAPE '\\')
                   AND ${show}`;
	const args = [q, likeArg(q)];
	const total = Number(
		(
			await db.execute({
				sql: `SELECT COUNT(*) AS n FROM (${base}) ${where}`,
				args,
			})
		).rows[0]?.n ?? 0,
	);
	const { page, pages, offset } = pageOf(query.page ?? 1, total);
	const order = sortOrder(query.sort ?? "", USER_SORT, "-skapat");
	const res = await db.execute({
		sql: `SELECT * FROM (${base}) ${where}
          ORDER BY ${order}, name COLLATE NOCASE, id LIMIT ${PAGE_SIZE} OFFSET ${offset}`,
		args,
	});
	return {
		total,
		page,
		pages,
		rows: res.rows.map((r) => ({
			id: String(r.id),
			name: String(r.name),
			email: String(r.email),
			emailVerified: r.email_verified_at != null,
			createdAt: sqliteToIso(r.created_at),
			lastLoginAt: r.last_login_at == null ? null : String(r.last_login_at),
			siteAdmin: Number(r.site_admin) === 1,
			boards: (JSON.parse(String(r.boards ?? "[]")) as string[]).sort((a, b) =>
				a.localeCompare(b, "sv"),
			),
		})),
	};
}

/** Everyone in a board, for the list that opens from its name. */
export type BoardPeople = {
	name: string;
	members: { name: string; email: string; role: string; title: string }[];
	unregistered: { name: string; email: string; title: string }[];
};

export async function boardPeople(
	db: Client,
	actorId: string,
	boardId: string,
): Promise<BoardPeople> {
	await requireSiteAdmin(db, actorId);
	const [board, members, unregistered] = await db.batch(
		[
			{ sql: "SELECT name FROM boards WHERE id = ?", args: [boardId] },
			{
				sql: `SELECT u.name, u.email, m.role, m.title FROM board_memberships m
              JOIN users u ON u.id = m.user_id WHERE m.board_id = ?
              ORDER BY m.role = 'admin' DESC, u.name COLLATE NOCASE`,
				args: [boardId],
			},
			{
				sql: `SELECT name, email, title FROM board_unregistered_members
              WHERE board_id = ? ORDER BY name COLLATE NOCASE`,
				args: [boardId],
			},
		],
		"read",
	);
	if (!board.rows[0]) throw new AdminError("Föreningen finns inte.");
	return {
		name: String(board.rows[0].name),
		members: members.rows.map((r) => ({
			name: String(r.name),
			email: String(r.email),
			role: String(r.role),
			title: String(r.title),
		})),
		unregistered: unregistered.rows.map((r) => ({
			name: String(r.name),
			email: String(r.email),
			title: String(r.title),
		})),
	};
}

/**
 * Removing boards, for a db.batch: the statements, and what to do after the
 * batch (delete their files: attachments nothing else uses, and pictures).
 * Members keep their accounts.
 */
async function boardRemoval(db: Client, ids: string[]) {
	if (ids.length === 0) return { statements: [], cleanUp: async () => {} };
	const placeholders = ids.map(() => "?").join(", ");
	const pictures = await db.execute({
		sql: `SELECT logo_key, logo_pdf_key, banner_key FROM boards WHERE id IN (${placeholders})`,
		args: ids,
	});
	return {
		statements: [
			{ sql: `DELETE FROM boards WHERE id IN (${placeholders})`, args: ids },
		],
		cleanUp: async () => {
			const { pruneAttachments } = await import("./files/attachments.server");
			const { removeUnused } = await import("./files/board-images.server");
			await pruneAttachments(db);
			await removeUnused(
				db,
				pictures.rows.flatMap((r) =>
					[r.logo_key, r.logo_pdf_key, r.banner_key].filter(
						(k): k is string => typeof k === "string",
					),
				),
			);
		},
	};
}

/**
 * Removes a board with all its agendas, protocols, templates and files.
 * Its members keep their accounts. Emails sent for it still count in the
 * totals, as no board's.
 */
export async function deleteBoard(
	db: Client,
	actorId: string,
	boardId: string,
) {
	await requireSiteAdmin(db, actorId);
	const exists = await db.execute({
		sql: "SELECT 1 FROM boards WHERE id = ?",
		args: [boardId],
	});
	if (!exists.rows[0]) throw new AdminError("Föreningen finns inte.");
	const removal = await boardRemoval(db, [boardId]);
	await db.batch(removal.statements, "write");
	await removal.cleanUp();
}

/** What removing an account does to the boards the person is in. */
export type DeletionPlan = {
	name: string;
	email: string;
	/** Boards with nobody else in them, removed with everything in them. */
	deletedBoards: { id: string; name: string }[];
	/**
	 * Boards where the person is the only administrator: whoever has been a
	 * member longest becomes administrator instead.
	 */
	promotions: {
		boardId: string;
		boardName: string;
		userId: string;
		name: string;
	}[];
};

export async function deletionPlan(
	db: Client,
	userId: string,
): Promise<DeletionPlan> {
	const user = await db.execute({
		sql: "SELECT name, email FROM users WHERE id = ?",
		args: [userId],
	});
	if (!user.rows[0]) throw new AdminError("Kontot finns inte.");
	const boards = await db.execute({
		sql: `SELECT b.id, b.name, m.role,
            (SELECT COUNT(*) FROM board_memberships o
               WHERE o.board_id = b.id AND o.user_id != ?1) AS others,
            (SELECT COUNT(*) FROM board_memberships o
               WHERE o.board_id = b.id AND o.user_id != ?1 AND o.role = 'admin') AS other_admins,
            (SELECT o.user_id FROM board_memberships o
               WHERE o.board_id = b.id AND o.user_id != ?1
               ORDER BY o.created_at, o.user_id LIMIT 1) AS successor,
            (SELECT u.name FROM board_memberships o JOIN users u ON u.id = o.user_id
               WHERE o.board_id = b.id AND o.user_id != ?1
               ORDER BY o.created_at, o.user_id LIMIT 1) AS successor_name
          FROM board_memberships m JOIN boards b ON b.id = m.board_id
          WHERE m.user_id = ?1 ORDER BY b.name`,
		args: [userId],
	});
	const plan: DeletionPlan = {
		name: String(user.rows[0].name),
		email: String(user.rows[0].email),
		deletedBoards: [],
		promotions: [],
	};
	for (const r of boards.rows) {
		if (Number(r.others) === 0)
			plan.deletedBoards.push({ id: String(r.id), name: String(r.name) });
		else if (r.role === "admin" && Number(r.other_admins) === 0)
			plan.promotions.push({
				boardId: String(r.id),
				boardName: String(r.name),
				userId: String(r.successor),
				name: String(r.successor_name),
			});
	}
	return plan;
}

/**
 * Removes an account, as deletionPlan describes: boards nobody else is in
 * go too, and boards left without an administrator get one. Protocols and
 * agendas elsewhere keep the person's name where it was written down.
 * Admins can't remove themselves here.
 */
export async function deleteUser(db: Client, actorId: string, userId: string) {
	await requireSiteAdmin(db, actorId);
	if (actorId === userId)
		throw new AdminError("Du kan inte ta bort ditt eget konto här.");
	const plan = await deletionPlan(db, userId);
	const removal = await boardRemoval(
		db,
		plan.deletedBoards.map((b) => b.id),
	);

	await db.batch(
		[
			...plan.promotions.map((p) => ({
				sql: "UPDATE board_memberships SET role = 'admin' WHERE board_id = ? AND user_id = ?",
				args: [p.boardId, p.userId],
			})),
			...removal.statements,
			// boards.created_by can't be empty: whoever is left takes it over,
			// an administrator if possible.
			{
				sql: `UPDATE boards SET created_by = (
                SELECT o.user_id FROM board_memberships o
                WHERE o.board_id = boards.id AND o.user_id != ?1
                ORDER BY o.role = 'admin' DESC, o.created_at LIMIT 1)
              WHERE created_by = ?1`,
				args: [userId],
			},
			{
				sql: "DELETE FROM email_tokens WHERE purpose IN ('verify', 'reset') AND subject_id = ?",
				args: [userId],
			},
			{
				sql: `UPDATE protocols SET editor_session = NULL, editor_user_id = NULL,
                editor_name = NULL, editor_seen_at = NULL
              WHERE editor_user_id = ?`,
				args: [userId],
			},
			// Sessions, memberships and the site admin row go with it.
			{ sql: "DELETE FROM users WHERE id = ?", args: [userId] },
		],
		"write",
	);

	await removal.cleanUp();
	return plan;
}
