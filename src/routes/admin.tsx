import {
	createFileRoute,
	Link,
	notFound,
	useRouter,
} from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";
import { BoardTypeIcon } from "#/components/BoardTypeIcon";
import { useConfirm } from "#/components/ConfirmDialog";
import { Instant } from "#/components/DateTime";
import { ModalDialog } from "#/components/Dialog";
import { ErrorMessage } from "#/components/ErrorMessage";
import { Field, Input, Select } from "#/components/Field";
import { Icon } from "#/components/Icon";
import { IconButton } from "#/components/IconButton";
import { LinkButton } from "#/components/LinkButton";
import { Main } from "#/components/Main";
import { PageHeader } from "#/components/PageHeader";
import { Pagination } from "#/components/Pagination";
import { Section } from "#/components/Section";
import { Cell, type Column, RowHeader, Table } from "#/components/Table";
import {
	deleteBoard,
	deleteUser,
	getAdminOverview,
	getBoardPeople,
	getDeletionPlan,
} from "#/server/admin.functions";
import type {
	BoardPeople,
	DeletionPlan,
	SiteBoard,
	SiteStats,
	SiteUser,
} from "#/server/admin.server";
import type { BoardType } from "#/server/boards.server";

/** What the address can say about the two lists: f… boards, k… accounts. */
type AdminSearch = {
	/** Search in board names. */
	fsok?: string;
	/** A board_types id. */
	ftyp?: string;
	/** Sort key, "-" in front for descending. */
	fsort?: string;
	fsida?: number;
	/** Search in names and email addresses. */
	ksok?: string;
	/** Which accounts (USER_FILTERS). */
	kvisa?: string;
	ksort?: string;
	ksida?: number;
};

const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const pageNumber = (v: unknown) => {
	const n = Number(v);
	return Number.isInteger(n) && n > 1 ? n : undefined;
};

/** The default orders, left out of the address. */
const BOARD_DEFAULT_SORT = "namn";
const USER_DEFAULT_SORT = "-skapat";

/** Rows per page; the same as the server's PAGE_SIZE. */
const PAGE_SIZE = 25;

/**
 * Site administration: statistics, boards and accounts, for the site's own
 * administrators (site_admins). To anyone else the page doesn't exist. Who
 * is one is changed in the database (or with scripts/make-site-admin.mjs),
 * not here, so a stolen admin login can't make more admins. The lists are
 * paged, filtered and sorted on the server; the choices are in the address,
 * so they survive a reload and can be shared.
 */
export const Route = createFileRoute("/admin")({
	validateSearch: (s: Record<string, unknown>): AdminSearch => ({
		fsok: text(s.fsok),
		ftyp: text(s.ftyp),
		fsort: text(s.fsort),
		fsida: pageNumber(s.fsida),
		ksok: text(s.ksok),
		kvisa: text(s.kvisa),
		ksort: text(s.ksort),
		ksida: pageNumber(s.ksida),
	}),
	beforeLoad: ({ context }) => {
		if (!context.user?.siteAdmin) throw notFound();
		return { user: context.user };
	},
	head: () => ({
		meta: [
			{ title: "Administration – Mötis" },
			{ name: "robots", content: "noindex" },
		],
	}),
	loaderDeps: ({ search }) => search,
	loader: ({ deps: s }) =>
		getAdminOverview({
			data: {
				boards: { q: s.fsok, type: s.ftyp, sort: s.fsort, page: s.fsida },
				users: { q: s.ksok, show: s.kvisa, sort: s.ksort, page: s.ksida },
			},
		}),
	component: Admin,
});

function Admin() {
	const { stats, users, boards, types } = Route.useLoaderData();
	const router = useRouter();
	const [error, setError] = useState<string | null>(null);

	async function run(action: () => Promise<unknown>) {
		setError(null);
		try {
			await action();
			await router.invalidate();
		} catch (err) {
			setError(err instanceof Error ? err.message : "Något gick fel.");
		}
	}

	return (
		<Main>
			<PageHeader title="Administration">
				<p>Statistik, föreningar och konton på hela webbplatsen.</p>
				<p>
					<LinkButton icon="mail" to="/admin/mejl">
						Skicka mejl
					</LinkButton>
				</p>
			</PageHeader>
			<ErrorMessage error={error} />
			<StatsSection stats={stats} />
			<BoardsSection
				boards={boards}
				types={types}
				run={run}
				setError={setError}
			/>
			<UsersSection users={users} run={run} setError={setError} />
		</Main>
	);
}

