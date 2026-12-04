import { randomUUID } from "node:crypto";
import type { Client, InStatement } from "@libsql/client";
import { createAgenda, listTemplates } from "./agendas.server";
import { addMemberByEmail, createBoard, listMembers } from "./boards.server";
import { type MemberRef, type ProtocolValue, protocolSigners } from "./items";
import { hashPassword } from "./password.server";
import {
	createProtocol,
	listBoardCandidates,
	listProtocolItems,
} from "./protocols.server";
import { protocolFingerprint } from "./reviews.server";
import { cleanSignature } from "./signature.server";
import { DRAWN_SIGNATURE } from "./test-signature";

// Test data for development (`corepack pnpm seed`): about 50 associations of
// every kind, with members and meetings whose protocols are in every state
// (ongoing, closed, sent for justering, declined, justerat). The text is
// lorem ipsum. Made with the app's own functions where they exist, so the
// data is what the app itself would make; states that need emails or a
// browser (justering) are written straight into the database instead.
// Nothing is emailed. The same data every time (a fixed random seed).
//
// Every account made here has an address at exempel.test (a domain that
// can't receive mail) and the password "password".

export const SEED_DOMAIN = "exempel.test";
export const SEED_PASSWORD = "password";

/** A small random generator with a fixed seed (mulberry32). */
function random(seed: number) {
	let a = seed;
	const next = () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const int = (min: number, max: number) =>
		min + Math.floor(next() * (max - min + 1));
	const pick = <T>(list: readonly T[]): T => list[int(0, list.length - 1)];
	const chance = (p: number) => next() < p;
	const shuffle = <T>(list: readonly T[]): T[] => {
		const out = [...list];
		for (let i = out.length - 1; i > 0; i--) {
			const j = int(0, i);
			[out[i], out[j]] = [out[j], out[i]];
		}
		return out;
	};
	return { int, pick, chance, shuffle };
}

const FIRST = [
	"Anna",
	"Erik",
	"Maria",
	"Lars",
	"Karin",
	"Anders",
	"Eva",
	"Johan",
	"Sara",
	"Per",
	"Lena",
	"Mikael",
	"Emma",
	"Nils",
	"Ingrid",
	"Oskar",
	"Elin",
	"Fredrik",
	"Kristina",
	"Gustav",
	"Sofia",
	"Henrik",
	"Maja",
	"Magnus",
	"Linnea",
	"Ali",
	"Fatima",
	"Mohammed",
	"Leila",
	"Jonas",
	"Ebba",
	"Viktor",
	"Hanna",
	"Daniel",
	"Astrid",
	"Omar",
	"Yasmin",
	"Björn",
	"Tove",
	"Kalle",
] as const;
const LAST = [
	"Andersson",
	"Johansson",
	"Karlsson",
	"Nilsson",
	"Eriksson",
	"Larsson",
	"Olsson",
	"Persson",
	"Svensson",
	"Gustafsson",
	"Pettersson",
	"Jonsson",
	"Jansson",
	"Hansson",
	"Bengtsson",
	"Lindberg",
	"Lindqvist",
	"Berg",
	"Ekström",
	"Holm",
	"Sandberg",
	"Forsberg",
	"Sjöberg",
	"Wallin",
	"Lundgren",
	"Hassan",
	"Ahmed",
	"Ali",
	"Novak",
	"Korhonen",
] as const;

