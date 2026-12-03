/* Good Dog: the Dog Online day.
   Daily puzzles reset at midnight Pacific time (America/Los_Angeles).
   Shared by the daily puzzle pages so they all roll over together.

   GoodDaily.today()          -> "2026-12-03" (the game's current day)
   GoodDaily.msUntilReset()   -> milliseconds until the next midnight Pacific
   GoodDaily.formatDuration() -> "3h 12m" / "8m"
   GoodDaily.onNewDay(fn)     -> calls fn(newDay, oldDay) when the day changes
                                 while the page is open (checked every 30 s
                                 and when the tab comes back into view) */
(function (root) {
  "use strict";
  const ZONE = "America/Los_Angeles";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });

  function zoneNow(now) {
    const p = {};
    for (const { type, value } of parts.formatToParts(now || new Date())) p[type] = value;
    return { day: `${p.year}-${p.month}-${p.day}`, second: +p.hour * 3600 + +p.minute * 60 + +p.second };
  }

  function today(now) { return zoneNow(now).day; }

  // Step forward to the moment the date changes. A daylight-saving switch
  // can make a day 23 or 25 hours long, so check rather than assume 24 h.
  function msUntilReset(now) {
    const t = (now || new Date()).getTime();
    const start = zoneNow(new Date(t));
    let ms = Math.max(1000, (86400 - start.second) * 1000);
    for (let i = 0; i < 3; i++) {
      const at = zoneNow(new Date(t + ms));
      if (at.day === start.day) ms += (86400 - at.second) * 1000; // landed short (25-h day)
      else if (at.second > 0) ms -= at.second * 1000;              // went past (23-h day)
      else break;
    }
    return ms;
  }

  function formatDuration(ms) {
    const minutes = Math.max(0, Math.ceil(ms / 60000));
    const h = Math.floor(minutes / 60), m = minutes % 60;
    return h ? `${h}h ${m}m` : `${m}m`;
  }

  function onNewDay(fn) {
    let day = today();
    const check = () => {
      const now = today();
      if (now !== day) { const old = day; day = now; fn(now, old); }
    };
    setInterval(check, 30 * 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
    return check;
  }

  root.GoodDaily = { ZONE, today, msUntilReset, formatDuration, onNewDay };
})(window);
