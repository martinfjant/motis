// Shared, client-safe definitions for agenda/template items.

export const ITEM_TYPES = [
	"open",
	"close",
	"toggle",
	"attendance",
	"person",
	"decision",
	"text",
	"next_meeting",
	"reviewers",
] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
	open: "Mötets öppnande (med tidpunkt)",
	close: "Mötets avslutande (med tidpunkt)",
	toggle: "Ja/nej (t.ex. godkännande av dagordningen)",
	attendance: "Närvaro",
	person: "Val av person",
	decision: "Beslut",
	text: "Fritext",
	next_meeting: "Nästa möte (datum och tid)",
	reviewers: "Val av justerare (bland de närvarande)",
};

/**
 * Points that are matters to discuss, as opposed to formalities like opening
 * the meeting or taking attendance. Only these can be tabled ("bordläggas")
 * or marked for follow-up, which carries them over to the next meeting.
 */
export function canCarryOver(type: ItemType): boolean {
	return type === "text" || type === "decision";
}

/** Points that can have files attached ("Bilaga 1"…): the same ones. */
export const takesAttachments = (type: string) =>
	type === "text" || type === "decision";

/**
 * Where a point must sit: opening the meeting first, then the matters, and
 * last always Övriga frågor, the next meeting and the closing, in that
 * order. Only the matters (slot 1) can be moved.
 */
function slot(item: { type: ItemType; title: string }): 0 | 1 | 2 | 3 | 4 {
	if (item.type === "open") return 0;
	if (item.type === "close") return 4;
	if (item.type === "next_meeting") return 3;
	if (isCatchAllPoint(item.title)) return 2;
	return 1;
}

/**
 * The points in their required order (see slot), the rest in the order
 * they had. (Array sort keeps equal items in order.)
 */
export function inMeetingOrder<T extends { type: ItemType; title: string }>(
	items: T[],
): T[] {
	return [...items].sort((a, b) => slot(a) - slot(b));
}

/**
 * Whether the point at index i can move up (-1) or down (+1): only among
 * the matters, between the opening and Övriga frågor, which stay where
 * they are.
 */
export function canMove(
	items: { type: ItemType; title: string }[],
	i: number,
	direction: -1 | 1,
): boolean {
	const j = i + direction;
	if (j < 0 || j >= items.length) return false;
	return slot(items[i]) === 1 && slot(items[j]) === 1;
}

export const ORDER_MESSAGE =
	"Mötets öppnande är alltid först, och Övriga frågor, Nästa möte och mötets avslutande alltid sist.";

export type Item = {
	id: string;
	position: number;
	title: string;
	type: ItemType;
	description: string;
	/** Only used by attendance items: people who are not board members. */
	extraNames: string[];
	/** Only used by reviewers items: how many justerare, 1 or 2. */
	reviewerCount: ReviewerCount;
	/**
	 * Only used by toggle (ja/nej) items: what the protocol says for each
	 * answer, e.g. "Dagordningen godkändes.". Empty means "Ja" / "Nej".
	 */
	yesText: string;
	noText: string;
};

export type ReviewerCount = 1 | 2;
export const DEFAULT_REVIEWER_COUNT: ReviewerCount = 2;

export function toReviewerCount(v: unknown): ReviewerCount {
	return Number(v) === 1 ? 1 : 2;
}

/**
 * A board member as a reference that survives name and title changes:
 * "user:<id>" for members with an account, "unregistered:<id>" for those
 * without. Used to find a justerare's email address.
 */
export type MemberRef = `user:${string}` | `unregistered:${string}`;

/**
 * A chosen justerare: the name as written in the protocol, and who it is
 * (always stored; left out of public views).
 */
export type Reviewer = { name: string; member?: MemberRef };

/** A board member who can be chosen as justerare, if present at the meeting. */
export type ReviewerCandidate = {
	member: MemberRef;
	/** As written in the protocol, "Namn (Titel)", the same as in attendance. */
	label: string;
	/** Whether there is an address to send the protocol to. */
	hasEmail: boolean;
};

export function isItemType(v: unknown): v is ItemType {
	return (ITEM_TYPES as readonly unknown[]).includes(v);
}

