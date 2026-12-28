// PAINEL DO DIA: agenda, clima e prazos (Scriptable, widget grande)

// ====== EDITE AQUI ======================================================
const CONFIG = {
  // Cidade do clima, ex.: "Campinas". Vazio ("") usa a localização do iPhone.
  cidade: "",

  // Prazos: datas em DD/MM/AAAA. Aparecem os 3 mais próximos.
  prazos: [
    { nome: "Exemplo: Obra A", inicio: "01/11/2026", entrega: "30/01/2027" },
    { nome: "Exemplo: Projeto B", inicio: "01/12/2026", entrega: "15/03/2027" },
    { nome: "Exemplo: Reforma C", inicio: "15/12/2026", entrega: "30/06/2027" },
  ],

  // Calendários a mostrar, ex.: ["Trabalho"]. Vazio ([]) mostra todos.
  calendarios: [],

  // Quantos dias à frente procurar compromissos.
  diasAgenda: 7,

  // Cor de destaque (hexadecimal).
  corDestaque: "#E08A2E",
};
// ====== FIM DA EDIÇÃO ===================================================

const COR = {
  fundo: Color.dynamic(new Color("#F7F6F3"), new Color("#17191C")),
  texto: Color.dynamic(new Color("#1D1F22"), new Color("#F2F1EE")),
  suave: Color.dynamic(new Color("#62666C"), new Color("#A0A4AA")),
  trilho: Color.dynamic(new Color("#DDDBD5"), new Color("#33373C")),
  chuva: Color.dynamic(new Color("#1F6FB2"), new Color("#6DB3EC")),
  alerta: Color.dynamic(new Color("#C0392B"), new Color("#FF7B6B")),
  destaque: new Color(CONFIG.corDestaque),
};
const LARGURA = 326;
const DIA_MS = 86400000;
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const SEMANA_LONGA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho",
  "agosto", "setembro", "outubro", "novembro", "dezembro"];

// ---------- Datas ----------
const doisDigitos = (n) => String(n).padStart(2, "0");
const inicioDoDia = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const diasEntre = (a, b) => Math.round((inicioDoDia(b) - inicioDoDia(a)) / DIA_MS);

function lerData(texto) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(texto || "").trim());
  if (!m) return null;
  const d = new Date(+m[3], +m[2] - 1, +m[1]);
  return d.getMonth() === +m[2] - 1 && d.getDate() === +m[1] ? d : null;
}

// ---------- Dados ----------
async function buscarAgenda(agora) {
  try {
    const fim = new Date(inicioDoDia(agora).getTime() + CONFIG.diasAgenda * DIA_MS);
    let calendarios = await Calendar.forEvents();
    if (CONFIG.calendarios.length) {
      calendarios = calendarios.filter((c) => CONFIG.calendarios.includes(c.title));
      if (!calendarios.length) return { erro: "Calendário não encontrado: confira o nome" };
    }
    const eventos = await CalendarEvent.between(inicioDoDia(agora), fim, calendarios);
    return {
      eventos: eventos
        .filter((e) => e.endDate > agora)
        .sort((a, b) => a.startDate - b.startDate)
        .slice(0, 3),
    };
  } catch (e) {
    return { erro: "Permita o acesso ao Calendário nos Ajustes" };
  }
}

async function buscarLocal() {
  if (CONFIG.cidade) {
    const r = await new Request("https://geocoding-api.open-meteo.com/v1/search?count=1&language=pt&countryCode=BR&name=" +
      encodeURIComponent(CONFIG.cidade)).loadJSON();
    if (!r.results || !r.results.length) throw new Error("Cidade não encontrada");
    return { lat: r.results[0].latitude, lon: r.results[0].longitude, nome: r.results[0].name };
  }
  Location.setAccuracyToKilometer();
  const p = await Location.current();
  let nome = "Local atual";
  try {
    const g = await Location.reverseGeocode(p.latitude, p.longitude);
    nome = g[0].locality || nome;
  } catch (e) {}
  return { lat: p.latitude, lon: p.longitude, nome };
}

