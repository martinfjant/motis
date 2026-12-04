import { randomUUID } from "node:crypto";
import type { Client, Row } from "@libsql/client";
import { defaultTemplateStatements } from "./default-template";

export type Role = "admin" | "member";

/** A kind of association, e.g. bostadsrättsförening (board_types). */
export type BoardType = {
	id: string;
	/** "Bostadsrättsförening". */
	name: string;
	/** "BRF", for tight places. */
	short: string;
	/** One of the app's icon names; check with isIconName before drawing. */
	icon: string;
};

export type Board = {
	id: string;
	name: string;
	/** Null only if the board's type was removed from board_types. */
	type: BoardType | null;
	role: Role;
	/** The board's own logo and banner picture, as addresses, if chosen. */
	logo: string | null;
	banner: string | null;
	/** The current user's title on this board, e.g. "Kassör" ("" if none). */
	title: string;
};
export type Member = {
	userId: string;
	name: string;
	email: string;
	role: Role;
	title: string;
};

/** A board member without an account; see board_unregistered_members. */
export type UnregisteredMember = {
	id: string;
	name: string;
	email: string;
	title: string;
	/** Someone has registered with this email and can be linked up. */
	hasAccount: boolean;
};

export class BoardError extends Error {}

/** The kinds of association to choose from, in the order they are offered. */
export async function listBoardTypes(db: Client): Promise<BoardType[]> {
	const res = await db.execute(
		"SELECT id, name, short, icon FROM board_types ORDER BY position, name",
	);
	return res.rows.map((r) => ({
		id: String(r.id),
		name: String(r.name),
		short: String(r.short),
		icon: String(r.icon),
	}));
}

async function requireBoardType(db: Client, typeId: string) {
	const types = await listBoardTypes(db);
	const type = types.find((t) => t.id === typeId);
	if (!type) throw new BoardError("Välj vilken sorts förening det är.");
	return type;
}

/** The board's type from a row with type_id, type_name, type_short, type_icon. */
function typeOf(r: Row): BoardType | null {
	return r.type_id == null || r.type_name == null
		? null
		: {
				id: String(r.type_id),
				name: String(r.type_name),
				short: String(r.type_short),
				icon: String(r.type_icon),
			};
}

/** Columns for typeOf, with boards as b. */
const TYPE_COLUMNS =
	"b.type_id, t.name AS type_name, t.short AS type_short, t.icon AS type_icon";
const TYPE_JOIN = "LEFT JOIN board_types t ON t.id = b.type_id";

/**
 * Creates a board with the user as its administrator. typeId is a
 * board_types id; the form always sends one, the default is for tests.
 */
export async function createBoard(
	db: Client,
	userId: string,
	nameInput: string,
	typeId = "brf",
): Promise<Board> {
	const name = nameInput.trim();
	if (!name) throw new BoardError("Ange ett namn på styrelsen.");
	const type = await requireBoardType(db, typeId);
	const id = randomUUID();
	await db.batch(
		[
			{
				sql: "INSERT INTO boards (id, name, created_by, type_id) VALUES (?, ?, ?, ?)",
				args: [id, name, userId, type.id],
			},
			{
				sql: "INSERT INTO board_memberships (board_id, user_id, role) VALUES (?, ?, 'admin')",
				args: [id, userId],
			},
			...defaultTemplateStatements(id).statements,
		],
		"write",
	);
	return {
		id,
		name,
		type,
		role: "admin",
		logo: null,
		banner: null,
		title: "",
	};
}

/**
 * How a board looks: its logo and banner, from a row with logo_key and
 * banner_key (or board_-prefixed ones).
 */
export function boardLook(r: Row, prefix = "") {
	const key = (name: string) => r[`${prefix}${name}`];
	return {
		logo: imageUrl(key("logo_key")),
		banner: imageUrl(key("banner_key")),
	};
}

/**
 * Where a stored picture ("bilder/<sha256>.<format>") is served:
 * /api/bilder/<format>/<sha256>, see that route.
 */