type Run = (action: () => Promise<unknown>) => Promise<void>;
type ListParams = {
	sort: "fsort" | "ksort";
	page: "fsida" | "ksida";
	fallback: string;
};
const BOARD_PARAMS: ListParams = {
	sort: "fsort",
	page: "fsida",
	fallback: BOARD_DEFAULT_SORT,
};
const USER_PARAMS: ListParams = {
	sort: "ksort",
	page: "ksida",
	fallback: USER_DEFAULT_SORT,
};

/**
 * A column heading that sorts the list by key. Clicking it again turns the
 * order around; numbers and dates start with the largest or newest.
 */
function sortable(
	search: AdminSearch,
	params: ListParams,
	label: string,
	short: string | undefined,
	key: string,
	largestFirst = true,
): Column {
	const current = search[params.sort] ?? params.fallback;
	const direction =
		current === key
			? "ascending"
			: current === `-${key}`
				? "descending"
				: "none";
	const next =
		direction === "ascending"
			? `-${key}`
			: direction === "descending"
				? key
				: largestFirst
					? `-${key}`
					: key;
	return {
		label,
		short,
		sort: {
			direction,
			control: (heading) => (
				<Link
					from={Route.fullPath}
					search={(prev: AdminSearch) => ({
						...prev,
						[params.sort]: next === params.fallback ? undefined : next,
						[params.page]: undefined,
					})}
					replace
					resetScroll={false}
					className="inline-flex items-center gap-1 text-muted no-underline hover:text-ink"
				>
					{heading}
					{direction !== "none" && (
						<Icon
							name={direction === "ascending" ? "arrow-up" : "arrow-down"}
							className="size-3.5"
						/>
					)}
				</Link>
			),
		},
	};
}

/** A link to another page of a list, keeping the rest of the address. */
const pageLink =
	(param: ListParams["page"]) =>
	(page: number, content: ReactNode, label: string) => (
		<Link
			from={Route.fullPath}
			search={(prev: AdminSearch) => ({
				...prev,
				[param]: page > 1 ? page : undefined,
			})}
			aria-label={label}
			resetScroll={false}
			className="inline-flex items-center gap-1"
		>
			{content}
		</Link>
	);

/**
 * A search field that updates the address a moment after typing stops, so
 * the list follows without a button.
 */
function useSearchParam(param: "fsok" | "ksok", pageParam: ListParams["page"]) {
	const search = Route.useSearch();
	const navigate = Route.useNavigate();
	const fromAddress = search[param] ?? "";
	const [value, setValue] = useState(fromAddress);
	useEffect(() => {
		if (value.trim() === fromAddress) return;
		const timer = setTimeout(
			() =>
				navigate({
					search: (prev: AdminSearch) => ({
						...prev,
						[param]: value.trim() || undefined,
						[pageParam]: undefined,
					}),
					replace: true,
					resetScroll: false,
				}),
			300,
		);
		return () => clearTimeout(timer);
	}, [value, fromAddress, navigate, param, pageParam]);
	return [value, setValue] as const;
}

/** Filters above a list, side by side where there is room. */
function Filters({ label, children }: { label: string; children: ReactNode }) {
	return (
		<search aria-label={label}>
			<form
				onSubmit={(e) => e.preventDefault()}
				className="grid gap-3 sm:grid-cols-2"
			>
				{children}
			</form>
		</search>
	);
}

function StatsSection({ stats }: { stats: SiteStats }) {
	const rows: [string, number][] = [
		["Konton", stats.users],
		["Konton med bekräftad e-postadress", stats.verifiedUsers],
		["Nya konton senaste 30 dagarna", stats.newUsers],
		["Konton inloggade senaste 30 dagarna", stats.activeUsers],
		["Föreningar", stats.boards],
		["Dagordningar", stats.agendas],
		["Protokoll", stats.protocols],
		["Protokoll från avslutade möten", stats.closedProtocols],
		["Protokoll skickade för justering", stats.reviewedProtocols],
		["Justerade protokoll", stats.justeradeProtocols],
		["Möten påbörjade senaste 30 dagarna", stats.newProtocols],
		["Skickade mejl", stats.mails],
		["Mejl skickade senaste 30 dagarna", stats.newMails],
	];
	return (
		<Section id="statistik" title="Statistik">
			{/* Side by side where there is room: accounts and how much there
			    is, then how far the meetings got and the emails. */}
			<div className="grid gap-x-12 gap-y-1 md:grid-cols-2">
				{[rows.slice(0, 7), rows.slice(7)].map((half) => (
					<dl
						key={half[0][0]}
						className="grid grid-cols-[1fr_auto] content-start gap-x-4 gap-y-1"
					>
						{half.map(([label, value]) => (
							<div key={label} className="contents">
								<dt>{label}</dt>
								<dd className="text-right tabular-nums">{value}</dd>
							</div>
						))}
					</dl>
				))}
			</div>
			<p className="text-sm text-muted">
				Inloggningar och mejl räknas från och med att den här sidan lades till.
			</p>
		</Section>
	);
}

