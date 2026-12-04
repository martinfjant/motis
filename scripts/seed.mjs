// Fills the local development database with test data: about 50
// associations of every kind, with members, meetings and protocols in every
// state. See src/server/seed.server.ts.
//
//   corepack pnpm seed                         adds the data (once)
//   corepack pnpm seed --reset                 removes it and adds it anew
//   corepack pnpm seed --remove                only removes it
//   corepack pnpm seed --me you@example.se     also adds your account to a few boards
//
// Only ever a local database file: refuses anything else, so it can't
// touch production.
import { createClient } from "@libsql/client";
import { runnerImport } from "vite";

const args = process.argv.slice(2);
const reset = args.includes("--reset");
const remove = args.includes("--remove");
const meAt = args.indexOf("--me");
const me = meAt >= 0 ? args[meAt + 1] : undefined;

const url =
	process.env.BUNNY_DATABASE_URL?.trim() ||
	process.env.DATABASE_URL?.trim() ||
	"file:local.db";
if (process.env.NODE_ENV === "production" || !url.startsWith("file:")) {
	console.error(`Refusing to seed ${url}: only a local database file.`);
	process.exit(1);
}

// The seeder is TypeScript using the app's own code: Vite runs it.
const { module: seeder } = await runnerImport("/src/server/seed.server.ts", {
	configFile: false,
	logLevel: "warn",
});
const migrated = await runnerImport("/src/server/migrate.ts", {
	configFile: false,
	logLevel: "warn",
});

const db = createClient({ url });
try {
	await db.execute("PRAGMA foreign_keys = ON");
	await migrated.module.migrate(db);
	if (reset || remove) {
		await seeder.unseed(db);
		console.log("Removed the earlier test data.");
		if (remove) process.exit(0);
	} else if (await seeder.isSeeded(db)) {
		console.error(
			"The test data is already there. Use --reset to make it anew.",
		);
		process.exit(1);
	}
	const started = Date.now();
	const r = await seeder.seed(db, { extraMember: me });
	const p = r.protocols;
	console.log(
		[
			`Made ${r.boards} associations, ${r.users} accounts and ${r.agendas} meetings in ${Math.round((Date.now() - started) / 1000)} s.`,
			`Protocols: ${p.justerat} justerade, ${p.pending} waiting for justering, ${p.declined} declined, ${p.closed} closed but not sent, ${p.ongoing} ongoing.`,
			`Log in as ${r.login} with the password "${seeder.SEED_PASSWORD}" (every test account has it).`,
		].join("\n"),
	);
} finally {
	db.close();
}
