import {
	createRootRoute,
	HeadContent,
	Link,
	Outlet,
	Scripts,
	useLocation,
	useRouter,
	useRouterState,
} from "@tanstack/react-router";
import { ConfirmProvider } from "#/components/ConfirmDialog";
import { Icon } from "#/components/Icon";
import { NotFound } from "#/components/NotFound";
import { SearchField } from "#/components/SearchField";
import { UserMenu } from "#/components/UserMenu";
import { getCurrentUser, logOut } from "#/server/auth.functions";
import { getFooterLinks } from "#/server/pages.functions";
import type { FooterLink } from "#/server/pages.server";
import tailwindCss from "../tailwind.css?url";

export const Route = createRootRoute({
	beforeLoad: async () => ({ user: await getCurrentUser() }),
	// The footer's links to the static pages. They only change with a new
	// version of the app, so they are fetched once.
	loader: async () => ({ footerLinks: await getFooterLinks() }),
	staleTime: Number.POSITIVE_INFINITY,
	head: () => ({
		meta: [
			{ charSet: "utf-8" },
			{ name: "viewport", content: "width=device-width, initial-scale=1" },
			{ title: "Mötis" },
		],
		links: [
			{ rel: "stylesheet", href: tailwindCss },
			// The balloon (Ionicons, MIT; see README): the .ico for browsers
			// without SVG favicons, a PNG for iOS home screens, and the manifest
			// with the larger sizes for Android.
			{ rel: "icon", href: "/favicon.ico", sizes: "16x16 32x32 48x48" },
			{ rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
			{ rel: "apple-touch-icon", href: "/icon-180.png" },
			{ rel: "manifest", href: "/site.webmanifest" },
		],
	}),
	shellComponent: RootDocument,
	component: () => <Outlet />,
	notFoundComponent: NotFound,
});

/** The header's buttons: glass boxes like the cards. */
const GLASS =
	"rounded-xl border border-glass-line bg-glass shadow-2xs backdrop-blur-md [--color-link:var(--color-link-on-glass)]";

/** A header link in a glass box like the menu button, without the link look. */
const HEADER_LINK = `${GLASS} flex items-center text-ink no-underline whitespace-nowrap hover:bg-surface-muted hover:text-ink hover:shadow-2xs active:top-0 active:bg-surface-muted active:shadow-2xs`;

/** A header link shown as just an icon. */
const ICON_BUTTON = `${HEADER_LINK} px-3`;

/** A header link with an icon and text, spaced like the menu button. */
const TEXT_BUTTON = `${HEADER_LINK} gap-2 px-3 md:px-5`;

function SiteHeader() {
	const { user } = Route.useRouteContext();
	const router = useRouter();
	// On the results page the field shows what was searched for.
	const searched = useLocation({
		select: (l) =>
			l.pathname === "/sok"
				? String((l.search as { q?: unknown }).q ?? "")
				: "",
	});

	async function handleLogOut(e: React.FormEvent) {
		e.preventDefault();
		await logOut();
		await router.invalidate();
		await router.navigate({ to: "/" });
	}

	// As wide as the cards (see Main), so the name and the menu line up with
	// their edges, and the search field in between.
	return (
		<header className="mx-auto flex w-full max-w-4xl flex-row items-center justify-between gap-3 px-2 py-3 sm:w-9/10 sm:gap-5 sm:px-4 sm:py-5">
			{/* Never squeezed onto two lines: the search field gives way instead. */}
			<div className="shrink-0 whitespace-nowrap">
				{/*
				 * The name, not a link like the others: the button yellow, with a
				 * soft shadow so it can be read on light parts of the background too.
				 */}
				<Link
					to="/"
					className="text-3xl font-bold text-button sm:text-4xl no-underline [text-shadow:0_1px_3px_rgb(0_0_0/0.55)] hover:bg-transparent hover:text-button hover:underline hover:shadow-none active:bg-transparent active:shadow-none"
				>
					Mötis
					{/* Still in beta: a β in the strong accent colour (between hover and pressed). */}
					<span title="Beta" className="ml-1 inline-block text-accent-strong">
						<span aria-hidden="true">β</span>
						<span className="sr-only"> (beta)</span>
					</span>
				</Link>
			</div>
			{/* Between the name and the menu on wider screens; on phones it's under "Sök" in the menu. */}
			{user && (
				<SearchField
					key={searched}
					defaultValue={searched}
					className="hidden w-md min-w-0 md:block"
				/>
			)}
			{/* The buttons side by side, kept together at the right edge. */}
			<nav aria-label="Huvudmeny" className="flex self-stretch">
				{user ? (
					<ul className="flex gap-2">
						{/* On small screens, instead of the header's search field. */}
						<li className="flex md:hidden">
							<Link
								to="/sok"
								search={{ q: "" }}
								aria-label="Sök"
								title="Sök"
								className={ICON_BUTTON}
							>
								<Icon name="search" className="size-5" />
							</Link>
						</li>
						<li className="flex">
							<Link
								to="/"
								aria-label="Mina föreningar"
								title="Mina föreningar"
								className={ICON_BUTTON}
							>
								<Icon name="home" className="size-5" />
							</Link>
						</li>
						<li className={`${GLASS} flex`}>
							<UserMenu
								name={user.name}
								siteAdmin={user.siteAdmin}
								onLogOut={handleLogOut}
							/>
						</li>
					</ul>
				) : (
					<ul className="flex gap-2">
						<li className="flex">
							<Link to="/logga-in" className={TEXT_BUTTON}>
								<Icon name="log-in" className="size-5" />
								Logga in
							</Link>
						</li>
						<li className="flex">
							<Link to="/registrera" className={TEXT_BUTTON}>
								<Icon name="user-plus" className="size-5" />
								Skapa konto
							</Link>
						</li>
					</ul>
				)}
			</nav>
		</header>
	);
}

/**
 * Links to the static pages marked "footer" (content/sidor/), on every
 * page. Read from the router's state rather than the root's loader data,
 * since the shell also renders when that data isn't there (an error).
 */
function SiteFooter() {
	const links = useRouterState({
		select: (s) =>
			(
				s.matches.find((m) => m.routeId === "__root__")?.loaderData as
					| { footerLinks?: FooterLink[] }
					| undefined
			)?.footerLinks ?? [],
	});
	if (links.length === 0) return null;
	return (
		// Glass, like the main menu at the top, so the links read on any background.
		<footer className="mx-auto mt-auto w-full max-w-4xl px-2 pb-6 sm:w-9/10 sm:px-4">
			<nav
				aria-label="Om Mötis"
				className="rounded-xl border border-glass-line bg-glass shadow-2xs backdrop-blur-md [--color-link:var(--color-link-on-glass)]"
			>
				<ul className="flex flex-wrap justify-center gap-x-5 gap-y-2 px-5 py-3">
					{links.map((l) => (
						<li key={l.path}>
							<Link to="/$" params={{ _splat: l.path }}>
								{l.title}
							</Link>
						</li>
					))}
				</ul>
			</nav>
		</footer>
	);
}

function RootDocument({ children }: { children: React.ReactNode }) {
	return (
		<html lang="sv">
			<head>
				<HeadContent />
			</head>
			{/* A column at least the window's height, so the footer (mt-auto) sits
			    at the bottom even when the page has little on it. */}
			<body className="flex min-h-dvh flex-col">
				<ConfirmProvider>
					<SiteHeader />
					{children}
					<SiteFooter />
				</ConfirmProvider>
				<Scripts />
			</body>
		</html>
	);
}