/** The cells of the board list that are plain numbers. */
const number = "tabular-nums";

function BoardsSection({
	boards,
	types,
	run,
	setError,
}: {
	boards: Awaited<ReturnType<typeof getAdminOverview>>["boards"];
	types: BoardType[];
	run: Run;
	setError: (e: string | null) => void;
}) {
	const search = Route.useSearch();
	const navigate = Route.useNavigate();
	const confirm = useConfirm();
	const [q, setQ] = useSearchParam("fsok", "fsida");
	const [people, setPeople] = useState<BoardPeople | null>(null);
	const col = (
		label: string,
		short: string | undefined,
		key: string,
		largestFirst = true,
	) => sortable(search, BOARD_PARAMS, label, short, key, largestFirst);

	async function showPeople(board: SiteBoard) {
		setError(null);
		try {
			setPeople(await getBoardPeople({ data: { boardId: board.id } }));
		} catch (err) {
			setError(err instanceof Error ? err.message : "Något gick fel.");
		}
	}

	async function onDelete(board: SiteBoard) {
		const members = board.members + board.unregisteredMembers;
		if (
			await confirm({
				title: `Ta bort ${board.name}?`,
				message: (
					<p>
						Föreningen tas bort med {board.agendas} dagordningar,{" "}
						{board.protocols} protokoll, mallar och bilagor. De {members}{" "}
						ledamöterna behåller sina konton. Det går inte att ångra.
					</p>
				),
				confirmLabel: "Ta bort föreningen",
				confirmIcon: "trash-2",
			})
		)
			run(() => deleteBoard({ data: { boardId: board.id } }));
	}

	return (
		<Section id="foreningar" title="Föreningar">
			<Filters label="Filtrera föreningar">
				<Field id="board-search" label="Sök förening">
					<Input
						type="search"
						value={q}
						onChange={(e) => setQ(e.target.value)}
						autoComplete="off"
					/>
				</Field>
				<Field id="board-type" label="Sort">
					<Select
						value={search.ftyp ?? ""}
						onChange={(e) =>
							navigate({
								search: (prev: AdminSearch) => ({
									...prev,
									ftyp: e.target.value || undefined,
									fsida: undefined,
								}),
								replace: true,
								resetScroll: false,
							})
						}
					>
						<option value="">Alla sorter</option>
						{types.map((t) => (
							<option key={t.id} value={t.id}>
								{t.name}
							</option>
						))}
					</Select>
				</Field>
			</Filters>
			{boards.total === 0 ? (
				<p>Inga föreningar matchar.</p>
			) : (
				<Table
					caption={`${boards.total} ${boards.total === 1 ? "förening" : "föreningar"}`}
					columns={[
						col("Förening", undefined, "namn", false),
						col("Skapad", undefined, "skapad"),
						col("Ledamöter", "Led.", "ledamoter"),
						col("Dagordningar", "Dag.", "dagordningar"),
						col("Protokoll", "Prot.", "protokoll"),
						col("Justerade protokoll", "Just.", "justerade"),
						col("Skickade mejl", "Mejl", "mejl"),
						col("Mejl senaste 30 dagarna", "30 d", "mejl30"),
						{ label: "Åtgärder", hidden: true },
					]}
				>
					{boards.rows.map((b) => (
						<tr key={b.id}>
							<RowHeader>
								<span className="flex items-baseline gap-2">
									{/* The kind of association, named on hover. */}
									<span title={b.type?.name ?? "Ingen sort vald"}>
										<BoardTypeIcon icon={b.type?.icon} />
										<span className="sr-only">
											{b.type?.name ?? "Ingen sort vald"}:
										</span>
									</span>
									<button
										type="button"
										onClick={() => showPeople(b)}
										aria-haspopup="dialog"
										className="cursor-pointer text-left text-link underline decoration-1 underline-offset-[0.2em] hover:text-link-hover"
									>
										{b.name}
									</button>
								</span>
							</RowHeader>
							<Cell label="Skapad" className="text-sm">
								<Instant at={b.createdAt} dateOnly />
							</Cell>
							<Cell
								label="Ledamöter"
								className={`${number} whitespace-nowrap`}
								title={
									b.unregisteredMembers
										? `${b.members} med konto, ${b.unregisteredMembers} utan`
										: undefined
								}
							>
								{b.members}
								{b.unregisteredMembers > 0 && ` + ${b.unregisteredMembers}`}
							</Cell>
							<Cell label="Dagordningar" className={number}>
								{b.agendas}
							</Cell>
							<Cell label="Protokoll" className={number}>
								{b.protocols}
							</Cell>
							<Cell label="Justerade protokoll" className={number}>
								{b.justeradeProtocols}
							</Cell>
							<Cell label="Skickade mejl" className={number}>
								{b.mails}
							</Cell>
							<Cell label="Mejl senaste 30 dagarna" className={number}>
								{b.newMails}
							</Cell>
							<Cell>
								<IconButton
									icon="trash-2"
									label={`Ta bort ${b.name}`}
									onClick={() => onDelete(b)}
								/>
							</Cell>
						</tr>
					))}
				</Table>
			)}
			<Pagination
				label="Föreningar"
				page={boards.page}
				pages={boards.pages}
				total={boards.total}
				pageSize={PAGE_SIZE}
				link={pageLink("fsida")}
			/>
			<p className="text-sm text-muted">
				Ledamöter: med konto + utan konto. Mejl är kallelser och mejl om
				justering; mejl om konton hör inte till någon förening och räknas bara i
				statistiken ovan.
			</p>
			<ModalDialog
				open={people !== null}
				title={people?.name}
				onClose={() => setPeople(null)}
			>
				{people && <PeopleList people={people} />}
			</ModalDialog>
		</Section>
	);
}