export function imageUrl(key: unknown): string | null {
	const m =
		typeof key === "string" && /^bilder\/([0-9a-f]{64})\.(webp|png)$/.exec(key);
	return m ? `/api/bilder/${m[2]}/${m[1]}` : null;
}

export async function listBoards(db: Client, userId: string): Promise<Board[]> {
	const res = await db.execute({
		sql: `SELECT b.id, b.name, b.logo_key, b.banner_key, m.role, m.title, ${TYPE_COLUMNS}
          FROM boards b JOIN board_memberships m ON m.board_id = b.id ${TYPE_JOIN}
          WHERE m.user_id = ? ORDER BY b.name`,
		args: [userId],
	});
	return res.rows.map((r) => ({
		id: String(r.id),
		name: String(r.name),
		type: typeOf(r),
		role: r.role as Role,
		...boardLook(r),
		title: String(r.title),
	}));
}

/** The board as seen by this user, or null if they are not a member. */
export async function getBoard(
	db: Client,
	userId: string,
	boardId: string,
): Promise<Board | null> {
	const res = await db.execute({
		sql: `SELECT b.id, b.name, b.logo_key, b.banner_key, m.role, m.title, ${TYPE_COLUMNS}
          FROM boards b JOIN board_memberships m ON m.board_id = b.id ${TYPE_JOIN}
          WHERE b.id = ? AND m.user_id = ?`,
		args: [boardId, userId],
	});
	const r = res.rows[0];
	return r
		? {
				id: String(r.id),
				name: String(r.name),
				type: typeOf(r),
				role: r.role as Role,
				...boardLook(r),
				title: String(r.title),
			}
		: null;
}

export async function listMembers(
	db: Client,
	userId: string,
	boardId: string,
): Promise<Member[]> {
	await requireMember(db, userId, boardId);
	const res = await db.execute({
		sql: `SELECT u.id, u.name, u.email, m.role, m.title FROM board_memberships m
          JOIN users u ON u.id = m.user_id
          WHERE m.board_id = ? ORDER BY m.created_at, u.name`,
		args: [boardId],
	});
	return res.rows.map((r) => ({
		userId: String(r.id),
		name: String(r.name),
		email: String(r.email),
		role: r.role as Role,
		title: String(r.title),
	}));
}

export async function requireMember(
	db: Client,
	userId: string,
	boardId: string,
) {
	const board = await getBoard(db, userId, boardId);
	if (!board) throw new BoardError("Styrelsen finns inte.");
	return board;
}

export async function requireAdmin(
	db: Client,
	userId: string,
	boardId: string,
) {
	const board = await requireMember(db, userId, boardId);
	if (board.role !== "admin")
		throw new BoardError("Bara administratörer kan göra det här.");
	return board;
}

async function adminCount(db: Client, boardId: string) {
	const res = await db.execute({
		sql: "SELECT COUNT(*) AS n FROM board_memberships WHERE board_id = ? AND role = 'admin'",
		args: [boardId],
	});
	return Number(res.rows[0].n);
}