/** What was recorded for a point at the meeting. Which fields apply depends on the type. */
export type ProtocolValue = {
	/**
	 * Dealt with: "Klar" was pressed, or the point was settled by a choice.
	 * Not set on tabled points, which were not dealt with.
	 */
	done?: boolean;
	/** toggle: the answer, e.g. whether the agenda was approved. */
	answer?: boolean;
	/**
	 * open/close: when it happened; next_meeting: when the next meeting is.
	 * Local wall-clock "YYYY-MM-DDTHH:MM".
	 */
	at?: string;
	/** attendance: names of everyone present (snapshot, not account ids). */
	present?: string[];
	/** person: the chosen person's name. */
	person?: string;
	/**
	 * reviewers: the chosen justerare, as many as the point asks for, all
	 * among those present.
	 */
	reviewers?: Reviewer[];
	/** decision: the decision as it should read in the minutes. */
	decision?: string;
	/**
	 * decision: who reserved themselves against it ("reserverade sig mot
	 * beslutet"), as written in the attendance, all among those present.
	 */
	reservations?: string[];
	/** All types: free-form minutes for the point. */
	notes?: string;
	/** Tabled ("bordlagd"): not dealt with, moved to the next meeting. */
	tabled?: boolean;
	/** Dealt with, but to be followed up at the next meeting. */
	followUp?: boolean;
	/**
	 * With followUp: the point's title on the next agenda, when it isn't the
	 * point's own (a matter raised under "Övriga frågor" needs a name).
	 */
	followUpTitle?: string;
	/**
	 * The other protocols the notes and decision refer to with #, as
	 * { "#Styrelsemöte 12-11-2026": protocol id }; set by the server when
	 * the point is saved (see protocol-refs.ts).
	 */
	links?: Record<string, string>;
};

/**
 * Where a point is at the meeting: still to be dealt with ("open"), dealt
 * with ("done") or moved to the next meeting ("tabled").
 */
export type PointState = "open" | "done" | "tabled";

export function pointState(v: ProtocolValue): PointState {
	if (v.tabled) return "tabled";
	if (v.done) return "done";
	return "open";
}

/**
 * The points still to deal with before the meeting can be closed: neither
 * done nor tabled. The closing point itself doesn't count.
 */
export function unfinishedPoints(
	items: { title: string; type: ItemType; value: ProtocolValue }[],
): string[] {
	return items
		.filter((i) => i.type !== "close" && pointState(i.value) === "open")
		.map((i) => i.title);
}

/** Why the meeting can't be closed yet, naming what is left. */
export function unfinishedMessage(titles: string[]): string {
	return `Alla punkter måste vara klara eller bordlagda innan mötet avslutas. Kvar: ${titles.join(", ")}.`;
}

/** The flags that carry a point over to the next meeting. */
export type CarryOverFlags = Pick<
	ProtocolValue,
	"tabled" | "followUp" | "followUpTitle"
>;

/**
 * "Övriga frågor": the catch-all for matters raised at the meeting. A
 * follow-up from it is its own point on the next agenda, never a note on
 * the next meeting's Övriga frågor.
 */
export function isCatchAllPoint(title: string) {
	return title.trim().toLowerCase() === "övriga frågor";
}

/** The title a followed-up point gets on the next agenda. */
export function followUpTitle(item: { title: string; value: ProtocolValue }) {
	const named = item.value.followUpTitle?.trim();
	if (named) return named;
	return isCatchAllPoint(item.title)
		? "Uppföljning från övriga frågor"
		: item.title;
}

export type ProtocolItem = Item & { value: ProtocolValue };

/**
 * How a board member is written in protocols: "Namn Namnsson (Sekreterare)",
 * or just the name if they have no title.
 */
export function personLabel(name: string, title: string): string {
	return title ? `${name} (${title})` : name;
}

/**
 * A person point that chooses the meeting's secretary, recognised by its
 * title ("Val av sekreterare", "Mötessekreterare"…). The secretary writes
 * the minutes, so they can't also be a justerare of them.
 */
export function isSecretaryPoint(item: { type: ItemType; title: string }) {
	return item.type === "person" && /sekreterare/i.test(item.title);
}

/**
 * A person point that chooses the meeting's chair ("Val av ordförande",
 * "Mötesordförande"…), but not a vice chair. The chair signs the minutes
 * along with the justerare.
 */
export function isChairPoint(item: { type: ItemType; title: string }) {
	return (
		item.type === "person" &&
		/ordförande/i.test(item.title) &&
		!/vice/i.test(item.title)
	);
}

/** "Anna Andersson (Kassör)" → "Anna Andersson". */
const plainName = (label: string) =>
	label.replace(/\s*\([^)]*\)\s*$/, "").trim();

/**
 * The board member a name in a protocol stands for: the one with that
 * label ("Namn (Titel)"), or else the only one with that plain name (their
 * title may have changed since the meeting). Undefined for anyone else,
 * such as a chair from outside the board.
 */