/** The associations, by board_types id. */
const BOARDS: Record<string, readonly string[]> = {
	brf: [
		"BRF Björken",
		"BRF Eken 4",
		"BRF Linden",
		"BRF Lönnen",
		"BRF Rönnen 2",
		"BRF Almen",
		"BRF Aspen",
		"BRF Hasseln",
		"BRF Granen",
		"BRF Tallen 7",
		"BRF Sjöutsikten",
		"BRF Kvarnen",
		"BRF Solgården",
		"BRF Fyren",
		"BRF Hamnen",
		"BRF Stationen",
		"BRF Ängen",
		"BRF Backen 12",
		"BRF Slottet",
		"BRF Bryggan",
		"BRF Glasbruket",
		"BRF Parken",
	],
	if: [
		"Nybacka IF",
		"IK Stjärnan",
		"Sjöbo BK",
		"Älvens SK",
		"IFK Norrby",
		"Hagby FF",
		"Tallbacka Ridklubb",
		"Klippans Simsällskap",
		"Västra GoIF",
		"Ekbacka Tennisklubb",
	],
	ab: [
		"Lindqvist Fastigheter AB",
		"Norrsken Konsult AB",
		"Bergström & Söner AB",
		"Ekdahl Bygg AB",
		"Fjällvind AB",
		"Solbacka Förvaltning AB",
		"Gröna Gaveln AB",
	],
	ideell: [
		"Hembygdsföreningen Ånge",
		"Kolonilottsföreningen Solrosen",
		"Vänner av Stadsparken",
		"Läsfrämjandet Sjöbo",
		"Kulturföreningen Ljuset",
		"Djurskyddet Norra",
		"Körföreningen Klangen",
	],
	ovrig: [
		"Samfällighetsföreningen Ängsvägen",
		"Bygdegårdsföreningen Ekbacka",
		"Nätverket Gröna tak",
		"Studiecirkeln Tisdagar",
	],
};

const TITLES = ["Kassör", "Sekreterare", "Ledamot", "Ledamot", "Suppleant"];

const LOREM = [
	"Lorem ipsum dolor sit amet, consectetur adipiscing elit.",
	"Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
	"Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris.",
	"Duis aute irure dolor in reprehenderit in voluptate velit esse.",
	"Excepteur sint occaecat cupidatat non proident, sunt in culpa.",
	"Curabitur pretium tincidunt lacus, nulla gravida orci a odio.",
	"Nullam varius, turpis et commodo pharetra, est eros bibendum elit.",
	"Integer in mauris eu nibh euismod gravida.",
];

/** The local date n days from today, "YYYY-MM-DD". */
function day(offset: number, now: Date) {
	const d = new Date(now.getTime() + offset * 86_400_000);
	return d.toISOString().slice(0, 10);
}

/** "Åsa Öberg" → "asa.oberg". */
const ascii = (s: string) =>
	s
		.toLowerCase()
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.replace(/[^a-z]+/g, ".");

type State = "justerat" | "pending" | "declined" | "closed";

export type SeedResult = {
	boards: number;
	users: number;
	protocols: Record<State | "ongoing", number>;
	agendas: number;
	/** A seeded admin to log in as. */
	login: string;
};

/** Whether the seeder has already run on this database. */
export async function isSeeded(db: Client) {
	const res = await db.execute({
		sql: "SELECT 1 FROM users WHERE email LIKE ? LIMIT 1",
		args: [`%@${SEED_DOMAIN}`],
	});
	return res.rows.length > 0;
}

/**
 * Removes what the seeder made: its accounts, and the boards they created
 * (with everything in them). Other data is left alone.
 */
export async function unseed(db: Client) {
	const like = `%@${SEED_DOMAIN}`;
	const seededBoards =
		"SELECT id FROM boards WHERE created_by IN (SELECT id FROM users WHERE email LIKE ?)";
	await db.batch(
		[
			// Before the boards, or their emails would stay as "no board".
			{
				sql: `DELETE FROM mail_log WHERE board_id IN (${seededBoards})`,
				args: [like],
			},
			{
				sql: "DELETE FROM boards WHERE created_by IN (SELECT id FROM users WHERE email LIKE ?)",
				args: [like],
			},
			{
				sql: "DELETE FROM board_unregistered_members WHERE email LIKE ?",
				args: [like],
			},
			{ sql: "DELETE FROM users WHERE email LIKE ?", args: [like] },
		],
		"write",
	);
}

/**
 * Adds the test data. extraMember, if given, is the email of an existing
 * account (your own) to add as a member to a few of the boards, so their
 * protocols can be looked at when logged in as yourself.
 */
