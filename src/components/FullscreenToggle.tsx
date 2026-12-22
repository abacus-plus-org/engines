import { useEffect, useState } from "react";

const ENTER = "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5";
const EXIT = "M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5";

/** Hidden where the browser can't go fullscreen (e.g. Safari on iPhone). */
export function FullscreenToggle() {
  const [active, setActive] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    const onChange = () => setActive(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  if (!document.fullscreenEnabled) return null;

  const label = active ? "Exit fullscreen" : "Fullscreen";
  const toggle = () => {
    const change = active
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    change.catch(() => {});
  };
  return (
    <button
      type="button"
      className="round fullscreen-toggle"
      aria-label={label}
      title={label}
      onClick={toggle}
    >
      <svg
        width={18}
        height={18}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={active ? EXIT : ENTER} />
      </svg>
    </button>
  );
}
