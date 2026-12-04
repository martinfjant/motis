// Makes an account a site administrator (may use /admin), or with --remove
// no longer one. /admin has no way to change this, on purpose.
//
//   node scripts/make-site-admin.mjs anna@example.se            (local.db)
//   BUNNY_DATABASE_URL=… BUNNY_DATABASE_AUTH_TOKEN=… \
//     node scripts/make-site-admin.mjs anna@example.se          (production)
//
// The app must have started once against the database, so that its
// migrations (and the site_admins table) are there.
import { createClient } from "@libsql/client";

const args = process.argv.slice(2);
const remove = args.includes("--remove");
const email = args.find((a) => !a.startsWith("--"))?.trim().toLowerCase();
if (!email) {
	console.error("Usage: node scripts/make-site-admin.mjs <email> [--remove]");
	process.exit(1);
}

const env = process.env;
const db = createClient({
	url:
		env.BUNNY_DATABASE_URL?.trim() ||
		env.DATABASE_URL?.trim() ||
		"file:local.db",
	authToken:
		env.BUNNY_DATABASE_AUTH_TOKEN?.trim() ||
		env.DATABASE_AUTH_TOKEN?.trim() ||
		undefined,
});

try {
	const user = await db.execute({
		sql: "SELECT id, name FROM users WHERE email = ?",
		args: [email],
	});
	const row = user.rows[0];
	if (!row) {
		console.error(`No account with the address ${email}.`);
		process.exitCode = 1;
	} else {
		await db.execute({
			sql: remove
				? "DELETE FROM site_admins WHERE user_id = ?"
				: "INSERT INTO site_admins (user_id) VALUES (?) ON CONFLICT DO NOTHING",
			args: [row.id],
		});
		console.log(
			remove
				? `${row.name} (${email}) is no longer a site administrator.`
				: `${row.name} (${email}) is now a site administrator.`,
		);
	}
} finally {
	db.close();
}
