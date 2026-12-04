import { createClient } from "@libsql/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AdminError } from "./admin.server";
import {
	AdminMailError,
	adminMail,
	markdownToEmailHtml,
	recipients,
	sendAdminMail,
} from "./admin-mail.server";
import { createUser } from "./auth.server";
import { addMemberByEmail, createBoard } from "./boards.server";
import { listOutbox } from "./mail/send.server";
import { migrate } from "./migrate";

let db: ReturnType<typeof createClient>;
let admin: string, anna: string, bo: string, asken: string, bjorken: string;

const mk = async (name: string) =>
	(
		await createUser(db, {
			name,
			email: `${name}@example.se`,
			password: "hemligt123",
		})
	).id;

const names = (list: { name: string }[]) => list.map((r) => r.name);

beforeEach(async () => {
	// To the outbox, never Resend.
	vi.stubEnv("RESEND_API_KEY", "");
	vi.spyOn(console, "info").mockImplementation(() => {});
	db = createClient({ url: ":memory:" });
	await db.execute("PRAGMA foreign_keys = ON");
	await migrate(db);
	admin = await mk("admin");
	anna = await mk("anna");
	bo = await mk("bo");
	await mk("cia"); // in no board
	await db.execute({
		sql: "INSERT INTO site_admins (user_id) VALUES (?)",
		args: [admin],
	});
	// Anna administers Björken, where Bo is a member; Bo administers Asken.
	bjorken = (await createBoard(db, anna, "BRF Björken")).id;
	await addMemberByEmail(db, anna, bjorken, "bo@example.se");
	asken = (await createBoard(db, bo, "BRF Asken")).id;
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

test("audiences", async () => {
	expect(names(await recipients(db, { kind: "all" }))).toEqual([
		"admin",
		"anna",
		"bo",
		"cia",
	]);
	expect(names(await recipients(db, { kind: "boardAdmins" }))).toEqual([
		"anna",
		"bo",
	]);
	const board = (adminsOnly: boolean, ids = [bjorken]) =>
		recipients(db, { kind: "boards", boardIds: ids, adminsOnly });
	expect(names(await board(false))).toEqual(["anna", "bo"]);
	expect(names(await board(true))).toEqual(["anna"]);
	// Bo is in both, but gets one email.
	expect(names(await board(false, [bjorken, asken]))).toEqual(["anna", "bo"]);
	expect(await board(false, [])).toEqual([]);
});

test("HTML in the text is shown as text, and only web links work", () => {
	const html = markdownToEmailHtml(
		'**Hej** <script>alert(1)</script>\n\n[ok](https://motis.se) [nej](javascript:alert(1)) ![bild](http://x.se/a.png)\n\n<img src=x onerror="alert(1)">',
	);
	expect(html).toContain("<strong>Hej</strong>");
	expect(html).toContain("&lt;script&gt;");
	expect(html).not.toContain("<script");
	expect(html).not.toContain("<img src=x");
	expect(html).toContain('<a href="https://motis.se"');
	expect(html).not.toContain("javascript:");
	// Pictures only over https.
	expect(html).not.toContain("<img");
});

test("an email needs a subject and a text", () => {
	expect(() => adminMail("a@b.se", { subject: " ", markdown: "x" })).toThrow(
		AdminMailError,
	);
	expect(() => adminMail("a@b.se", { subject: "x", markdown: "" })).toThrow(
		AdminMailError,
	);
});

test("sending: one email each, logged under the board", async () => {
	const mail = { subject: "Nyhet", markdown: "Hej *alla*!" };
	const result = await sendAdminMail(db, admin, mail, {
		kind: "boards",
		boardIds: [bjorken],
		adminsOnly: false,
	});
	expect(result).toEqual({ sent: 2, failed: [] });
	const outbox = await listOutbox(db);
	expect(outbox.map((m) => m.to).sort()).toEqual([
		"anna@example.se",
		"bo@example.se",
	]);
	expect(outbox[0].subject).toBe("Nyhet");
	expect(outbox[0].html).toContain("<em>alla</em>");
	expect(outbox[0].text).toContain("Hej *alla*!");
	const logged = await db.execute(
		"SELECT COUNT(*) AS n FROM mail_log WHERE board_id = ?",
		[bjorken],
	);
	expect(Number(logged.rows[0].n)).toBe(2);
});

test("a test email goes only to the admin", async () => {
	await sendAdminMail(db, admin, { subject: "Test", markdown: "x" }, "self");
	expect((await listOutbox(db)).map((m) => m.to)).toEqual(["admin@example.se"]);
});

test("only site admins can send", async () => {
	await expect(
		sendAdminMail(db, anna, { subject: "x", markdown: "x" }, { kind: "all" }),
	).rejects.toThrow(AdminError);
	expect(await listOutbox(db)).toEqual([]);
});
