import { createClient } from "@libsql/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
	AdminError,
	boardPeople,
	deleteBoard,
	deleteUser,
	deletionPlan,
	getStats,
	listBoards,
	listUsers,
} from "./admin.server";
import { createSession, createUser, getSessionUser } from "./auth.server";
import { addMemberByEmail, createBoard, listMembers } from "./boards.server";
import { sendMail } from "./mail/send.server";
import { migrate } from "./migrate";

let db: ReturnType<typeof createClient>;
let admin: string, anna: string, bo: string;

const mk = async (name: string) =>
	(
		await createUser(db, {
			name,
			email: `${name}@example.se`,
			password: "hemligt123",
		})
	).id;

const makeAdmin = (userId: string) =>
	db.execute({
		sql: "INSERT INTO site_admins (user_id) VALUES (?)",
		args: [userId],
	});

beforeEach(async () => {
	db = createClient({ url: ":memory:" });
	await db.execute("PRAGMA foreign_keys = ON");
	await migrate(db);
	admin = await mk("admin");
	anna = await mk("anna");
	bo = await mk("bo");
	await mk("cia");
	await makeAdmin(admin);
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

test("the session user says whether they are a site admin", async () => {
	const { token } = await createSession(db, admin);
	expect((await getSessionUser(db, token))?.siteAdmin).toBe(true);
	const other = await createSession(db, anna);
	expect((await getSessionUser(db, other.token))?.siteAdmin).toBe(false);
});

test("logging in is recorded", async () => {
	await createSession(db, anna);
	const users = (await listUsers(db)).rows;
	expect(users.find((u) => u.id === anna)?.lastLoginAt).toMatch(/^\d{4}-/);
	expect(users.find((u) => u.id === bo)?.lastLoginAt).toBeNull();
});

test("statistics count accounts and boards", async () => {
	await createBoard(db, anna, "BRF Björken");
	await createSession(db, anna);
	const stats = await getStats(db);
	expect(stats).toMatchObject({
		users: 4,
		verifiedUsers: 0,
		newUsers: 4,
		activeUsers: 1,
		boards: 1,
		protocols: 0,
	});
});

test("the user list shows boards and admins", async () => {
	await createBoard(db, anna, "BRF Björken");
	await createBoard(db, anna, "BRF Asken");
	const users = (await listUsers(db)).rows;
	expect(users.find((u) => u.id === anna)?.boards).toEqual([
		"BRF Asken",
		"BRF Björken",
	]);
	expect(users.find((u) => u.id === admin)?.siteAdmin).toBe(true);
	expect(users.find((u) => u.id === anna)?.siteAdmin).toBe(false);
});

test("only site admins may delete accounts", async () => {
	await expect(deleteUser(db, anna, bo)).rejects.toThrow(AdminError);
});

test("admins can't delete themselves", async () => {
	await expect(deleteUser(db, admin, admin)).rejects.toThrow(AdminError);
});

const mail = {
	to: "x@example.se",
	subject: "Hej",
	html: "<p>Hej</p>",
	text: "Hej",
};

test("sent emails are counted, per board and in all", async () => {
	// To the outbox, never Resend.
	vi.stubEnv("RESEND_API_KEY", "");
	vi.spyOn(console, "info").mockImplementation(() => {});
	const board = await createBoard(db, anna, "BRF Björken");
	await sendMail(db, mail, { boardId: board.id });
	await sendMail(db, mail, { boardId: board.id });
	await sendMail(db, mail); // an account email, no board
	// One sent long ago.
	await db.execute({
		sql: "INSERT INTO mail_log (board_id, sent_at) VALUES (?, '2020-01-01T00:00:00.000Z')",
		args: [board.id],
	});
	const stats = await getStats(db);
	expect([stats.mails, stats.newMails]).toEqual([4, 3]);
	const [row] = (await listBoards(db)).rows;
	expect([row.mails, row.newMails]).toEqual([3, 2]);
});

test("the board list counts members, meetings and justerade protocols", async () => {
	const board = await createBoard(db, anna, "BRF Björken");
	await createBoard(db, bo, "BRF Asken");
	await addMemberByEmail(db, anna, board.id, "bo@example.se");
	await db.execute({
		sql: "INSERT INTO board_unregistered_members (id, board_id, name, email, title) VALUES ('u1', ?, 'Dan', '', '')",
		args: [board.id],
	});
	// Three protocols: one justerat, one declined in its latest round, one never sent.
	for (const id of ["p1", "p2", "p3"])
		await db.execute({
			sql: "INSERT INTO protocols (id, board_id, share_id, title, meeting_at, location) VALUES (?, ?, ?, 'Möte', '2026-12-01T18:00', '')",
			args: [id, board.id, `s-${id}`],
		});
	const review = (
		id: string,
		protocol: string,
		round: number,
		status: string,
	) =>
		db.execute({
			sql: `INSERT INTO protocol_reviews (id, protocol_id, round, member, name, email, role, content_hash, status, sent_at, sent_by_name)
            VALUES (?, ?, ?, 'user:x', 'X', 'x@example.se', 'reviewer', 'h', ?, '2026-12-01T00:00:00Z', 'Anna')`,
			args: [id, protocol, round, status],
		});
	await review("r1", "p1", 1, "declined");
	await review("r2", "p1", 2, "approved");
	await review("r3", "p1", 2, "approved");
	await review("r4", "p2", 1, "approved");
	await review("r5", "p2", 2, "declined");

	const boards = (await listBoards(db)).rows;
	expect(boards.map((b) => b.name)).toEqual(["BRF Asken", "BRF Björken"]);
	expect(boards[1]).toMatchObject({
		members: 2,
		unregisteredMembers: 1,
		agendas: 0,
		protocols: 3,
		justeradeProtocols: 1,
	});
	expect(boards[0]).toMatchObject({ members: 1, protocols: 0 });
	expect((await getStats(db)).justeradeProtocols).toBe(1);
});

test("deleting a user logs them out and removes the account", async () => {
	const { token } = await createSession(db, bo);
	await deleteUser(db, admin, bo);
	expect(await getSessionUser(db, token)).toBeNull();
	expect((await listUsers(db)).rows.map((u) => u.id)).not.toContain(bo);
});

test("a board nobody else is in goes with its only member", async () => {
	const board = await createBoard(db, anna, "BRF Ensam");
	const plan = await deletionPlan(db, anna);
	expect(plan.deletedBoards).toEqual([{ id: board.id, name: "BRF Ensam" }]);
	await deleteUser(db, admin, anna);
	expect((await getStats(db)).boards).toBe(0);
});

test("the longest-standing member takes over as the only admin", async () => {
	const board = await createBoard(db, anna, "BRF Björken");
	await addMemberByEmail(db, anna, board.id, "cia@example.se");
	await addMemberByEmail(db, anna, board.id, "bo@example.se");
	// Bo joined first.
	await db.execute({
		sql: "UPDATE board_memberships SET created_at = '2020-01-01 00:00:00' WHERE user_id = ?",
		args: [bo],
	});
	const plan = await deletionPlan(db, anna);
	expect(plan.deletedBoards).toEqual([]);
	expect(plan.promotions).toEqual([
		{ boardId: board.id, boardName: "BRF Björken", userId: bo, name: "bo" },
	]);

	await deleteUser(db, admin, anna);
	const members = await listMembers(db, bo, board.id);
	expect(members.map((m) => [m.name, m.role])).toEqual([
		["bo", "admin"],
		["cia", "member"],
	]);
	// The board's creator is now someone still there.
	const created = await db.execute({
		sql: "SELECT created_by FROM boards WHERE id = ?",
		args: [board.id],
	});
	expect(created.rows[0].created_by).toBe(bo);
});

test("no promotion when another admin is left", async () => {
	const board = await createBoard(db, anna, "BRF Björken");
	await addMemberByEmail(db, anna, board.id, "bo@example.se");
	await db.execute({
		sql: "UPDATE board_memberships SET role = 'admin' WHERE user_id = ?",
		args: [bo],
	});
	await addMemberByEmail(db, anna, board.id, "cia@example.se");
	expect((await deletionPlan(db, anna)).promotions).toEqual([]);
	await deleteUser(db, admin, anna);
	const roles = (await listMembers(db, bo, board.id)).map((m) => m.role);
	expect(roles.sort()).toEqual(["admin", "member"]);
});

test("boards: search, filter by kind, sort and page", async () => {
	await createBoard(db, anna, "BRF Ängen");
	await createBoard(db, anna, "BRF Björken");
	await createBoard(db, anna, "Nybacka IF", "if");
	for (let i = 1; i <= 26; i++)
		await createBoard(
			db,
			bo,
			`Förening ${String(i).padStart(2, "0")}`,
			"ovrig",
		);

	const names = async (q: Parameters<typeof listBoards>[1]) =>
		(await listBoards(db, q)).rows.map((b) => b.name);
	// Å, Ä and Ö match whatever the case.
	expect(await names({ q: "ängen" })).toEqual(["BRF Ängen"]);
	expect(await names({ q: "BRF" })).toEqual(["BRF Björken", "BRF Ängen"]);
	expect(await names({ type: "if" })).toEqual(["Nybacka IF"]);
	// % is a character like any other.
	expect(await names({ q: "%" })).toEqual([]);

	const first = await listBoards(db, { type: "ovrig" });
	expect([first.total, first.pages, first.rows.length]).toEqual([26, 2, 25]);
	const second = await listBoards(db, { type: "ovrig", page: 2 });
	expect(second.rows.map((b) => b.name)).toEqual(["Förening 26"]);
	// Past the last page: the last page.
	expect((await listBoards(db, { type: "ovrig", page: 9 })).page).toBe(2);

	expect((await names({ type: "ovrig", sort: "-namn" }))[0]).toBe(
		"Förening 26",
	);
	// An unknown sort key falls back to the name.
	expect((await names({ sort: "nej; DROP TABLE boards" }))[0]).toBe(
		"BRF Björken",
	);
});

test("accounts: search, filters, sort", async () => {
	const names = async (q: Parameters<typeof listUsers>[1]) =>
		(await listUsers(db, q)).rows.map((u) => u.name);
	expect(await names({ q: "ANNA@" })).toEqual(["anna"]);
	expect(await names({ show: "administratorer" })).toEqual(["admin"]);
	await createBoard(db, anna, "BRF Björken");
	expect(await names({ show: "utan-forening", sort: "namn" })).toEqual([
		"admin",
		"bo",
		"cia",
	]);
	expect((await names({ sort: "-foreningar" }))[0]).toBe("anna");
	await db.execute({
		sql: "UPDATE users SET email_verified_at = '2026-01-01' WHERE id != ?",
		args: [bo],
	});
	expect(await names({ show: "obekraftade" })).toEqual(["bo"]);
});

test("a board's people, and removing the board", async () => {
	const board = await createBoard(db, anna, "BRF Björken");
	await addMemberByEmail(db, anna, board.id, "bo@example.se");
	const people = await boardPeople(db, admin, board.id);
	expect(people.members.map((m) => [m.name, m.role])).toEqual([
		["anna", "admin"],
		["bo", "member"],
	]);
	await expect(boardPeople(db, anna, board.id)).rejects.toThrow(AdminError);

	await expect(deleteBoard(db, anna, board.id)).rejects.toThrow(AdminError);
	await deleteBoard(db, admin, board.id);
	expect((await listBoards(db)).total).toBe(0);
	// The members keep their accounts.
	expect((await listUsers(db)).total).toBe(4);
});
