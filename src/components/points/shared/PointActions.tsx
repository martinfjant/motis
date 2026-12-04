import { useState } from "react";
import { Button } from "#/components/Button";
import { Checkbox } from "#/components/Choice";
import { Field, Input } from "#/components/Field";
import { canCarryOver, followUpTitle, isCatchAllPoint } from "#/server/items";
import type { PointProps } from "./point";

/**
 * The bottom of a point. While the point is open: the follow-up checkbox
 * (where it applies) with the title the point gets on the next agenda,
 * then Klar, Avbryt (if reopened), Bordlägg (only the
 * first time; a point that has been done can't be tabled) and Ta bort
 * punkten. When done: just Ändra, since the follow-up choice then shows as
 * text.
 */
export function PointActions({
	item,
	done,
	reopened,
	edit,
	cancel,
	carryOver,
	remove,
	submit,
	editLabel = "Ändra",
}: PointProps & {
	/** Show "Klar" (a submit button). Points that save on a choice hide it. */
	submit: boolean;
	editLabel?: string;
}) {
	// Shown as soon as the box is ticked, before the server has answered.
	const [following, setFollowing] = useState(!!item.value.followUp);
	const [justTicked, setJustTicked] = useState(false);
	if (done)
		return (
			<p>
				<Button icon="edit-2" onClick={edit}>
					{editLabel}
				</Button>
			</p>
		);

	const carriable = canCarryOver(item.type);
	const followUpId = `${item.id}-followup`;
	return (
		<div className="space-y-5">
			{carriable && (
				// Keyed on the saved state so it shows what the server has.
				<Checkbox
					key={String(!!item.value.followUp)}
					id={followUpId}
					label="Följ upp på nästa möte"
					defaultChecked={!!item.value.followUp}
					onChange={(e) => {
						const checked = e.currentTarget.checked;
						setFollowing(checked);
						setJustTicked(checked);
						carryOver({ followUp: checked });
					}}
				/>
			)}
			{carriable && following && (
				<FollowUpTitle
					item={item}
					autoFocus={justTicked && isCatchAllPoint(item.title)}
					save={(title) => carryOver({ followUp: true, followUpTitle: title })}
				/>
			)}
			<div>
				{submit && (
					<>
						<Button icon="check" type="submit">
							Klar
						</Button>{" "}
					</>
				)}
				{reopened && (
					<>
						<Button icon="x" onClick={cancel}>
							Avbryt
						</Button>{" "}
					</>
				)}
				{carriable && !reopened && (
					<>
						<Button icon="clock" onClick={() => carryOver({ tabled: true })}>
							Bordlägg
						</Button>{" "}
					</>
				)}
				<Button icon="trash-2" onClick={remove}>
					Ta bort punkten
				</Button>
			</div>
		</div>
	);
}

/**
 * The title the followed-up point gets on the next agenda. For a point
 * under Övriga frågor it names the matter; otherwise it starts as the
 * point's own title. Saved when leaving the field (or on Enter).
 */
function FollowUpTitle({
	item,
	autoFocus,
	save,
}: Pick<PointProps, "item"> & {
	autoFocus: boolean;
	save: (title: string) => void;
}) {
	const catchAll = isCatchAllPoint(item.title);
	const saved = item.value.followUpTitle ?? (catchAll ? "" : item.title);
	const store = (input: HTMLInputElement) => {
		const title = input.value.trim();
		if (title !== saved) save(title);
	};
	return (
		<Field
			id={`${item.id}-followup-title`}
			label="Rubrik på nästa dagordning"
			hint={
				catchAll
					? `Blir en egen punkt. Utan rubrik heter den ”${followUpTitle({ ...item, value: {} })}”.`
					: "Blir en egen punkt, om nästa dagordning inte redan har en med samma rubrik."
			}
		>
			<Input
				key={saved}
				defaultValue={saved}
				maxLength={200}
				autoFocus={autoFocus}
				onBlur={(e) => store(e.currentTarget)}
				onKeyDown={(e) => {
					// Enter saves the title instead of submitting the point.
					if (e.key !== "Enter") return;
					e.preventDefault();
					store(e.currentTarget);
				}}
			/>
		</Field>
	);
}
