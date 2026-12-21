import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { expect, test } from "vitest";
import { migrate, migrations } from "./migrate";

test("migrations apply once and are idempotent", async () => {
	const db = createClient({ url: ":memory:" });
	await migrate(db);
	await migrate(db);
	const tables = await db.execute(
		"SELECT name FROM sqlite_master WHERE type='table' AND name='boards'",
	);
	expect(tables.rows).toHaveLength(1);
	const applied = await db.execute("SELECT name FROM _migrations");
	expect(applied.rows).toHaveLength(migrations.length);
});

test("a failing migration leaves nothing behind", async () => {
	const db = createClient({ url: ":memory:" });
	await migrate(db);
	const broken = {
		name: "9999_broken.sql",
		sql: "CREATE TABLE half (id TEXT); INSERT INTO nowhere VALUES (1);",
	};
	migrations.push(broken);
	try {
		await expect(migrate(db)).rejects.toThrow();
	} finally {
		migrations.pop();
	}
	const half = await db.execute(
		"SELECT name FROM sqlite_master WHERE name = 'half'",
	);
	expect(half.rows).toHaveLength(0);
	const recorded = await db.execute(
		"SELECT 1 FROM _migrations WHERE name = '9999_broken.sql'",
	);
	expect(recorded.rows).toHaveLength(0);
});

test("two instances migrating the same database at once apply everything once", async () => {
	const dir = mkdtempSync(join(tmpdir(), "migrate-"));
	try {
		const url = `file:${join(dir, "db.sqlite")}`;
		const a = createClient({ url });
		const b = createClient({ url });
		await Promise.all([migrate(a), migrate(b)]);
		const applied = await a.execute("SELECT COUNT(*) AS n FROM _migrations");
		expect(Number(applied.rows[0].n)).toBe(migrations.length);
		a.close();
		b.close();
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
