import { useEffect, useState } from "react";

/** Unlit segments behind the lit digits — how a real LCD/LED clock reads. */
const GHOST_TIME = "88:88:88";
const GHOST_PERIOD = "PM";

function Readout({ time, period, className }: { time: string; period: string; className: string }) {
  return (
    <span className={`flex items-baseline gap-2 select-none ${className}`}>
      <span className="font-digital text-3xl sm:text-4xl tracking-wider">{time}</span>
      <span className="font-mono text-sm font-medium">{period}</span>
    </span>
  );
}

export function DigitalClock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const hours24 = now.getHours();
  const period = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const hh = String(hours12).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  const time = `${hh}:${mm}:${ss}`;

  return (
    <div
      className="relative flex items-center justify-center rounded-md border border-border-input/30 bg-bg px-4 py-2 shadow-[inset_0_2px_8px_rgba(0,0,0,.55)]"
      role="timer"
      aria-label={`Hora actual ${hh}:${mm}:${ss} ${period}`}
    >
      <span aria-hidden="true">
        <Readout time={GHOST_TIME} period={GHOST_PERIOD} className="text-accent/10" />
      </span>
      <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center px-4">
        <Readout time={time} period={period} className="text-accent" />
      </span>
    </div>
  );
}
