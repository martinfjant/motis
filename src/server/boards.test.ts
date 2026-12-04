import { createClient } from "@libsql/client";
import { beforeEach, expect, test } from "vitest";
import { createUser } from "./auth.server";
import {
	addMemberByEmail,
	BoardError,
	createBoard,
	getBoard,
	listBoards,
	listBoardTypes,
	listMembers,
	removeMember,
	setBoardType,
	setMemberRole,
	setMemberTitle,
	setMyTitle,
} from "./boards.server";
import { migrate } from "./migrate";

let db: ReturnType<typeof createClient>;
let anna: string, bo: string, cia: string, boardId: string;

const mk = async (name: string) =>
	(
		await createUser(db, {
			name,
			email: `${name}@example.se`,
			password: "hemligt123",
		})
	).id;

beforeEach(async () => {
	db = createClient({ url: ":memory:" });
	await migrate(db);
	anna = await mk("anna");
	bo = await mk("bo");
	cia = await mk("cia");
	boardId = (await createBoard(db, anna, " BRF Björken ")).id;
});

test("creator becomes admin and board is trimmed", async () => {
	const boards = await listBoards(db, anna);
	expect(boards).toEqual([
		{
			id: boardId,
			name: "BRF Björken",
			type: {
				id: "brf",
				name: "Bostadsrättsförening",
				short: "BRF",
				icon: "home",
			},
			role: "admin",
			logo: null,
			banner: null,
			title: "",
		},
	]);
	expect(await listBoards(db, bo)).toEqual([]);
	await expect(createBoard(db, anna, "  ")).rejects.toThrow(BoardError);
});

test("non-members cannot see a board or its members", async () => {
	expect(await getBoard(db, bo, boardId)).toBeNull();
	await expect(listMembers(db, bo, boardId)).rejects.toThrow(BoardError);
});

test("admin adds existing accounts only, once", async () => {
	await addMemberByEmail(db, anna, boardId, " BO@example.se ");
	expect((await getBoard(db, bo, boardId))?.role).toBe("member");
	await expect(
		addMemberByEmail(db, anna, boardId, "bo@example.se"),
	).rejects.toThrow(BoardError);
	await expect(
		addMemberByEmail(db, anna, boardId, "nobody@example.se"),
	).rejects.toThrow(BoardError);
});

test("plain members cannot add, promote or remove", async () => {
	await addMemberByEmail(db, anna, boardId, "bo@example.se");
	await addMemberByEmail(db, anna, boardId, "cia@example.se");
	await expect(
		addMemberByEmail(db, bo, boardId, "x@example.se"),
	).rejects.toThrow(BoardError);
	await expect(setMemberRole(db, bo, boardId, bo, "admin")).rejects.toThrow(
		BoardError,
	);
	await expect(removeMember(db, bo, boardId, cia)).rejects.toThrow(BoardError);
});

test("admins can promote and demote, but never remove the last admin", async () => {
	await addMemberByEmail(db, anna, boardId, "bo@example.se");
	await expect(
		setMemberRole(db, anna, boardId, anna, "member"),
	).rejects.toThrow(BoardError);
	await expect(removeMember(db, anna, boardId, anna)).rejects.toThrow(
		BoardError,
	);
	await setMemberRole(db, anna, boardId, bo, "admin");
	await setMemberRole(db, bo, boardId, anna, "member");
	expect((await getBoard(db, anna, boardId))?.role).toBe("member");
});

test("members can leave, admins can remove others", async () => {
	await addMemberByEmail(db, anna, boardId, "bo@example.se");
	await addMemberByEmail(db, anna, boardId, "cia@example.se");
	await removeMember(db, bo, boardId, bo);
	await removeMember(db, anna, boardId, cia);
	expect((await listMembers(db, anna, boardId)).map((m) => m.userId)).toEqual([
		anna,
	]);
});

test("members set their own title per board", async () => {
	await addMemberByEmail(db, anna, boardId, "bo@example.se");
	const other = (await createBoard(db, bo, "BRF Eken")).id;
	await setMyTitle(db, bo, boardId, " Kassör ");
	await setMyTitle(db, bo, other, "Ordförande");
	const title = async (b: string) =>
		(await listMembers(db, bo, b)).find((m) => m.userId === bo)?.title;
	expect(await title(boardId)).toBe("Kassör");
	expect((await getBoard(db, bo, other))?.title).toBe("Ordförande");
	await expect(setMyTitle(db, cia, boardId, "Ordförande")).rejects.toThrow(
		BoardError,
	);
	await expect(setMyTitle(db, bo, boardId, "x".repeat(61))).rejects.toThrow(
		BoardError,
	);
	await setMyTitle(db, bo, boardId, "");
	expect(await title(boardId)).toBe("");
});

test("admins set titles when adding and can change anyone's; members only their own", async () => {
	await addMemberByEmail(db, anna, boardId, "bo@example.se", " Sekreterare ");
	await addMemberByEmail(db, anna, boardId, "cia@example.se");
	const title = async (u: string) =>
		(await listMembers(db, anna, boardId)).find((m) => m.userId === u)?.title;
	expect(await title(bo)).toBe("Sekreterare");
	expect(await title(cia)).toBe("");

	await setMemberTitle(db, anna, boardId, cia, "Kassör");
	expect(await title(cia)).toBe("Kassör");
	await setMemberTitle(db, cia, boardId, cia, "Vice ordförande");
	expect(await title(cia)).toBe("Vice ordförande");
	await expect(setMemberTitle(db, bo, boardId, cia, "Ledamot")).rejects.toThrow(
		BoardError,
	);
	await expect(
		addMemberByEmail(db, anna, boardId, "x@example.se", "x".repeat(61)),
	).rejects.toThrow(BoardError);
});

test("the kinds of association, in order", async () => {
	expect(
		(await listBoardTypes(db)).map((t) => [t.id, t.short, t.icon]),
	).toEqual([
		["brf", "BRF", "home"],
		["if", "IF", "award"],
		["ab", "AB", "briefcase"],
		["ideell", "Ideell", "heart"],
		["ovrig", "Övrig", "users"],
	]);
});

test("a board gets the chosen type, which must exist", async () => {
	const board = await createBoard(db, anna, "Nybacka IF", "if");
	expect(board.type?.name).toBe("Idrottsförening");
	expect((await getBoard(db, anna, board.id))?.type?.short).toBe("IF");
	await expect(createBoard(db, anna, "X", "")).rejects.toThrow(BoardError);
	await expect(createBoard(db, anna, "X", "kyrka")).rejects.toThrow(BoardError);
});

test("only admins change the type", async () => {
	await addMemberByEmail(db, anna, boardId, "bo@example.se");
	await expect(setBoardType(db, bo, boardId, "ab")).rejects.toThrow(BoardError);
	await setBoardType(db, anna, boardId, "ab");
	expect((await listBoards(db, bo))[0].type?.id).toBe("ab");
	await expect(setBoardType(db, anna, boardId, "nej")).rejects.toThrow(
		BoardError,
	);
});
