import { Children, type ReactNode } from "react";

/**
 * The way back up, e.g. Mina föreningar › BRF Testgården › Inställningar.
 * Pass the links as children, and the page you are on as current: it comes
 * last, as bold text in the text colour rather than a link.
 */
export function Breadcrumbs({
	children,
	current,
}: {
	children: ReactNode;
	current: ReactNode;
}) {
	const links = [
		...Children.toArray(children),
		<span key="current" aria-current="page" className="font-semibold text-ink">
			{current}
		</span>,
	];
	return (
		<nav aria-label="Brödsmula">
			{/* On glass like the page header, so it can be read on any background.
			    Its links have no underline. */}
			<ol className="inline-flex [--color-link:var(--color-link-on-glass)] [&_a]:no-underline flex-wrap rounded-xl border border-glass-line bg-glass px-3 py-1 backdrop-blur-md">
				{links.map((link, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: fixed list of links
					<li key={i}>
						{i > 0 && (
							<span aria-hidden="true" className="text-muted">
								&nbsp;›{" "}
							</span>
						)}
						{link}
					</li>
				))}
			</ol>
		</nav>
	);
}
