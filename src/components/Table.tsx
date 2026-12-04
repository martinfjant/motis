import type { ComponentProps, ReactNode } from "react";

/**
 * A column heading: its name, or more. With short, the short form is shown
 * (to keep a wide table narrow) and the full name is read out and shown on
 * hover. hidden keeps the name for screen readers only (e.g. a column of
 * buttons). sort makes the heading a sort control: say which way it is
 * sorted, and wrap the heading's text in what changes the order (a link).
 */
export type Column =
	| string
	| {
			label: string;
			short?: string;
			hidden?: boolean;
			sort?: {
				direction: "ascending" | "descending" | "none";
				control: (heading: ReactNode) => ReactNode;
			};
	  };

const labelOf = (c: Column) => (typeof c === "string" ? c : c.label);

function Heading({ column }: { column: Column }) {
	if (typeof column === "string") return column;
	if (column.hidden) return <span className="sr-only">{column.label}</span>;
	const text = column.short ? (
		<span title={column.label}>
			<span aria-hidden="true">{column.short}</span>
			<span className="sr-only">{column.label}</span>
		</span>
	) : (
		column.label
	);
	return column.sort ? column.sort.control(text) : text;
}

/**
 * A table with a caption and a header row. The rows go in as children:
 * <tr> with the first cell as <th scope="row"> (what the row is about) and
 * the rest as <td>. On phones each row becomes a small card: the row's
 * heading, then each cell under its label (give cells a label, the column's
 * name). From sm up it is an ordinary table, scrolling sideways on its own
 * if it is wider than the screen. compact halves the space between the
 * columns and lets the row headings wrap, for a table with many columns.
 */
export function Table({
	caption,
	columns,
	compact = false,
	children,
}: {
	caption: ReactNode;
	/** Column headings, each with a unique name. */
	columns: Column[];
	compact?: boolean;
	children: ReactNode;
}) {
	return (
		<div className="overflow-x-auto">
			<table
				className={`w-full border-collapse max-sm:block ${compact ? "sm:[&_td]:px-1 sm:[&_th]:px-1 [&_tbody_th]:whitespace-normal" : ""}`}
			>
				<caption className="caption-top py-2 text-left text-lg font-semibold max-sm:block">
					{caption}
				</caption>
				{/* On phones the cells carry their own labels instead. */}
				<thead className="max-sm:sr-only">
					<tr className="border-b border-line">
						{columns.map((column) => (
							<th
								key={labelOf(column)}
								scope="col"
								aria-sort={
									typeof column === "string"
										? undefined
										: column.sort?.direction
								}
								className="px-2 py-1 text-left text-sm font-medium whitespace-nowrap text-muted"
							>
								<Heading column={column} />
							</th>
						))}
					</tr>
				</thead>
				<tbody className="max-sm:block [&>tr]:border-b [&>tr]:border-line-faint [&>tr:last-child]:border-0 max-sm:[&>tr]:block max-sm:[&>tr]:py-2">
					{children}
				</tbody>
			</table>
		</div>
	);
}

/** The cell that names a row, e.g. the person's name. */
export function RowHeader({ className = "", ...props }: ComponentProps<"th">) {
	return (
		<th
			scope="row"
			className={`px-2 py-2 text-left align-middle font-semibold whitespace-nowrap max-sm:block max-sm:px-0 max-sm:pb-0 max-sm:text-lg ${className}`}
			{...props}
		/>
	);
}

/**
 * An ordinary cell. label (the column's name) is shown above the value on
 * phones, where the table is shown as cards.
 */
export function Cell({
	className = "",
	label,
	...props
}: ComponentProps<"td"> & { label?: string }) {
	return (
		<td
			data-label={label}
			className={`px-2 py-2 text-left align-middle max-sm:block max-sm:px-0 max-sm:py-1 max-sm:before:block max-sm:before:text-sm max-sm:before:text-muted max-sm:before:content-[attr(data-label)] ${className}`}
			{...props}
		/>
	);
}