export async function seed(
	db: Client,
	{ now = new Date(), extraMember }: { now?: Date; extraMember?: string } = {},
): Promise<SeedResult> {
	const rnd = random(2026);
	const passwordHash = await hashPassword(SEED_PASSWORD);

	// The accounts: 150 people, made in one go (hashing each password on its
	// own would take a while).
	const people = Array.from({ length: 150 }, (_, i) => {
		const first = FIRST[i % FIRST.length];
		const last = rnd.pick(LAST);
		return {
			id: randomUUID(),
			name: `${first} ${last}`,
			email: `${ascii(first)}.${ascii(last)}.${i + 1}@${SEED_DOMAIN}`,
		};
	});
	await db.batch(
		people.map((p) => ({
			sql: `INSERT INTO users (id, email, name, password_hash, created_at, email_verified_at, last_login_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
			args: [
				p.id,
				p.email,
				p.name,
				passwordHash,
				`${day(-rnd.int(60, 700), now)} 12:00:00`,
				rnd.chance(0.8) ? now.toISOString() : null,
				rnd.chance(0.6)
					? new Date(now.getTime() - rnd.int(0, 60) * 86_400_000).toISOString()
					: null,
			],
		})),
		"write",
	);

	const extra = extraMember
		? (
				await db.execute({
					sql: "SELECT id FROM users WHERE email = ?",
					args: [extraMember.trim().toLowerCase()],
				})
			).rows[0]
		: undefined;

	const result: SeedResult = {
		boards: 0,
		users: people.length,
		protocols: { justerat: 0, pending: 0, declined: 0, closed: 0, ongoing: 0 },
		agendas: 0,
		login: people[0].email,
	};

	const boards = Object.entries(BOARDS).flatMap(([typeId, names]) =>
		names.map((name) => ({ typeId, name })),
	);
	for (const [index, { typeId, name }] of rnd.shuffle(boards).entries()) {
		// The first board's admin is the login printed at the end.
		const admin = index === 0 ? people[0] : rnd.pick(people);
		const board = await createBoard(db, admin.id, name, typeId);
		const created = day(-rnd.int(200, 500), now);
		await db.execute({
			sql: "UPDATE boards SET created_at = ? WHERE id = ?",
			args: [`${created} 10:00:00`, board.id],
		});
		await db.execute({
			sql: "UPDATE board_memberships SET title = 'Ordförande', created_at = ? WHERE board_id = ?",
			args: [`${created} 10:00:00`, board.id],
		});

		const others = rnd
			.shuffle(people.filter((p) => p.id !== admin.id))
			.slice(0, rnd.int(2, 9));
		for (const [i, p] of others.entries())
			await addMemberByEmail(db, admin.id, board.id, p.email, TITLES[i] ?? "");
		if (others.length > 2 && rnd.chance(0.3))
			await db.execute({
				sql: "UPDATE board_memberships SET role = 'admin' WHERE board_id = ? AND user_id = ?",
				args: [board.id, others[0].id],
			});
		if (extra && index % 15 === 1)
			await db.execute({
				sql: "INSERT OR IGNORE INTO board_memberships (board_id, user_id, role, title) VALUES (?, ?, 'member', 'Ledamot')",
				args: [board.id, extra.id],
			});
		// A couple without an account, some without an email address.
		for (let i = rnd.int(0, 2); i > 0; i--) {
			const first = rnd.pick(FIRST);
			const last = rnd.pick(LAST);
			await db.execute({
				sql: "INSERT INTO board_unregistered_members (id, board_id, name, email, title) VALUES (?, ?, ?, ?, 'Suppleant')",
				args: [
					randomUUID(),
					board.id,
					`${first} ${last}`,
					rnd.chance(0.5)
						? `${ascii(first)}.${ascii(last)}.u${randomUUID().slice(0, 6)}@${SEED_DOMAIN}`
						: "",
				],
			});
		}

		await seedMeetings(db, rnd, now, board.id, admin, result);
		result.boards++;
	}
	return result;
}

type Rnd = ReturnType<typeof random>;

async function seedMeetings(
	db: Client,
	rnd: Rnd,
	now: Date,
	boardId: string,
	admin: { id: string; name: string },
	result: SeedResult,
) {
	const [template] = await listTemplates(db, admin.id, boardId);
	const meeting = async (date: string, title = "Styrelsemöte") => {
		const agenda = await createAgenda(db, admin.id, boardId, {
			title,
			meetingAt: `${date}T${rnd.pick(["18:00", "18:30", "19:00"])}`,
			location: rnd.pick(["Föreningslokalen", "Digitalt", "Klubbhuset", ""]),
			templateId: template?.id,
		});
		await db.execute({
			sql: "UPDATE agendas SET created_at = ? WHERE id = ?",
			args: [`${day(-14, new Date(`${date}T12:00:00Z`))} 12:00:00`, agenda.id],
		});
		// The kallelse went to the board a week before.
		const members = (await listMembers(db, admin.id, boardId)).length;
		await logMails(
			db,
			boardId,
			members,
			day(-7, new Date(`${date}T12:00:00Z`)),
		);
		result.agendas++;
		return agenda;
	};

	// Past meetings, roughly monthly, newest first.
	const past = rnd.int(0, 6);
	for (let i = 0; i < past; i++) {
		const date = day(-(30 * i + rnd.int(5, 20)), now);
		const agenda = await meeting(date);
		const state: State =
			i === 0
				? rnd.pick(["justerat", "pending", "declined", "closed", "justerat"])
				: rnd.chance(0.75)
					? "justerat"
					: "closed";
		const protocol = await createProtocol(db, admin.id, agenda.id, {
			anyDay: true,
		});
		await fillProtocol(db, rnd, admin, boardId, protocol.id, date, "all");
		await db.execute({
			sql: "UPDATE protocols SET created_at = ?, closed_at = ? WHERE id = ?",
			args: [`${date} 18:00:00`, `${date}T18:50:00.000Z`, protocol.id],
		});
		if (state !== "closed")
			await seedReview(db, rnd, admin, boardId, protocol.id, date, state);
		result.protocols[state]++;
	}

	// A meeting going on right now.
	if (rnd.chance(0.2)) {
		const date = day(0, now);
		const agenda = await meeting(date);
		const protocol = await createProtocol(db, admin.id, agenda.id, {
			anyDay: true,
		});
		await fillProtocol(db, rnd, admin, boardId, protocol.id, date, "some");
		result.protocols.ongoing++;
	}

	// The next meeting, called but not yet held.
	if (rnd.chance(0.6)) await meeting(day(rnd.int(3, 30), now));
}

/** n emails for the board, logged as sent on the date. */
async function logMails(db: Client, boardId: string, n: number, date: string) {
	if (n === 0) return;
	await db.batch(
		Array.from({ length: n }, () => ({
			sql: "INSERT INTO mail_log (board_id, sent_at) VALUES (?, ?)",
			args: [boardId, `${date}T09:00:00.000Z`],
		})),
		"write",
	);
}

/** Records the meeting's points: all of them, or the first few (ongoing). */
async function fillProtocol(
	db: Client,
	rnd: Rnd,
	admin: { id: string },
	boardId: string,
	protocolId: string,
	date: string,
	how: "all" | "some",
) {
	const candidates = await listBoardCandidates(db, admin.id, boardId);
	const people = candidates.filter((c) => c.member.startsWith("user:"));
	const present = people.filter(() => rnd.chance(0.85));
	if (present.length < 3) present.splice(0, present.length, ...people);
	// The Ordförande chairs and the Sekreterare writes, when they are there.
	const byTitle = (title: string) =>
		present.find((p) => p.label.endsWith(`(${title})`));
	const chair = byTitle("Ordförande") ?? present[0];
	const secretary =
		byTitle("Sekreterare") ?? present.find((p) => p !== chair) ?? chair;
	const rest = present.filter((p) => p !== chair && p !== secretary);
	const items = await listProtocolItems(db, protocolId);
	const upTo = how === "all" ? items.length : rnd.int(2, items.length - 3);
	const lorem = () =>
		Array.from({ length: rnd.int(1, 3) }, () => rnd.pick(LOREM)).join(" ");

	const statements: InStatement[] = items.slice(0, upTo).map((item) => {
		let value: ProtocolValue = { done: true };
		switch (item.type) {
			case "open":
				value = { done: true, at: `${date}T18:0${rnd.int(0, 9)}` };
				break;
			case "close":
				value = { done: true, at: `${date}T19:${rnd.int(10, 59)}` };
				break;
			case "attendance":
				value = { done: true, present: present.map((p) => p.label) };
				break;
			case "person":
				value = {
					done: true,
					person: (/sekreterare/i.test(item.title) ? secretary : chair)?.label,
				};
				break;
			case "reviewers": {
				const count = item.reviewerCount === 2 ? 2 : 1;
				const chosen = (rest.length ? rest : [chair]).slice(0, count);
				value = {
					done: true,
					reviewers: chosen.map((c) => ({
						name: c.label,
						member: c.member as MemberRef,
					})),
				};
				break;
			}
			case "toggle":
				value = { done: true, answer: true };
				break;
			case "next_meeting":
				value = {
					done: true,
					at: `${day(30, new Date(`${date}T12:00:00Z`))}T18:00`,
				};
				break;
			case "decision":
				value = { done: true, decision: lorem() };
				break;
			default:
				value = {
					done: true,
					notes: lorem(),
					...(rnd.chance(0.1) ? { followUp: true } : {}),
				};
		}
		return {
			sql: "UPDATE protocol_items SET value = ? WHERE id = ?",
			args: [JSON.stringify(value), item.id],
		};
	});
	await db.batch(statements, "write");
}

/** Sent for justering a few days after the meeting, and how it went. */
async function seedReview(
	db: Client,
	rnd: Rnd,
	admin: { id: string; name: string },
	boardId: string,
	protocolId: string,
	date: string,
	state: Exclude<State, "closed">,
) {
	const { signers } = protocolSigners(
		await listProtocolItems(db, protocolId),
		await listBoardCandidates(db, admin.id, boardId),
	);
	if (signers.length === 0) return;
	const hash = await protocolFingerprint(db, protocolId);
	const meetingDay = new Date(`${date}T12:00:00Z`);
	const sentAt = `${day(2, meetingDay)}T08:00:00.000Z`;
	const decidedAt = `${day(rnd.int(3, 6), meetingDay)}T20:00:00.000Z`;
	const signature = cleanSignature(DRAWN_SIGNATURE);
	const emails = await db.execute({
		sql:
			"SELECT id, email FROM users WHERE id IN (" +
			signers.map(() => "?").join(", ") +
			")",
		args: signers.map((s) => s.member.replace(/^user:/, "")),
	});
	const emailOf = new Map(
		emails.rows.map((r) => [`user:${r.id}`, String(r.email)]),
	);

	await db.batch(
		signers.map((s, i) => {
			const status =
				state === "justerat"
					? "approved"
					: state === "declined"
						? i === 0
							? "declined"
							: "approved"
						: i === 0 && signers.length > 1
							? "approved"
							: "pending";
			return {
				sql: `INSERT INTO protocol_reviews
                (id, protocol_id, round, member, name, email, role, content_hash, status, comment, decided_at, sent_at, sent_by, sent_by_name, signature)
              VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				args: [
					randomUUID(),
					protocolId,
					s.member,
					s.name,
					emailOf.get(s.member) ?? "",
					s.role,
					hash,
					status,
					status === "declined"
						? "Punkt 8 stämmer inte, beloppet ska vara 12 000 kr."
						: "",
					status === "pending" ? null : decidedAt,
					sentAt,
					admin.id,
					admin.name,
					status === "approved" ? signature : null,
				],
			};
		}),
		"write",
	);
	await logMails(db, boardId, signers.length, sentAt.slice(0, 10));
}
