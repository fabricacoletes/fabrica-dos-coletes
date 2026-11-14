const TIME_ZONE = "America/Bahia";

function partesLocais(data: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(data);

  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);

  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
  };
}

function dateKeyUTC(d: Date) {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function pascoa(ano: number) {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(ano, mes - 1, dia));
}

function somarDiasUTC(d: Date, dias: number) {
  const copy = new Date(d.getTime());
  copy.setUTCDate(copy.getUTCDate() + dias);
  return copy;
}

export function feriados(ano: number) {
  const easter = pascoa(ano);
  const moveis = [
    somarDiasUTC(easter, -2), // Sexta-feira Santa
    somarDiasUTC(easter, 60), // Corpus Christi
  ];

  const fixos = [
    [1, 1],   // Confraternização Universal
    [4, 21],  // Tiradentes
    [5, 1],   // Dia do Trabalho
    [6, 24],  // São João (Bahia)
    [7, 2],   // Independência da Bahia
    [9, 7],   // Independência do Brasil
    [10, 12], // Nossa Senhora Aparecida
    [11, 2],  // Finados
    [11, 15], // Proclamação da República
    [11, 20], // Consciência Negra
    [12, 8],  // Nossa Senhora da Conceição da Praia (Salvador)
    [12, 25], // Natal
  ].map(([mes, dia]) => new Date(Date.UTC(ano, mes - 1, dia)));

  return new Set([...fixos, ...moveis].map(dateKeyUTC));
}

function ehDiaUtil(d: Date) {
  const weekDay = d.getUTCDay();
  if (weekDay === 0 || weekDay === 6) return false;
  return !feriados(d.getUTCFullYear()).has(dateKeyUTC(d));
}

function proximoDiaUtil(d: Date) {
  let atual = new Date(d.getTime());
  while (!ehDiaUtil(atual)) atual = somarDiasUTC(atual, 1);
  return atual;
}

export function calcularDataPrevistaEntrega(fechamento: Date, diasUteis: number) {
  if (!Number.isInteger(diasUteis) || diasUteis <= 0) return null;

  const local = partesLocais(fechamento);
  let cursor = new Date(Date.UTC(local.year, local.month - 1, local.day));

  // O dia em que a produção/layout é aprovado conta como o 1º dia útil,
  // independentemente do horário. Fins de semana e feriados nunca contam.
  if (!ehDiaUtil(cursor)) {
    cursor = proximoDiaUtil(somarDiasUTC(cursor, 1));
  }

  let contados = 1;

  while (contados < diasUteis) {
    cursor = somarDiasUTC(cursor, 1);
    if (ehDiaUtil(cursor)) contados += 1;
  }

  return dateKeyUTC(cursor);
}
