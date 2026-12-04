import type { ComponentProps, ReactNode } from "react";
import { CARD } from "./Panel";

/** A part of a page with its own heading, which also names it. */
export function Section({
	id,
	title,
	image,
	children,
	...props
}: Omit<ComponentProps<"section">, "title"> & {
	/** Id of the heading; must be unique on the page. */
	id: string;
	title: ReactNode;
	/** A picture above the heading, filling the card's top edge to edge. */
	image?: ComponentProps<"img"> & { alt: string };
}) {
	return (
		<section aria-labelledby={id} {...props} className={CARD}>
			{image && (
				// Pulled out over the card's padding; the corners are the card's
				// radius less its 1px border, so they follow the card's curve.
				<img
					{...image}
					alt={image.alt}
					className="-mx-3 -mt-3 block h-auto w-[calc(100%+1.5rem)] max-w-none rounded-t-[calc(var(--radius-2xl)-1px)] sm:-mx-4 sm:-mt-4 sm:w-[calc(100%+2rem)]"
				/>
			)}
			<h2 id={id} className="text-2xl">
				{title}
			</h2>
			{children}
		</section>
	);
}