// Se a internet ou a localização falhar, usa a última previsão (até 12 horas).
async function buscarClima(agora) {
  const fm = FileManager.local();
  const arquivo = fm.joinPath(fm.cacheDirectory(), "painel-do-dia-clima.json");
  try {
    const local = await buscarLocal();
    const req = new Request("https://api.open-meteo.com/v1/forecast?latitude=" + local.lat.toFixed(2) +
      "&longitude=" + local.lon.toFixed(2) + "&current=temperature_2m,weather_code" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max" +
      "&timezone=auto&forecast_days=4");
    req.timeoutInterval = 10;
    const dados = await req.loadJSON();
    if (!dados.daily || !dados.current) throw new Error("Resposta inválida");
    const clima = { cidade: CONFIG.cidade, nome: local.nome, hora: agora.getTime(), dados };
    fm.writeString(arquivo, JSON.stringify(clima));
    return clima;
  } catch (e) {
    try {
      const salvo = JSON.parse(fm.readString(arquivo));
      if (salvo.cidade === CONFIG.cidade && agora - salvo.hora < DIA_MS / 2) return salvo;
    } catch (e2) {}
    return null;
  }
}

function prepararPrazos(agora) {
  return CONFIG.prazos
    .map((p) => {
      const entrega = lerData(p.entrega);
      const inicio = lerData(p.inicio);
      if (!entrega) return { nome: p.nome, invalido: true, dias: -Infinity };
      const total = inicio ? diasEntre(inicio, entrega) : 0;
      const progresso = total > 0 ? Math.min(1, Math.max(0, diasEntre(inicio, agora) / total)) : null;
      return { nome: p.nome, entrega, dias: diasEntre(agora, entrega), progresso };
    })
    .sort((a, b) => a.dias - b.dias)
    .slice(0, 3);
}

function iconeClima(c) {
  if (c === 0) return "sun.max.fill";
  if (c <= 2) return "cloud.sun.fill";
  if (c === 3) return "cloud.fill";
  if (c <= 48) return "cloud.fog.fill";
  if (c <= 57) return "cloud.drizzle.fill";
  if (c <= 67) return "cloud.rain.fill";
  if (c <= 77) return "cloud.snow.fill";
  if (c <= 86) return "cloud.heavyrain.fill";
  return "cloud.bolt.rain.fill";
}

// ---------- Desenho ----------
function texto(pai, conteudo, fonte, cor) {
  const t = pai.addText(String(conteudo));
  t.font = fonte;
  t.textColor = cor;
  t.lineLimit = 1;
  return t;
}

function icone(pai, nome, tamanho) {
  const img = pai.addImage(SFSymbol.named(nome).image);
  img.imageSize = new Size(tamanho, tamanho);
  img.tintColor = COR.destaque;
}

function linha(pai) {
  const s = pai.addStack();
  s.layoutHorizontally();
  s.centerAlignContent();
  return s;
}

function titulo(w, nome) {
  texto(w, nome, Font.semiboldSystemFont(12), COR.suave);
  w.addSpacer(5);
}

function desenharCabecalho(w, agora, clima) {
  const l = linha(w);
  const data = l.addStack();
  data.layoutVertically();
  texto(data, SEMANA_LONGA[agora.getDay()], Font.boldSystemFont(22), COR.texto);
  texto(data, `${agora.getDate()} de ${MESES[agora.getMonth()]}`, Font.systemFont(13), COR.suave);
  l.addSpacer();
  if (!clima) return;
  icone(l, iconeClima(clima.dados.current.weather_code), 26);
  l.addSpacer(8);
  const temp = l.addStack();
  temp.layoutVertically();
  texto(temp, `${Math.round(clima.dados.current.temperature_2m)}°`, Font.boldSystemFont(22), COR.texto);
  texto(temp, clima.nome, Font.systemFont(13), COR.suave);
}

