import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useState } from "react";
import { Breadcrumbs } from "#/components/Breadcrumbs";
import { Button } from "#/components/Button";
import { Checkbox, Radio } from "#/components/Choice";
import { useConfirm } from "#/components/ConfirmDialog";
import { ErrorMessage } from "#/components/ErrorMessage";
import { Field, Input, Textarea } from "#/components/Field";
import { Form } from "#/components/Form";
import { Main } from "#/components/Main";
import { Notice } from "#/components/Notice";
import { PageHeader } from "#/components/PageHeader";
import { Section } from "#/components/Section";
import {
	getMailAudiences,
	previewAdminMail,
	sendAdminMail,
} from "#/server/admin.functions";
import type { Recipient } from "#/server/admin-mail.server";

/**
 * An email from the site's administrators, written in Markdown, to every
 * account, to the boards' administrators or to chosen boards. Only for site
 * admins, like /admin.
 */
export const Route = createFileRoute("/admin_/mejl")({
	beforeLoad: ({ context }) => {
		if (!context.user?.siteAdmin) throw notFound();
		return { user: context.user };
	},
	head: () => ({
		meta: [
			{ title: "Skicka mejl – Mötis" },
			{ name: "robots", content: "noindex" },
		],
	}),
	loader: () => getMailAudiences(),
	component: AdminMail,
});

type Kind = "all" | "boardAdmins" | "boards";

function AdminMail() {
	const options = Route.useLoaderData();
	const confirm = useConfirm();
	const [kind, setKind] = useState<Kind>("boardAdmins");
	const [boardIds, setBoardIds] = useState<string[]>([]);
	const [adminsOnly, setAdminsOnly] = useState(false);
	const [subject, setSubject] = useState("");
	const [markdown, setMarkdown] = useState("");
	const [preview, setPreview] = useState<{
		html: string;
		recipients: Recipient[];
	} | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const audience =
		kind === "boards" ? { kind, boardIds, adminsOnly } : { kind };
	const mail = { subject, markdown, audience };

	async function run(action: () => Promise<void>) {
		setError(null);
		setNotice(null);
		setBusy(true);
		try {
			await action();
		} catch (err) {
			setError(err instanceof Error ? err.message : "Något gick fel.");
		} finally {
			setBusy(false);
		}
	}

	const showPreview = () =>
		run(async () => {
			setPreview(await previewAdminMail({ data: mail }));
		});

	const sendToSelf = () =>
		run(async () => {
			const result = await sendAdminMail({ data: { ...mail, toSelf: true } });
			setNotice(
				result.failed.length
					? "Testmejlet kunde inte skickas."
					: "Testmejlet är skickat till dig.",
			);
		});

	const send = () =>
		run(async () => {
			const { recipients } = await previewAdminMail({ data: mail });
			const n = recipients.length;
			if (n === 0) throw new Error("Det finns ingen att skicka till.");
			if (
				!(await confirm({
					title: `Skicka ”${subject.trim()}” till ${n} ${n === 1 ? "person" : "personer"}?`,
					message:
						"Var och en får ett eget mejl. Det går inte att ångra när det är skickat.",
					confirmLabel: "Skicka",
					confirmIcon: "send",
				}))
			)
				return;
			const result = await sendAdminMail({ data: { ...mail, toSelf: false } });
			setNotice(
				result.failed.length
					? `${result.sent} mejl skickade. De här fick inget: ${result.failed.join(", ")}.`
					: `${result.sent} mejl skickade.`,
			);
		});

	const toggleBoard = (id: string, on: boolean) =>
		setBoardIds((ids) => (on ? [...ids, id] : ids.filter((i) => i !== id)));

	return (
		<Main>
			<Breadcrumbs current="Skicka mejl">
				<Link to="/admin">Administration</Link>
			</Breadcrumbs>
			<PageHeader title="Skicka mejl">
				<p>
					Mejlet skickas som Mötis andra mejl, ett till varje person, så ingen
					ser vilka andra som fick det. Bara personer med konto får det.
				</p>
			</PageHeader>
			<Section id="mejl" title="Mejlet">
				<Form
					onSubmit={(e) => {
						e.preventDefault();
						send();
					}}
				>
					<fieldset className="space-y-2">
						<legend className="mb-2 font-medium">Till</legend>
						<Radio
							name="kind"
							label={`Alla konton (${options.all})`}
							checked={kind === "all"}
							onChange={() => setKind("all")}
						/>
						<Radio
							name="kind"
							label={`Administratörer i alla föreningar (${options.boardAdmins})`}
							checked={kind === "boardAdmins"}
							onChange={() => setKind("boardAdmins")}
						/>
						<Radio
							name="kind"
							label="Valda föreningar"
							checked={kind === "boards"}
							onChange={() => setKind("boards")}
						/>
					</fieldset>
					{kind === "boards" && (
						<fieldset className="space-y-1">
							<legend className="mb-2 font-medium">Föreningar</legend>
							{options.boards.map((b) => (
								<Checkbox
									key={b.id}
									label={`${b.name} (${adminsOnly ? b.admins : b.members})`}
									checked={boardIds.includes(b.id)}
									onChange={(e) => toggleBoard(b.id, e.target.checked)}
								/>
							))}
							<Checkbox
								label="Bara föreningarnas administratörer"
								checked={adminsOnly}
								onChange={(e) => setAdminsOnly(e.target.checked)}
							/>
						</fieldset>
					)}
					<Field id="subject" label="Ämne">
						<Input
							value={subject}
							onChange={(e) => setSubject(e.target.value)}
							maxLength={200}
							required
						/>
					</Field>
					<Field
						id="markdown"
						label="Text"
						hint={
							<>
								Markdown: **fet**, *kursiv*, [länktext](https://…), rader som
								börjar med - blir en lista och ## gör en rubrik. Tom rad mellan
								stycken.
							</>
						}
					>
						<Textarea
							value={markdown}
							onChange={(e) => setMarkdown(e.target.value)}
							rows={12}
							required
						/>
					</Field>
					<p>
						<Button
							type="button"
							icon="eye"
							onClick={showPreview}
							disabled={busy}
						>
							Förhandsgranska
						</Button>
						<Button
							type="button"
							icon="mail"
							onClick={sendToSelf}
							disabled={busy}
						>
							Skicka testmejl till mig
						</Button>
						<Button type="submit" icon="send" disabled={busy}>
							Skicka
						</Button>
					</p>
					{/* By the buttons, where the eye is after pressing one. */}
					<ErrorMessage error={error} />
					{notice && (
						<p>
							<Notice>{notice}</Notice>
						</p>
					)}
				</Form>
			</Section>
			{preview && (
				<Section id="forhandsgranskning" title="Förhandsgranskning">
					<details>
						<summary>{preview.recipients.length} mottagare</summary>
						<ul className="list-disc pl-6">
							{preview.recipients.map((r) => (
								<li key={r.email}>
									{r.name} ({r.email})
								</li>
							))}
						</ul>
					</details>
					<iframe
						title="Så här ser mejlet ut"
						srcDoc={preview.html.replace(
							"<head>",
							'<head><base target="_blank">',
						)}
						sandbox="allow-popups allow-popups-to-escape-sandbox"
						className="h-96 w-full rounded-lg border border-line"
					/>
				</Section>
			)}
		</Main>
	);
}