export async function addMemberByEmail(
	db: Client,
	actorId: string,
	boardId: string,
	emailInput: string,
	titleInput = "",
) {
	await requireAdmin(db, actorId, boardId);
	const title = cleanTitle(titleInput);
	const email = emailInput.trim().toLowerCase();
	const user = await db.execute({
		sql: "SELECT id FROM users WHERE email = ?",
		args: [email],
	});
	if (!user.rows[0])
		throw new BoardError(
			"Det finns inget konto med den e-postadressen. Personen behöver skapa ett konto först.",
		);
	const userId = String(user.rows[0].id);
	const existing = await db.execute({
		sql: "SELECT 1 FROM board_memberships WHERE board_id = ? AND user_id = ?",
		args: [boardId, userId],
	});
	if (existing.rows.length > 0)
		throw new BoardError("Personen är redan med i styrelsen.");
	// If they were on the board without an account, this replaces that.
	const unregistered = await db.execute({
		sql: "SELECT title FROM board_unregistered_members WHERE board_id = ? AND email = ?",
		args: [boardId, email],
	});
	const keptTitle = title || String(unregistered.rows[0]?.title ?? "");
	await db.batch(
		[
			{
				sql: "INSERT INTO board_memberships (board_id, user_id, role, title) VALUES (?, ?, 'member', ?)",
				args: [boardId, userId, keptTitle],
			},
			{
				sql: "DELETE FROM board_unregistered_members WHERE board_id = ? AND email = ?",
				args: [boardId, email],
			},
		],
		"write",
	);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanPerson(input: { name: string; email: string; title: string }) {
	const name = input.name.trim();
	const email = input.email.trim().toLowerCase();
	if (!name) throw new BoardError("Ange personens namn.");
	if (name.length > 100) throw new BoardError("Namnet är för långt.");
	if (email && !EMAIL.test(email))
		throw new BoardError("Ange en giltig e-postadress.");
	return { name, email, title: cleanTitle(input.title) };
}

async function accountExists(db: Client, email: string) {
	if (!email) return false;
	const res = await db.execute({
		sql: "SELECT 1 FROM users WHERE email = ?",
		args: [email],
	});
	return res.rows.length > 0;
}

/** Throws if the email is already used by someone on the board. */
async function requireFreeEmail(
	db: Client,
	boardId: string,
	email: string,
	exceptId = "",
) {
	if (!email) return;
	const res = await db.execute({
		sql: `SELECT 1 FROM board_unregistered_members WHERE board_id = ? AND email = ? AND id != ?
          UNION ALL
          SELECT 1 FROM board_memberships m JOIN users u ON u.id = m.user_id
          WHERE m.board_id = ? AND u.email = ?`,
		args: [boardId, email, exceptId, boardId, email],
	});
	if (res.rows.length > 0)
		throw new BoardError("Någon i styrelsen har redan den e-postadressen.");
}

/**
 * "Lägg till ledamot": someone with an account (found by email) becomes a
 * member; anyone else is added without an account, which needs a name.
 */
export async function addMember(
	db: Client,
	actorId: string,
	boardId: string,
	input: { name: string; email: string; title: string },
): Promise<{ registered: boolean }> {
	await requireAdmin(db, actorId, boardId);
	const email = input.email.trim().toLowerCase();
	if (await accountExists(db, email)) {
		await addMemberByEmail(db, actorId, boardId, email, input.title);
		return { registered: true };
	}
	const person = cleanPerson(input);
	await requireFreeEmail(db, boardId, person.email);
	await db.execute({
		sql: "INSERT INTO board_unregistered_members (id, board_id, name, email, title) VALUES (?, ?, ?, ?, ?)",
		args: [randomUUID(), boardId, person.name, person.email, person.title],
	});
	return { registered: false };
}

export async function listUnregistered(
	db: Client,
	userId: string,
	boardId: string,
): Promise<UnregisteredMember[]> {
	await requireMember(db, userId, boardId);
	const res = await db.execute({
		sql: `SELECT r.*, u.id AS user_id FROM board_unregistered_members r
          LEFT JOIN users u ON r.email != '' AND u.email = r.email
          WHERE r.board_id = ? ORDER BY r.name`,
		args: [boardId],
	});
	return res.rows.map((r) => ({
		id: String(r.id),
		name: String(r.name),
		email: String(r.email),
		title: String(r.title),
		hasAccount: r.user_id != null,
	}));
}

async function requireUnregistered(db: Client, boardId: string, id: string) {
	const res = await db.execute({
		sql: "SELECT * FROM board_unregistered_members WHERE id = ? AND board_id = ?",
		args: [id, boardId],
	});
	if (!res.rows[0]) throw new BoardError("Personen finns inte i styrelsen.");
	return res.rows[0];
}

export async function updateUnregistered(
	db: Client,
	actorId: string,
	boardId: string,
	id: string,
	input: { name: string; email: string; title: string },
) {
	await requireAdmin(db, actorId, boardId);
	await requireUnregistered(db, boardId, id);
	const person = cleanPerson(input);
	await requireFreeEmail(db, boardId, person.email, id);
	await db.execute({
		sql: "UPDATE board_unregistered_members SET name = ?, email = ?, title = ? WHERE id = ?",
		args: [person.name, person.email, person.title, id],
	});
}

export async function removeUnregistered(
	db: Client,
	actorId: string,
	boardId: string,
	id: string,
) {
	await requireAdmin(db, actorId, boardId);
	await requireUnregistered(db, boardId, id);
	await db.execute({
		sql: "DELETE FROM board_unregistered_members WHERE id = ?",
		args: [id],
	});
}

/**
 * Makes a member without an account a registered member, once someone has
 * registered with their email. Registering with someone's address must not
 * by itself give access to the board, so until the account's owner confirms
 * the address (which links them automatically, see markVerified in
 * account.server.ts) an admin does this by hand.
 */
export async function linkUnregistered(
	db: Client,
	actorId: string,
	boardId: string,
	id: string,
) {
	await requireAdmin(db, actorId, boardId);
	const row = await requireUnregistered(db, boardId, id);
	if (!(await accountExists(db, String(row.email))))
		throw new BoardError("Det finns inget konto med personens e-postadress.");
	await addMemberByEmail(
		db,
		actorId,
		boardId,
		String(row.email),
		String(row.title),
	);
}

export async function setMemberRole(
	db: Client,
	actorId: string,
	boardId: string,
	userId: string,
	role: Role,
) {
	await requireAdmin(db, actorId, boardId);
	if (role !== "admin" && role !== "member")
		throw new BoardError("Ogiltig roll.");
	const current = await getBoard(db, userId, boardId);
	if (!current) throw new BoardError("Personen är inte med i styrelsen.");
	if (
		current.role === "admin" &&
		role === "member" &&
		(await adminCount(db, boardId)) <= 1
	)
		throw new BoardError("Styrelsen måste ha minst en administratör.");
	await db.execute({
		sql: "UPDATE board_memberships SET role = ? WHERE board_id = ? AND user_id = ?",
		args: [role, boardId, userId],
	});
}

/** Admins can remove anyone; any member can remove themselves (leave). */
export async function removeMember(
	db: Client,
	actorId: string,
	boardId: string,
	userId: string,
) {
	if (actorId === userId) await requireMember(db, actorId, boardId);
	else await requireAdmin(db, actorId, boardId);
	const target = await getBoard(db, userId, boardId);
	if (!target) throw new BoardError("Personen är inte med i styrelsen.");
	if (target.role === "admin" && (await adminCount(db, boardId)) <= 1)
		throw new BoardError("Styrelsen måste ha minst en administratör.");
	await db.execute({
		sql: "DELETE FROM board_memberships WHERE board_id = ? AND user_id = ?",
		args: [boardId, userId],
	});
}

/** Members set their own title on a board, e.g. "Ordförande". Empty clears it. */
export async function setMyTitle(
	db: Client,
	userId: string,
	boardId: string,
	titleInput: string,
) {
	await setMemberTitle(db, userId, boardId, userId, titleInput);
}

/** Admins set anyone's title on the board; members only their own. */
export async function setMemberTitle(
	db: Client,
	actorId: string,
	boardId: string,
	userId: string,
	titleInput: string,
) {
	if (actorId === userId) await requireMember(db, actorId, boardId);
	else await requireAdmin(db, actorId, boardId);
	const title = cleanTitle(titleInput);
	const res = await db.execute({
		sql: "UPDATE board_memberships SET title = ? WHERE board_id = ? AND user_id = ?",
		args: [title, boardId, userId],
	});
	if (res.rowsAffected === 0)
		throw new BoardError("Personen är inte med i styrelsen.");
}

function cleanTitle(input: string) {
	const title = input.trim();
	if (title.length > 60) throw new BoardError("Titeln är för lång.");
	return title;
}

/** Admins change what kind of association the board is. */
export async function setBoardType(
	db: Client,
	actorId: string,
	boardId: string,
	typeId: string,
) {
	await requireAdmin(db, actorId, boardId);
	const type = await requireBoardType(db, typeId);
	await db.execute({
		sql: "UPDATE boards SET type_id = ? WHERE id = ?",
		args: [type.id, boardId],
	});
}
