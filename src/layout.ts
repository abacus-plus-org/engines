/** Phones: narrow screens, or short touch screens (a phone held sideways). Matches styles.css. */
const PHONE_QUERY = "(max-width: 860px), (max-height: 500px) and (pointer: coarse)";

export const isPhone = () => window.matchMedia(PHONE_QUERY).matches;