function desenharClima(w, agora, clima) {
  if (!clima) {
    texto(w, "Clima indisponível: confira internet e localização", Font.systemFont(13), COR.suave);
    return;
  }
  const d = clima.dados.daily;
  const l = linha(w);
  let mostrados = 0;
  for (let i = 0; i < d.time.length && mostrados < 3; i++) {
    const [a, m, dia] = d.time[i].split("-").map(Number);
    const data = new Date(a, m - 1, dia);
    const falta = diasEntre(agora, data);
    if (falta < 0) continue;
    if (mostrados++) l.addSpacer();
    const c = l.addStack();
    c.layoutVertically();
    c.size = new Size(104, 0);
    const topo = linha(c);
    icone(topo, iconeClima(d.weather_code[i]), 15);
    topo.addSpacer(5);
    texto(topo, falta === 0 ? "hoje" : SEMANA[data.getDay()], Font.semiboldSystemFont(13), COR.texto);
    topo.addSpacer(5);
    texto(topo, `${Math.round(d.temperature_2m_min[i])}–${Math.round(d.temperature_2m_max[i])}°`,
      Font.systemFont(13), COR.texto);
    const chuva = d.precipitation_probability_max[i];
    texto(c, `chuva ${chuva == null ? "–" : chuva + "%"}`, Font.systemFont(11), chuva >= 50 ? COR.chuva : COR.suave);
    texto(c, `vento ${Math.round(d.wind_speed_10m_max[i])} km/h`, Font.systemFont(11), COR.suave);
  }
}

function quando(e, agora) {
  const falta = diasEntre(agora, e.startDate);
  const dia = falta <= 0 ? "hoje" : falta === 1 ? "amanhã" : `${SEMANA[e.startDate.getDay()]} ${e.startDate.getDate()}`;
  if (e.isAllDay) return falta <= 0 ? "dia todo" : dia;
  if (e.startDate <= agora) return "agora";
  const hora = `${doisDigitos(e.startDate.getHours())}:${doisDigitos(e.startDate.getMinutes())}`;
  return falta === 0 ? hora : `${dia} ${hora}`;
}

function desenharAgenda(w, agora, agenda) {
  const s = w.addStack();
  s.layoutVertically();
  s.url = "calshow://";
  titulo(s, "Agenda");
  if (agenda.erro || !agenda.eventos.length) {
    texto(s, agenda.erro || `Nada marcado nos próximos ${CONFIG.diasAgenda} dias`, Font.systemFont(14), COR.texto);
    return;
  }
  agenda.eventos.forEach((e, i) => {
    if (i) s.addSpacer(5);
    const l = linha(s);
    const h = l.addStack();
    h.size = new Size(98, 0);
    texto(h, quando(e, agora), Font.mediumSystemFont(14), COR.destaque);
    h.addSpacer();
    texto(l, e.title || "Sem título", Font.systemFont(14), COR.texto);
    l.addSpacer();
  });
}

function rotuloPrazo(p) {
  if (p.invalido) return "data inválida";
  if (p.dias < -1) return `${-p.dias} dias de atraso`;
  if (p.dias === -1) return "1 dia de atraso";
  if (p.dias === 0) return "entrega hoje";
  return p.dias === 1 ? "falta 1 dia" : `faltam ${p.dias} dias`;
}

function desenharPrazos(w, prazos) {
  titulo(w, "Prazos");
  if (!prazos.length) texto(w, "Nenhum prazo cadastrado", Font.systemFont(14), COR.texto);
  prazos.forEach((p, i) => {
    if (i) w.addSpacer(7);
    const urgente = p.dias <= 7;
    const l = linha(w);
    texto(l, p.nome, Font.systemFont(14), COR.texto);
    l.addSpacer();
    texto(l, rotuloPrazo(p), Font.mediumSystemFont(13), urgente ? COR.alerta : COR.suave);
    if (p.progresso == null) return;
    w.addSpacer(4);
    const trilho = w.addStack();
    trilho.layoutHorizontally();
    trilho.size = new Size(LARGURA, 4);
    trilho.backgroundColor = COR.trilho;
    trilho.cornerRadius = 2;
    const cheio = trilho.addStack();
    cheio.size = new Size(Math.max(4, LARGURA * p.progresso), 4);
    cheio.backgroundColor = urgente ? COR.alerta : COR.destaque;
    cheio.cornerRadius = 2;
    trilho.addSpacer();
  });
}

// ---------- Execução ----------
const agora = new Date();
const agenda = await buscarAgenda(agora);
const clima = await buscarClima(agora);

const widget = new ListWidget();
widget.backgroundColor = COR.fundo;
widget.setPadding(16, 18, 16, 18);
widget.refreshAfterDate = new Date(agora.getTime() + 30 * 60000);
desenharCabecalho(widget, agora, clima);
widget.addSpacer();
desenharClima(widget, agora, clima);
widget.addSpacer();
desenharAgenda(widget, agora, agenda);
widget.addSpacer();
desenharPrazos(widget, prepararPrazos(agora));

if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentLarge();
Script.complete();
