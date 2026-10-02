export type HumanSchedule = {
  segSexInicio: string;
  segSexFim: string;
  sabInicio: string;
  sabFim: string;
  domingo: boolean;
};

function minutes(value: string) {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

export function atendimentoHumanoDisponivel(
  now: Date,
  schedule: HumanSchedule,
  timeZone = "America/Bahia"
) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  const weekday = parts.find(p => p.type === "weekday")?.value ?? "";
  const hour = Number(parts.find(p => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find(p => p.type === "minute")?.value ?? "0");
  const current = hour * 60 + minute;

  if (weekday === "Sun") return schedule.domingo;
  if (weekday === "Sat") {
    return current >= minutes(schedule.sabInicio) && current < minutes(schedule.sabFim);
  }

  return current >= minutes(schedule.segSexInicio) && current < minutes(schedule.segSexFim);
}
