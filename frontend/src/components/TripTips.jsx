import { DAYS, bandFor, indiaNow } from "../density.js";
import Icon from "./Icon.jsx";
import { slotName } from "./TypicalBusy.jsx";

const LAST_START = 20; // do not send people out after 10 pm just because it is quiet

/** The quietest usual slot still ahead on the chosen day: [headline, detail]. */
function bestTime({ data, ready, error, scored, shownDay }) {
  if (error) return ["Not available", "Usual busy hours didn’t load."];
  if (!ready) return ["Checking…", "Looking at usual busy hours."];
  if (!scored.length) return ["Not known", "We don’t have usual busy hours here."];
  const isToday = shownDay === data.today;
  const day = isToday ? "today" : `on ${DAYS[shownDay]}`;
  const hour = indiaNow().getUTCHours();
  const left = scored.filter((s) => s.hour <= LAST_START && (!isToday || s.hour + 2 > hour));
  if (!left.length) return ["Tomorrow", "It’s late today. Pick another day below."];
  const best = left.reduce((a, b) => (b.score < a.score ? b : a));
  const most = Math.max(...left.map((s) => s.score));
  if (left.length > 1 && most - best.score < 5) {
    return ["Any time", `Usually about the same all day ${day}.`];
  }
  const usual = `The quietest time ${isToday ? "left today" : day}. Usually ${bandFor(best.score).status.toLowerCase()}.`;
  return best.now ? ["Now", usual] : [slotName(best.hour), usual];
}

function roads(traffic) {
  if (!traffic) return ["No live traffic", "We can’t see traffic on the roads here."];
  const { current_speed: now, free_flow_speed: clear } = traffic;
  const share = now / clear;
  const headline = share >= 0.9 ? "Roads are clear" : share >= 0.6 ? "A bit slow" : "Slow traffic";
  return [headline, `Cars are moving at ${now} km/h. On a clear road it’s ${clear} km/h.`];
}

function Tip({ icon, title, text: [headline, detail], className, ink }) {
  return (
    <div className={`rounded-xl border p-4 ${className}`}>
      <h3 className={`flex items-center gap-1.5 text-xs font-semibold ${ink}`}>
        <Icon name={icon} size={16} />
        {title}
      </h3>
      <p className="mt-2 leading-snug font-bold">{headline}</p>
      <p className="mt-1 text-sm leading-snug text-muted">{detail}</p>
    </div>
  );
}

export default function TripTips({ result, typical }) {
  return (
    <div className="grid grid-cols-2 gap-3" aria-live="polite">
      <Tip
        icon="clock"
        title="Best time to go"
        text={bestTime(typical)}
        className="border-accent/15 bg-tint"
        ink="text-accent"
      />
      <Tip
        icon="car"
        title="Road traffic"
        text={roads(result.traffic)}
        className="border-rule bg-wash"
        ink="text-muted"
      />
    </div>
  );
}
