import { createServerFn } from "@tanstack/react-start";

// Site administration (/admin), for site admins only.

const str = (v: unknown) => (typeof v === "string" ? v : "");
const obj = (d: unknown) => (d ?? {}) as Record<string, unknown>;

async function ctx() {
	const { requireUser } = await import("./session.server");
	const admin = await import("./admin.server");
	const { db, user } = await requireUser();
	await admin.requireSiteAdmin(db, user.id);
	return { db, user, admin };
}

const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 1);

/** Statistics, and one page each of boards and accounts as filtered. */
export const getAdminOverview = createServerFn({ method: "GET" })
	.validator((d: unknown) => {
		const b = obj(obj(d).boards);
		const u = obj(obj(d).users);
		return {
			boards: {
				q: str(b.q),
				type: str(b.type),
				sort: str(b.sort),
				page: num(b.page),
			},
			users: {
				q: str(u.q),
				show: str(u.show),
				sort: str(u.sort),
				page: num(u.page),
			},
		};
	})
	.handler(async ({ data }) => {
		const { db, admin } = await ctx();
		const { listBoardTypes } = await import("./boards.server");
		const [stats, users, boards, types] = await Promise.all([
			admin.getStats(db),
			admin.listUsers(db, data.users),
			admin.listBoards(db, data.boards),
			listBoardTypes(db),
		]);
		return { stats, users, boards, types };
	});

/** Everyone in a board, for the list that opens from its name. */
export const getBoardPeople = createServerFn({ method: "GET" })
	.validator((d: unknown) => ({ boardId: str(obj(d).boardId) }))
	.handler(async ({ data }) => {
		const { db, user, admin } = await ctx();
		return admin.boardPeople(db, user.id, data.boardId);
	});

export const deleteBoard = createServerFn({ method: "POST" })
	.validator((d: unknown) => ({ boardId: str(obj(d).boardId) }))
	.handler(async ({ data }) => {
		const { db, user, admin } = await ctx();
		await admin.deleteBoard(db, user.id, data.boardId);
	});

/** What removing the account would do, to show before confirming. */
export const getDeletionPlan = createServerFn({ method: "GET" })
	.validator((d: unknown) => ({ userId: str(obj(d).userId) }))
	.handler(async ({ data }) => {
		const { db, admin } = await ctx();
		return admin.deletionPlan(db, data.userId);
	});

export const deleteUser = createServerFn({ method: "POST" })
	.validator((d: unknown) => ({ userId: str(obj(d).userId) }))
	.handler(async ({ data }) => {
		const { db, user, admin } = await ctx();
		await admin.deleteUser(db, user.id, data.userId);
	});

/** Reads the email form's audience; anything unexpected becomes "nobody". */
function readAudience(v: unknown) {
	const o = obj(v);
	if (o.kind === "all") return { kind: "all" as const };
	if (o.kind === "boardAdmins") return { kind: "boardAdmins" as const };
	return {
		kind: "boards" as const,
		boardIds: Array.isArray(o.boardIds)
			? o.boardIds.map(str).filter(Boolean)
			: [],
		adminsOnly: o.adminsOnly === true,
	};
}

const readMail = (d: unknown) => ({
	subject: str(obj(d).subject),
	markdown: str(obj(d).markdown),
	audience: readAudience(obj(d).audience),
});

/** For /admin/mejl: whom an email can go to. */
export const getMailAudiences = createServerFn({ method: "GET" }).handler(
	async () => {
		const { db } = await ctx();
		const { audienceOptions } = await import("./admin-mail.server");
		return audienceOptions(db);
	},
);

export const previewAdminMail = createServerFn({ method: "POST" })
	.validator(readMail)
	.handler(async ({ data }) => {
		const { db, user } = await ctx();
		const mail = await import("./admin-mail.server");
		return mail.previewAdminMail(db, user.id, data, data.audience);
	});

export const sendAdminMail = createServerFn({ method: "POST" })
	.validator((d: unknown) => ({
		...readMail(d),
		toSelf: obj(d).toSelf === true,
	}))
	.handler(async ({ data }) => {
		const { db, user } = await ctx();
		const mail = await import("./admin-mail.server");
		return mail.sendAdminMail(
			db,
			user.id,
			data,
			data.toSelf ? "self" : data.audience,
		);
	});
