import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { BoardTypeChoice } from "#/components/BoardTypeChoice";
import { BoardTypeIcon } from "#/components/BoardTypeIcon";
import { Button } from "#/components/Button";
import { MeetingTime } from "#/components/DateTime";
import { Dialog } from "#/components/Dialog";
import { ErrorMessage } from "#/components/ErrorMessage";
import { Field, Input } from "#/components/Field";
import { Form } from "#/components/Form";
import { LinkButton } from "#/components/LinkButton";
import { Main } from "#/components/Main";
import { MeetingItem, MeetingList } from "#/components/MeetingList";
import { PageHeader } from "#/components/PageHeader";
import { Section } from "#/components/Section";
import { VerifyEmailNotice } from "#/components/VerifyEmailNotice";
import { daysUntilText } from "#/meeting-time";
import { getUpcomingMeetings } from "#/server/agendas.functions";
import {
	createBoard,
	getBoardTypes,
	getMyBoards,
} from "#/server/boards.functions";
import type { BoardType } from "#/server/boards.server";
import type { UpcomingMeeting } from "#/server/meetings.server";
import welcome from "#/welcome.webp";
import welcomeSmall from "#/welcome-900.webp";

// The start page: "Mina föreningar" when logged in, otherwise a welcome.
export const Route = createFileRoute("/")({
	loader: async ({ context }) => {
		if (!context.user) return null;
		const [boards, upcoming, types] = await Promise.all([
			getMyBoards(),
			getUpcomingMeetings(),
			getBoardTypes(),
		]);
		return { boards, upcoming, types };
	},
	component: Home,
});

function Home() {
	const mine = Route.useLoaderData();
	if (mine) return <MyAssociations {...mine} />;
	return (
		<Main centerOnMobile>
			<Section
				id="enklare-motesprotokoll"
				title="Enklare mötesprotokoll"
				image={{
					src: welcome,
					srcSet: `${welcomeSmall} 900w, ${welcome} 1800w`,
					sizes: "(min-width: 56rem) 56rem, 100vw",
					width: 1800,
					height: 1011,
					alt: "En grupp människor i soffor och fåtöljer runt ett soffbord, i samtal med bärbara datorer i knät.",
				}}
			>
				<p>Skapa dagordningar och protokoll för styrelsemöten.</p>

				<LinkButton icon="user-plus" to="/registrera">
					Skapa konto
				</LinkButton>
				<LinkButton icon="log-in" to="/logga-in">
					Logga in
				</LinkButton>
			</Section>
		</Main>
	);
}

/** The start page when logged in: the user's associations and meetings. */
function MyAssociations({
	boards,
	upcoming,
	types,
}: {
	boards: Awaited<ReturnType<typeof getMyBoards>>;
	upcoming: UpcomingMeeting[];
	types: BoardType[];
}) {
	const { user } = Route.useRouteContext();
	const router = useRouter();
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	async function onSubmit(
		e: React.FormEvent<HTMLFormElement>,
		close: () => void,
	) {
		e.preventDefault();
		if (pending) return; // already saving: ignore a second press
		const form = e.currentTarget;
		const fields = new FormData(form);
		const name = String(fields.get("name"));
		const typeId = String(fields.get("typeId") ?? "");
		setPending(true);
		setError(null);
		try {
			const board = await createBoard({ data: { name, typeId } });
			close();
			setPending(false);
			await router.navigate({
				to: "/styrelser/$boardId",
				params: { boardId: board.id },
			});
		} catch (err) {
			setError(err instanceof Error ? err.message : "Något gick fel.");
			setPending(false);
		}
	}

	return (
		<Main>
			<PageHeader title="Mina föreningar" />
			{user && <VerifyEmailNotice user={user} />}
			{boards.length > 0 && <Upcoming meetings={upcoming} />}
			<Section id="my-boards" title="Föreningar">
				{boards.length === 0 ? (
					<p>Du är inte med i någon förening ännu.</p>
				) : (
					<ul className="space-y-1">
						{boards.map((b) => (
							<li key={b.id} className="flex items-baseline gap-2">
								{/* The kind of association, instead of a bullet. */}
								<span title={b.type?.name}>
									<BoardTypeIcon icon={b.type?.icon} />
								</span>
								<span>
									<Link to="/styrelser/$boardId" params={{ boardId: b.id }}>
										{b.name}
									</Link>{" "}
									({b.type ? `${b.type.short}, ` : ""}
									{b.role === "admin" ? "administratör" : "ledamot"})
								</span>
							</li>
						))}
					</ul>
				)}
				{/* Not often needed, so out of the way in a dialog. */}
				<Dialog
					title="Ny styrelse"
					openLabel="Ny styrelse"
					openIcon="plus"
					onClose={() => setError(null)}
				>
					{(close) => (
						<Form onSubmit={(e) => onSubmit(e, close)}>
							<Field id="name" label="Föreningens namn">
								<Input name="name" required />
							</Field>
							<BoardTypeChoice types={types} />
							<ErrorMessage error={error} />
							<p>
								<Button icon="plus" type="submit" aria-busy={pending}>
									Skapa styrelse
								</Button>{" "}
								<Button icon="x" type="button" onClick={close}>
									Avbryt
								</Button>
							</p>
						</Form>
					)}
				</Dialog>
			</Section>
		</Main>
	);
}

/** The user's next meetings across all boards, soonest first. */
function Upcoming({ meetings }: { meetings: UpcomingMeeting[] }) {
	const [next] = meetings;
	return (
		<Section id="upcoming" title="Dina kommande möten">
			{!next ? (
				<p>Inga möten är inplanerade just nu.</p>
			) : (
				<>
					<p>
						Nästa möte är <strong>{daysUntilText(next.daysUntil)}</strong>,{" "}
						<MeetingTime at={next.meetingAt} />, i {next.boardName}.
					</p>
					<MeetingList>
						{meetings.map((m) => (
							<MeetingItem
								key={`${m.boardId}-${m.agenda?.id ?? "planned"}`}
								title={
									m.agenda ? (
										<Link
											to="/styrelser/$boardId/dagordningar/$agendaId"
											params={{ boardId: m.boardId, agendaId: m.agenda.id }}
										>
											{m.agenda.title}
										</Link>
									) : (
										"Nästa möte"
									)
								}
								at={m.meetingAt}
								daysUntil={m.daysUntil}
							>
								– {m.boardName}
								{!m.agenda && (
									<>
										, bestämt på förra mötet. Ingen kallelse ännu.{" "}
										<Link
											to="/styrelser/$boardId"
											params={{ boardId: m.boardId }}
										>
											Kalla till möte
										</Link>
									</>
								)}
							</MeetingItem>
						))}
					</MeetingList>
				</>
			)}
		</Section>
	);
}
