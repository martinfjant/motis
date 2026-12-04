import { useRouterState } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { LinkButton } from "./LinkButton";

/** Full width (without the usual gap after a button), text on the left. */
const MENU_BUTTON = "w-full mr-0! text-left";
const MENU_ID = "user-menu";

/**
 * The logged-in user's name with an icon (on small screens just the icon,
 * and the name at the top of the menu); clicking it opens a menu with
 * Mitt konto, Administration (site admins only) and Logga ut (Mina föreningar is the house button beside it). The menu is a popover: the browser
 * opens and closes it, also on Escape or a click outside. It is placed under
 * the name with CSS anchor positioning.
 */
export function UserMenu({
	name,
	siteAdmin,
	onLogOut,
}: {
	name: string;
	/** Shows Administration, for the site's own administrators. */
	siteAdmin: boolean;
	onLogOut: (e: React.FormEvent) => void;
}) {
	// Following a link doesn't reload the page, so close the menu when the
	// page changes (logging out goes to the start page too).
	const menu = useRef<HTMLDivElement>(null);
	const path = useRouterState({ select: (s) => s.location.pathname });
	useEffect(() => {
		if (path && menu.current?.matches(":popover-open"))
			menu.current.hidePopover();
	}, [path]);

	return (
		<>
			<button
				type="button"
				popoverTarget={MENU_ID}
				className="flex w-full items-center gap-2 rounded-xl px-3 whitespace-nowrap md:px-5 [anchor-name:--user-menu] hover:bg-surface-muted"
			>
				<Icon name="user" className="size-5" />
				{/* On small screens only the icon; the name is then in the menu. */}
				<span className="max-md:sr-only">{name}</span>
			</button>
			<div
				id={MENU_ID}
				ref={menu}
				popover="auto"
				className="m-0 mt-2 rounded-xl border border-glass-line bg-glass-strong p-3 text-ink shadow-lg backdrop-blur-md [position-anchor:--user-menu] [position-area:bottom_span-left] [inset:auto]"
			>
				{/* The buttons all as wide as the widest, text lined up on the left. */}
				<ul className="flex flex-col gap-2">
					{/* Who is logged in, on small screens where the button shows only the icon. */}
					<li className="px-1 font-medium md:hidden">{name}</li>
					<li>
						<LinkButton icon="user" to="/konto" className={MENU_BUTTON}>
							Mitt konto
						</LinkButton>
					</li>
					{siteAdmin && (
						<li>
							<LinkButton icon="lock" to="/admin" className={MENU_BUTTON}>
								Administration
							</LinkButton>
						</li>
					)}
					<li>
						<form onSubmit={onLogOut}>
							<Button icon="log-out" type="submit" className={MENU_BUTTON}>
								Logga ut
							</Button>
						</form>
					</li>
				</ul>
			</div>
		</>
	);
}