/** Everyone in a board: administrators first, then members, then those without an account. */
function PeopleList({ people }: { people: BoardPeople }) {
	const role = (r: string) => (r === "admin" ? "administratör" : "ledamot");
	return (
		<>
			<ul className="space-y-2">
				{people.members.map((m) => (
					<li key={m.email}>
						<strong>{m.name}</strong>
						{m.title && `, ${m.title}`} ({role(m.role)})
						<span className="block text-sm text-muted">{m.email}</span>
					</li>
				))}
			</ul>
			{people.unregistered.length > 0 && (
				<>
					<h3 className="text-lg">Utan konto</h3>
					<ul className="space-y-2">
						{people.unregistered.map((m) => (
							<li key={`${m.name}-${m.email}`}>
								<strong>{m.name}</strong>
								{m.title && `, ${m.title}`}
								<span className="block text-sm text-muted">
									{m.email || "Ingen e-postadress"}
								</span>
							</li>
						))}
					</ul>
				</>
			)}
		</>
	);
}

function UsersSection({
	users,
	run,
	setError,
}: {
	users: Awaited<ReturnType<typeof getAdminOverview>>["users"];
	run: Run;
	setError: (e: string | null) => void;
}) {
	const { user } = Route.useRouteContext();
	const search = Route.useSearch();
	const navigate = Route.useNavigate();
	const confirm = useConfirm();
	const [q, setQ] = useSearchParam("ksok", "ksida");
	const col = (
		label: string,
		short: string | undefined,
		key: string,
		largestFirst = true,
	) => sortable(search, USER_PARAMS, label, short, key, largestFirst);

	async function onDelete(target: SiteUser) {
		setError(null);
		let plan: DeletionPlan;
		try {
			plan = await getDeletionPlan({ data: { userId: target.id } });
		} catch (err) {
			setError(err instanceof Error ? err.message : "Något gick fel.");
			return;
		}
		if (
			await confirm({
				title: `Ta bort kontot för ${plan.name}?`,
				message: <DeletionMessage plan={plan} />,
				confirmLabel: "Ta bort kontot",
				confirmIcon: "trash-2",
			})
		)
			run(() => deleteUser({ data: { userId: target.id } }));
	}

	return (
		<Section id="konton" title="Konton">
			<Filters label="Filtrera konton">
				<Field id="user-search" label="Sök namn eller e-postadress">
					<Input
						type="search"
						value={q}
						onChange={(e) => setQ(e.target.value)}
						autoComplete="off"
					/>
				</Field>
				<Field id="user-show" label="Visa">
					<Select
						value={search.kvisa ?? "alla"}
						onChange={(e) =>
							navigate({
								search: (prev: AdminSearch) => ({
									...prev,
									kvisa: e.target.value === "alla" ? undefined : e.target.value,
									ksida: undefined,
								}),
								replace: true,
								resetScroll: false,
							})
						}
					>
						<option value="alla">Alla konton</option>
						<option value="obekraftade">Med obekräftad e-postadress</option>
						<option value="utan-forening">Utan förening</option>
						<option value="administratorer">
							Administratörer för webbplatsen
						</option>
					</Select>
				</Field>
			</Filters>
			{users.total === 0 ? (
				<p>Inga konton matchar.</p>
			) : (
				<Table
					caption={`${users.total} ${users.total === 1 ? "konto" : "konton"}`}
					compact
					columns={[
						col("Namn", undefined, "namn", false),
						col("E-postadress", "E-post", "epost", false),
						col("Skapat", undefined, "skapat"),
						col("Senast inloggad", "Inloggad", "inloggad"),
						col("Föreningar", "Fören.", "foreningar"),
						{ label: "Åtgärder", hidden: true },
					]}
				>
					{users.rows.map((u) => (
						<tr key={u.id}>
							<RowHeader>
								{u.name}
								{u.siteAdmin && (
									<span className="block text-sm font-normal text-muted">
										Administratör
									</span>
								)}
							</RowHeader>
							<Cell label="E-postadress" className="text-sm">
								{u.email}
								{!u.emailVerified && (
									<span className="block text-muted">Inte bekräftad</span>
								)}
							</Cell>
							<Cell label="Skapat" className="text-sm">
								<Instant at={u.createdAt} dateOnly />
							</Cell>
							<Cell label="Senast inloggad" className="text-sm">
								{u.lastLoginAt ? <Instant at={u.lastLoginAt} /> : "–"}
							</Cell>
							<Cell label="Föreningar" className="text-sm">
								<BoardNames names={u.boards} />
							</Cell>
							<Cell>
								{u.id !== user.id && (
									<IconButton
										icon="trash-2"
										label={`Ta bort kontot för ${u.name}`}
										onClick={() => onDelete(u)}
									/>
								)}
							</Cell>
						</tr>
					))}
				</Table>
			)}
			<Pagination
				label="Konton"
				page={users.page}
				pages={users.pages}
				total={users.total}
				pageSize={PAGE_SIZE}
				link={pageLink("ksida")}
			/>
		</Section>
	);
}

