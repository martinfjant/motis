import { createClient } from "@libsql/client";
import { expect, test } from "vitest";
import { createUser } from "./auth.server";
import { createBoard } from "./boards.server";
import { migrate } from "./migrate";
import { getReviewRound } from "./reviews.server";
import { isSeeded, seed, unseed } from "./seed.server";

// The seeder uses most of the app's data model, so this also notices when
// a change to it breaks the test data.
test("seeding makes protocols in every state, and unseeding removes only them", async () => {
	const db = createClient({ url: ":memory:" });
	await db.execute("PRAGMA foreign_keys = ON");
	await migrate(db);
	const me = await createUser(db, {
		name: "Jag",
		email: "jag@example.se",
		password: "hemligt123",
	});
	await createBoard(db, me.id, "Min egen förening");

	const result = await seed(db, { extraMember: "jag@example.se" });
	expect(result.boards).toBe(50);
	expect(await isSeeded(db)).toBe(true);
	for (const n of Object.values(result.protocols)) expect(n).toBeGreaterThan(0);

	// Every kind of association is there.
	const types = await db.execute(
		"SELECT DISTINCT type_id FROM boards ORDER BY type_id",
	);
	expect(types.rows.map((r) => r.type_id)).toEqual([
		"ab",
		"brf",
		"ideell",
		"if",
		"ovrig",
	]);

	// The app agrees about the states: justerade protocols count as such.
	const sent = await db.execute(
		"SELECT DISTINCT protocol_id FROM protocol_reviews",
	);
	const states = new Map<string, number>();
	for (const r of sent.rows) {
		const round = await getReviewRound(db, String(r.protocol_id));
		expect(round?.changed).toBe(false);
		const state = String(round?.state);
		states.set(state, (states.get(state) ?? 0) + 1);
	}
	expect(states.get("approved")).toBe(result.protocols.justerat);
	expect(states.get("declined")).toBe(result.protocols.declined);

	await unseed(db);
	expect(await isSeeded(db)).toBe(false);
	const left = await db.execute("SELECT name FROM boards");
	expect(left.rows.map((r) => r.name)).toEqual(["Min egen förening"]);
	const mails = await db.execute("SELECT COUNT(*) AS n FROM mail_log");
	expect(Number(mails.rows[0].n)).toBe(0);
});