export function findCandidate(
	name: string,
	candidates: ReviewerCandidate[],
): ReviewerCandidate | undefined {
	const exact = candidates.find((c) => c.label === name);
	if (exact) return exact;
	const byName = candidates.filter(
		(c) => plainName(c.label) === plainName(name),
	);
	return byName.length === 1 ? byName[0] : undefined;
}

/** A justerare, the meeting's chair, or a chair who is also justerare. */
export type ReviewRole = "reviewer" | "chair" | "both";

export const ROLE_LABEL: Record<ReviewRole, string> = {
	reviewer: "justerare",
	chair: "mötesordförande",
	both: "mötesordförande och justerare",
};

/** Why the protocol is sent to someone, after "… till dig". */
export const REVIEW_PURPOSE: Record<ReviewRole, string> = {
	reviewer: "för justering",
	chair: "för underskrift som mötesordförande",
	both: "för justering och underskrift som mötesordförande",
};

/** Someone a protocol is sent to for justering. */
export type Signer = { member: MemberRef; name: string; role: ReviewRole };

/**
 * Who a protocol is sent to for justering: the meeting's chair first, then
 * the chosen justerare, each once. outsideChairs are chairs who aren't on
 * the board, so there is nowhere to send it to them.
 */
export function protocolSigners(
	items: ProtocolItem[],
	candidates: ReviewerCandidate[],
): { signers: Signer[]; outsideChairs: string[] } {
	const signers: Signer[] = [];
	const outsideChairs: string[] = [];
	for (const item of items) {
		if (!isChairPoint(item) || item.value.tabled || !item.value.person)
			continue;
		const found = findCandidate(item.value.person, candidates);
		if (!found) outsideChairs.push(item.value.person);
		else if (!signers.some((s) => s.member === found.member))
			signers.push({
				member: found.member,
				name: item.value.person,
				role: "chair",
			});
	}
	for (const item of items) {
		if (item.type !== "reviewers" || item.value.tabled) continue;
		for (const r of item.value.reviewers ?? []) {
			if (!r.member) continue;
			const same = signers.find((s) => s.member === r.member);
			if (!same)
				signers.push({ member: r.member, name: r.name, role: "reviewer" });
			else if (same.role === "chair") same.role = "both";
		}
	}
	return { signers, outsideChairs };
}

/** The names chosen as secretary in a protocol. */
export function secretaryNames(items: ProtocolItem[]): string[] {
	return items.flatMap((i) =>
		isSecretaryPoint(i) && i.value.person ? [i.value.person] : [],
	);
}

/** Everyone marked present in a protocol's attendance points. */
export function presentNames(items: ProtocolItem[]): string[] {
	return [
		...new Set(
			items.flatMap((i) =>
				i.type === "attendance" ? (i.value.present ?? []) : [],
			),
		),
	];
}

/** The names chosen as justerare in a protocol. */
export function reviewerNames(items: ProtocolItem[]): string[] {
	return items.flatMap((i) =>
		i.type === "reviewers" ? (i.value.reviewers ?? []).map((r) => r.name) : [],
	);
}

/** A change made after a protocol was closed: who (as written) and when (UTC). */
export type ProtocolEdit = { userName: string; editedAt: string };

// ---------- Justering (see reviews.server.ts) ----------

export type ReviewStatus = "pending" | "approved" | "declined";

export type Review = {
	id: string;
	name: string;
	email: string;
	role: ReviewRole;
	status: ReviewStatus;
	/** Why it was declined; "" otherwise. */
	comment: string;
	/** ISO 8601 UTC, or null while pending. */
	decidedAt: string | null;
	/**
	 * The drawn signature given when approving: clean SVG (see signature.ts),
	 * or a PNG data URL for older approvals; null while pending or declined.
	 */
	signature: string | null;
};

/** The latest sending of a protocol for justering. */
export type ReviewRound = {
	round: number;
	sentAt: string;
	sentByName: string;
	reviews: Review[];
	/**
	 * Declined if anyone declined, approved once everyone has approved,
	 * otherwise pending.
	 */
	state: ReviewStatus;
	/** The protocol has changed since it was sent, so the round no longer holds. */
	changed: boolean;
};

/**
 * A justerat protocol's justering: who approved it, when, and their drawn
 * signatures. Shown with the protocol and in its downloads.
 */
export type Justering = {
	reviewers: {
		name: string;
		role: ReviewRole;
		/** ISO 8601 UTC. */
		approvedAt: string;
		/**
		 * Clean SVG, a PNG data URL for older approvals, or null for approvals
		 * from before signatures.
		 */
		signature: string | null;
	}[];
};
