import type { BoardType } from "#/server/boards.server";
import { isIconName } from "./BoardTypeIcon";
import { Radio } from "./Choice";

/**
 * Radio buttons for the kind of association (board_types), each with its
 * icon. Inside a form: the chosen id is sent as `name`.
 */
export function BoardTypeChoice({
	types,
	name = "typeId",
	defaultValue,
	legend = "Sorts förening",
}: {
	types: BoardType[];
	name?: string;
	defaultValue?: string;
	legend?: string;
}) {
	return (
		<fieldset className="space-y-2">
			<legend className="mb-2">{legend}</legend>
			{types.map((t) => (
				<Radio
					key={t.id}
					name={name}
					value={t.id}
					required
					defaultChecked={t.id === defaultValue}
					icon={isIconName(t.icon) ? t.icon : "users"}
					label={t.name}
				/>
			))}
		</fieldset>
	);
}
