import { Icon } from "./Icon";
import { ICONS, type IconName } from "./icons.gen";

/** Whether a name (e.g. from board_types.icon) is one of the app's icons. */
export const isIconName = (name: string): name is IconName =>
	Object.hasOwn(ICONS, name);

/**
 * The icon for a kind of association. The name comes from the database, so
 * one the app doesn't have shows a generic icon instead of breaking.
 */
export function BoardTypeIcon({
	icon,
	className,
}: {
	icon: string | undefined;
	className?: string;
}) {
	return (
		<Icon
			name={icon && isIconName(icon) ? icon : "users"}
			className={className}
		/>
	);
}
