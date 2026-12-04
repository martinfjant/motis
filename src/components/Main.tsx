import type { ComponentProps } from "react";

/** A page's main content. Every page has exactly one. */
export function Main({
	centerOnMobile,
	...props
}: ComponentProps<"main"> & {
	/** On small screens, centre the content between the header and footer. */
	centerOnMobile?: boolean;
}) {
	return (
		<main
			{...props}
			className={`mx-auto w-full max-w-4xl space-y-4 px-2 py-4 sm:w-9/10 sm:p-4${
				centerOnMobile
					? " max-sm:flex max-sm:flex-1 max-sm:flex-col max-sm:justify-center"
					: ""
			}`}
		/>
	);
}
