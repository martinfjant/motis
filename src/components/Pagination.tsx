import type { ReactNode } from "react";
import { Icon } from "./Icon";

/**
 * "Visar 26–50 av 152" with links to the page before and after. link makes
 * a link to a page (the router's Link, keeping the rest of the address),
 * given its content and a label for screen readers.
 */
export function Pagination({
	label,
	page,
	pages,
	total,
	pageSize,
	link,
}: {
	/** What is paged, e.g. "Föreningar", naming the navigation. */
	label: string;
	page: number;
	pages: number;
	total: number;
	pageSize: number;
	link: (page: number, content: ReactNode, label: string) => ReactNode;
}) {
	if (total === 0) return null;
	const from = (page - 1) * pageSize + 1;
	const to = Math.min(page * pageSize, total);
	return (
		<nav
			aria-label={`Sidor: ${label}`}
			className="flex flex-wrap items-center justify-between gap-2 text-sm"
		>
			<p>
				Visar {from}–{to} av {total}
			</p>
			{pages > 1 && (
				<p className="flex items-center gap-3">
					{page > 1 ? (
						link(
							page - 1,
							<>
								<Icon name="chevron-down" className="size-4 rotate-90" />{" "}
								Föregående
							</>,
							"Föregående sida",
						)
					) : (
						<span className="text-muted">Föregående</span>
					)}
					<span>
						Sida {page} av {pages}
					</span>
					{page < pages ? (
						link(
							page + 1,
							<>
								Nästa <Icon name="chevron-down" className="size-4 -rotate-90" />
							</>,
							"Nästa sida",
						)
					) : (
						<span className="text-muted">Nästa</span>
					)}
				</p>
			)}
		</nav>
	);
}