/**
 * The boards an account is in: the first, and the rest behind a disclosure
 * ("+2") so a long list doesn't make the row tall.
 */
function BoardNames({ names }: { names: string[] }) {
	const [first, ...rest] = names;
	if (!first) return "–";
	if (rest.length === 0) return first;
	return (
		<details>
			<summary className="cursor-pointer">
				{first}{" "}
				<span className="text-muted">
					+{rest.length}
					<span className="sr-only"> till</span>
				</span>
			</summary>
			<ul>
				{rest.map((name) => (
					<li key={name}>{name}</li>
				))}
			</ul>
		</details>
	);
}

/** What else goes when the account is removed. */
function DeletionMessage({ plan }: { plan: DeletionPlan }) {
	return (
		<>
			<p>
				{plan.email} loggas ut och kan inte logga in igen. Namnet står kvar i
				protokoll där det redan är skrivet. Det går inte att ångra.
			</p>
			{plan.deletedBoards.length > 0 && (
				<>
					<p>
						Ingen annan är med i de här föreningarna, så de tas bort med alla
						dagordningar och protokoll:
					</p>
					<ul className="list-disc pl-6">
						{plan.deletedBoards.map((b) => (
							<li key={b.id}>{b.name}</li>
						))}
					</ul>
				</>
			)}
			{plan.promotions.length > 0 && (
				<>
					<p>Nya administratörer, eftersom ingen annan är det:</p>
					<ul className="list-disc pl-6">
						{plan.promotions.map((p) => (
							<li key={p.boardId}>
								{p.boardName}: {p.name}
							</li>
						))}
					</ul>
				</>
			)}
		</>
	);
}
