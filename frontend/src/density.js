// One definition of the bands, shared by every badge, bar, map circle and legend.
export const BANDS = [
  { to: 25, status: "Quiet", color: "#10b981", ink: "#0d7a52", soft: "#ebf7f2", advice: "A good time to go." },
  { to: 50, status: "Moderate", color: "#f5b90b", ink: "#855700", soft: "#fef5e7", advice: "Some crowd, but not packed." },
  { to: 75, status: "Busy", color: "#f97316", ink: "#a8410a", soft: "#ffefe3", advice: "Allow extra time." },
  { to: 100, status: "Packed", color: "#ef4444", ink: "#b42318", soft: "#fdecec", advice: "Go later if you can." },
];

export const bandFor = (score) => BANDS.find((b) => score < b.to) ?? BANDS[BANDS.length - 1];

export const CATEGORY = {
  transit: { label: "Stations", one: "station", many: "stations", color: "#00677a" },
  market: { label: "Malls and markets", one: "mall or market", many: "malls and markets", color: "#7b3f86" },
  commercial: { label: "Shops and offices", one: "shop or office", many: "shops and offices", color: "#6b7f89" },
};

export const formatDistance = (m) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);

export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Date and time in India, wherever the visitor's device is. */
export const indiaNow = () => new Date(Date.now() + 5.5 * 3600e3); // read with getUTC*()
const today = () => (indiaNow().getUTCDay() + 6) % 7; // 0 is Monday

/** "When are you going?" Each answer opens the usual pattern on that day. */
export const TRIPS = [
  { id: "today", label: "Today", day: () => null }, // null follows today
  { id: "tomorrow", label: "Tomorrow", day: () => (today() + 1) % 7 },
  { id: "weekend", label: "Weekend", day: () => (today() >= 5 ? null : 5) },
];

export function formatChecked(iso) {
  const options = { timeZone: "Asia/Kolkata" };
  const at = new Date(iso);
  const time = at.toLocaleTimeString("en-IN", { ...options, hour: "numeric", minute: "2-digit" });
  const date = (d) => d.toLocaleDateString("en-IN", { ...options, day: "numeric", month: "short" });
  return date(at) === date(new Date()) ? time : `${date(at)}, ${time}`;
}
