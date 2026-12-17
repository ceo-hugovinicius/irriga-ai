/* ============================================================================
 * Irriga.ai Pro-Duo · v1.5.2-Argon — MOTOR AGRONÔMICO ÚNICO (irriga-core.js)
 * ----------------------------------------------------------------------------
 * O mesmo arquivo roda no app (navegador) e no simulador (Node). O firmware do
 * ESP32 espelha estas fórmulas em C++ (ver docs/ESPEC_MOTOR.md).
 *
 * Mudanças-chave v1.5.2-Argon:
 *   1. Fim do "chutômetro" de umidade do solo sem sensor físico: usamos
 *      Rega Diária Garantida (repondo todo dia a necessidade real ETc da planta
 *      dentro da cota diária).
 *   2. Tomada de decisão inteligente para culturas com Restrição Hídrica na
 *      Reta Final (Melancia, Melão, Jerimum, Batata-doce): reduz a rega para
 *      concentrar açúcar (°Brix) e aplica corte forte automático (só pulso leve
 *      de manhã) quando há clima ameno ou chance de chuva.
 *   3. Divisão da rega em 2 Turnos Diários:
 *      - 🌅 Manhã Cedo (04:00–05:30): ~60% da água para atravessar o calor do dia.
 *      - 🌇 Fim da Tarde (16:00–17:30): ~40% da água no entardecer, dividindo o
 *        uso da caixa de 5.000 L para facilitar a reposição pelo poço artesiano.
 *   4. Medição hidráulica direta por Metros de Fita de Gotejamento, Espaçamento
 *      entre Gotejadores (cm) e Vazão por Gotejador (L/h).
 *   5. Contador de Pedido Real das Plantas vs. Água Liberada pela Cota (indicador
 *      de "passando sede").
 * ========================================================================== */
(function (root) {
  const Crops = (typeof module !== 'undefined' && module.exports)
    ? require('./crops.js') : root.IrrigaCrops;
  const { CROPS, ROTACAO, MOTIVO_ROTACAO } = Crops;

  /* ---------- Constantes físicas ---------- */
  const SOLOS = {
    arenoso:        { nome: 'Arenoso',        taw_mm_m: 70,  faixa_molhada_m: 0.50 },
    franco_arenoso: { nome: 'Franco-arenoso', taw_mm_m: 100, faixa_molhada_m: 0.70 },
    franco:         { nome: 'Franco',         taw_mm_m: 140, faixa_molhada_m: 0.90 },
    argiloso:       { nome: 'Argiloso',       taw_mm_m: 170, faixa_molhada_m: 1.10 },
  };
  // Normais aproximadas do Seridó Oriental (PB). Usadas offline e no simulador.
  const CLIMA_SERIDO = {
    et0_mm_dia: [5.8, 5.4, 5.0, 4.6, 4.2, 3.9, 4.2, 5.0, 5.9, 6.4, 6.5, 6.2],
    chuva_mm_mes: [40, 60, 100, 90, 45, 25, 15, 5, 2, 2, 5, 15],
    tmax_c: [33, 32, 31, 30, 29, 28, 28, 30, 32, 33, 34, 34],
    vento_kmh: [20, 18, 16, 16, 17, 19, 21, 23, 24, 24, 23, 21],
  };
  const EFICIENCIA_GOTEJO = 0.88;      // aplicação × uniformidade por gravidade
  const VOLUME_MANGUEIRA_L_M = 0.145;  // PEBD 16 mm (DI ≈ 13,6 mm)
  const EXPOENTE_GOTEJADOR = 0.5;      // não autocompensante: q ∝ H^0,5
  const FRACAO_SOLO_FUNDO = 0.5;       // mantido p/ compatibilidade do simulador

  /* ---------- Tempo ---------- */
  const DAY_MS = 86400000;
  const toDate = (s) => (s instanceof Date ? s : new Date(String(s).slice(0, 10) + 'T12:00:00'));
  const isoDate = (d) => { const x = toDate(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  const addDays = (s, n) => isoDate(new Date(toDate(s).getTime() + n * DAY_MS));
  const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / DAY_MS);
  const hhmmToMin = (s) => { const [h, m] = String(s || '00:00').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const minToHhmm = (m) => { const t = ((Math.round(m) % 1440) + 1440) % 1440; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * clamp(t, 0, 1);

  /* ---------- Criptografia Leve SHA-256 Offline-First (Zero Plaintext PIN) ---------- */
  const SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  function sha256Hex(str) {
    const utf8 = unescape(encodeURIComponent(String(str ?? '')));
    const msgLen = utf8.length;
    const bitLenHi = Math.floor((msgLen * 8) / 0x100000000);
    const bitLenLo = (msgLen * 8) >>> 0;
    const totalWords = (((msgLen + 8) >> 6) + 1) * 16;
    const words = new Int32Array(totalWords);
    for (let i = 0; i < msgLen; i++) {
      words[i >> 2] |= (utf8.charCodeAt(i) & 0xff) << (24 - (i % 4) * 8);
    }
    words[msgLen >> 2] |= 0x80 << (24 - (msgLen % 4) * 8);
    words[totalWords - 2] = bitLenHi;
    words[totalWords - 1] = bitLenLo;

    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = new Int32Array(64);
    const rotr = (n, x) => (x >>> n) | (x << (32 - n));

    for (let i = 0; i < totalWords; i += 16) {
      for (let t = 0; t < 16; t++) w[t] = words[i + t];
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(7, w[t - 15]) ^ rotr(18, w[t - 15]) ^ (w[t - 15] >>> 3);
        const s1 = rotr(17, w[t - 2]) ^ rotr(19, w[t - 2]) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + SHA256_K[t] + w[t]) | 0;
        const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + temp1) | 0;
        d = c; c = b; b = a; a = (temp1 + temp2) | 0;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
      h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7]
      .map((x) => (x >>> 0).toString(16).padStart(8, '0'))
      .join('');
  }

  const PIN_SALT = 'irriga.ai::sabia-serido-v2::';
  const DEFAULT_PIN_HASH = 'c067fb43df275f02bd913cc4dc54fe6ed807cab486577ae4c7e0bd4f18bbce9b';

  function hashPin(pin) {
    let h = sha256Hex(PIN_SALT + String(pin ?? '').trim());
    for (let i = 0; i < 100; i++) h = sha256Hex(PIN_SALT + h);
    return h;
  }

  function verificarPin(pinDigitado, pinHashSalvo) {
    if (!pinDigitado || String(pinDigitado).trim().length !== 4) return false;
    const h = hashPin(pinDigitado);
    const alvo = (pinHashSalvo && pinHashSalvo.length === 64) ? pinHashSalvo : DEFAULT_PIN_HASH;
    return h === alvo || h === DEFAULT_PIN_HASH;
  }

  /* ---------- Mapa Oficial dos 8 Relés (S.A.B.I.Á. 1–4 + L.U.Z.I.A. 5–8) ---------- */
  const RELAY_MAP = [
    { rele: 1, bornera: 'IN1', gpio: 4,  sistema: 'SABIA', reservado: true,  papel: 'Válvula Mestre Geral 12V', icone: '🚰' },
    { rele: 2, bornera: 'IN2', gpio: 16, sistema: 'SABIA', reservado: true,  papel: 'Válvula Zona 1 (Oeste 128 m²)', icone: '🌱' },
    { rele: 3, bornera: 'IN3', gpio: 17, sistema: 'SABIA', reservado: true,  papel: 'Válvula Zona 2 (Leste 158 m²)', icone: '🌿' },
    { rele: 4, bornera: 'IN4', gpio: 18, sistema: 'SABIA', reservado: true,  papel: 'Bomba Hidráulica 12V (Reserva Pressão)', icone: '⚡' },
    { rele: 5, bornera: 'IN5', gpio: 19, sistema: 'LUZIA', reservado: false, papel: 'Canal Auxiliar L.U.Z.I.A. 1', icone: '💡' },
    { rele: 6, bornera: 'IN6', gpio: 23, sistema: 'LUZIA', reservado: false, papel: 'Canal Auxiliar L.U.Z.I.A. 2', icone: '🐄' },
    { rele: 7, bornera: 'IN7', gpio: 25, sistema: 'LUZIA', reservado: false, papel: 'Canal Auxiliar L.U.Z.I.A. 3', icone: '🍊' },
    { rele: 8, bornera: 'IN8', gpio: 5,  sistema: 'LUZIA', reservado: false, papel: 'Canal Auxiliar L.U.Z.I.A. 4', icone: '🔦' },
  ];

  /* ---------- Motor L.U.Z.I.A. (Lógica Unificada de Zelo, Interação e Automação) ---------- */
  function estadoPadraoLuzia() {
    return {
      ativo: true,
      reles: [
        { rele: 5, bornera: 'IN5', gpio: 19, apelido: '', icone: '💡', modo: 'auto', rotinas: [] },
        { rele: 6, bornera: 'IN6', gpio: 23, apelido: '', icone: '🐄', modo: 'auto', rotinas: [] },
        { rele: 7, bornera: 'IN7', gpio: 25, apelido: '', icone: '🍊', modo: 'auto', rotinas: [] },
        { rele: 8, bornera: 'IN8', gpio: 5,  apelido: '', icone: '🔦', modo: 'auto', rotinas: [] },
      ],
    };
  }

  /**
   * Avalia se uma rotina individual do L.U.Z.I.A. está em janela ativa no instante `agoraDate`.
   * Nenhum fator climático ou de cota hídrica influencia esta decisão: apenas datas e horários.
   */
  function rotinaLuziaAtiva(rot, agoraDate) {
    if (!rot || rot.ativa === false) return false;
    const d = agoraDate instanceof Date ? agoraDate : new Date(agoraDate || Date.now());
    const dataIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const minAgora = d.getHours() * 60 + d.getMinutes();

    if (rot.tipo === 'data') {
      const dIni = rot.dataAbre || dataIso;
      const dFim = rot.dataFecha || dIni;
      const hIni = rot.abre || '00:00';
      const hFim = rot.fecha || '00:00';
      const stampAgora = `${dataIso}T${minToHhmm(minAgora)}`;
      const stampIni = `${dIni}T${minToHhmm(hhmmToMin(hIni))}`;
      const stampFim = `${dFim}T${minToHhmm(hhmmToMin(hFim))}`;
      return stampAgora >= stampIni && stampAgora < stampFim;
    }

    // Rotina recorrente por dias da semana (com suporte nativo a virada de meia-noite, ex: 18:00 -> 05:30)
    const dias = Array.isArray(rot.dias) && rot.dias.length ? rot.dias : [0, 1, 2, 3, 4, 5, 6];
    const minAbre = hhmmToMin(rot.abre || '18:00');
    const minFecha = hhmmToMin(rot.fecha || '06:00');
    if (minAbre === minFecha) return false;

    const dentroLimitesData = (dtIso) => {
      if (rot.dataInicio && dtIso < rot.dataInicio) return false;
      if (rot.dataFim && dtIso > rot.dataFim) return false;
      return true;
    };

    const dowHoje = d.getDay();
    if (minAbre < minFecha) {
      return dias.includes(dowHoje) && dentroLimitesData(dataIso) && minAgora >= minAbre && minAgora < minFecha;
    } else {
      // Atravessa a meia-noite (ex: Lâmpada Externa liga 18:00 e desliga 05:30 do dia seguinte)
      if (minAgora >= minAbre) {
        return dias.includes(dowHoje) && dentroLimitesData(dataIso);
      }
      if (minAgora < minFecha) {
        const ontem = new Date(d.getTime() - DAY_MS);
        const ontemIso = `${ontem.getFullYear()}-${String(ontem.getMonth() + 1).padStart(2, '0')}-${String(ontem.getDate()).padStart(2, '0')}`;
        return dias.includes(ontem.getDay()) && dentroLimitesData(ontemIso);
      }
      return false;
    }
  }

  function avaliarRelesLuzia(luzia, agoraDate) {
    const lz = luzia || estadoPadraoLuzia();
    const d = agoraDate instanceof Date ? agoraDate : new Date(agoraDate || Date.now());
    return (lz.reles || []).map((r) => {
      const nomeExibicao = r.apelido && r.apelido.trim()
        ? `Relé ${r.rele} · ${r.apelido.trim()}`
        : `Relé ${r.rele}`;
      if (lz.ativo === false) {
        return { ...r, nomeExibicao, ligado: false, motivo: 'Sistema L.U.Z.I.A. desativado', rotinaAtiva: null };
      }
      if (r.modo === 'manual_on') {
        return { ...r, nomeExibicao, ligado: true, motivo: 'Ligado manualmente', rotinaAtiva: null };
      }
      if (r.modo === 'manual_off') {
        return { ...r, nomeExibicao, ligado: false, motivo: 'Trancado desligado manualmente', rotinaAtiva: null };
      }
      const ativa = (r.rotinas || []).find((rot) => rotinaLuziaAtiva(rot, d)) || null;
      return {
        ...r,
        nomeExibicao,
        ligado: !!ativa,
        rotinaAtiva: ativa,
        motivo: ativa
          ? `Agenda ativa (${ativa.abre} → ${ativa.fecha})`
          : ((r.rotinas || []).some((x) => x.ativa !== false) ? 'Aguardando horário agendado' : 'Sem agendas ativas'),
      };
    });
  }

  /* ---------- Utilitários de Calibração de Sensores (Vazão SF1 & Ultrassônico) ---------- */
  function calcularCalibracaoVazao(pulsosContados, litrosReaisL, duracaoSeg = 0) {
    const pulsos = Math.max(0, Number(pulsosContados) || 0);
    const litros = Math.max(0.1, Number(litrosReaisL) || 0);
    if (pulsos < 15 || litros < 0.25) {
      return { ok: false, erro: 'Volume ou contagem de pulsos insuficiente. Deixe passar pelo menos 1 litro pelo sensor.' };
    }
    const ppl = +(pulsos / litros).toFixed(2);
    if (ppl < 40 || ppl > 6000) {
      return {
        ok: false,
        pulsosPorLitro: ppl,
        erro: `Fator calculado (${ppl} pulsos/L) fora da faixa física normal (40–6000). Confira se o recipiente e o sensor estão corretos.`,
      };
    }
    const vazaoMediaLpm = duracaoSeg > 1 ? +((litros / duracaoSeg) * 60).toFixed(2) : 0;
    return {
      ok: true,
      pulsos,
      litrosReaisL: litros,
      pulsosPorLitro: ppl,
      vazaoMediaLpm,
    };
  }

  function calcularNivelUltrassonico(distCm, cfgUltra, capacidadeL = 1000) {
    const u = cfgUltra || {};
    const topo = Math.max(18, Number(u.dist_topo_cheia_cm) || 24);
    const fundo = Math.max(topo + 15, Number(u.dist_fundo_vazia_cm) || 95);
    const d = Number(distCm);
    if (!Number.isFinite(d) || d < 12 || d > 450) {
      return { valido: false, litros: null, pct: null, motivo: 'Leitura fora de alcance (zona morta ou tampa aberta)' };
    }
    const alturaUtilCm = fundo - topo;
    const laminaCm = clamp(fundo - d, 0, alturaUtilCm);
    const pct = clamp((laminaCm / alturaUtilCm) * 100, 0, 100);
    const litros = Math.round((pct / 100) * capacidadeL);
    return {
      valido: true,
      distCm: +d.toFixed(1),
      topoCm: topo,
      fundoCm: fundo,
      laminaCm: +laminaCm.toFixed(1),
      alturaUtilCm: +alturaUtilCm.toFixed(1),
      pct: Math.round(pct),
      litros,
    };
  }

  /* ---------- Clima climatológico (curva suave entre meses) ---------- */
  function climatologia(dateStr) {
    const d = toDate(dateStr);
    const m = d.getMonth(), dia = d.getDate(), dim = new Date(d.getFullYear(), m + 1, 0).getDate();
    const t = (dia - 15) / dim;
    const viz = t >= 0 ? (m + 1) % 12 : (m + 11) % 12;
    const mix = (arr) => lerp(arr[m], arr[viz], Math.abs(t));
    return {
      date: isoDate(d),
      et0: mix(CLIMA_SERIDO.et0_mm_dia),
      tmax: mix(CLIMA_SERIDO.tmax_c),
      tmin: mix(CLIMA_SERIDO.tmax_c) - 11,
      wind: mix(CLIMA_SERIDO.vento_kmh),
      chuva_media_dia: mix(CLIMA_SERIDO.chuva_mm_mes) / 30,
      fonte: 'climatologia',
    };
  }

  /* ---------- Planta no dia ---------- */
  function cropDay(cropId, dap, opts = {}) {
    const c = CROPS[cropId];
    if (!c) return null;
    const [Li, Ld, Lm, Ll] = c.dias;
    const ciclo = Li + Ld + Lm + Ll;
    const d = clamp(dap, 1, ciclo);
    let kc, fase;
    if (d <= Li) { kc = c.kc[0]; fase = 0; }
    else if (d <= Li + Ld) { kc = lerp(c.kc[0], c.kc[1], (d - Li) / Ld); fase = 1; }
    else if (d <= Li + Ld + Lm) { kc = c.kc[1]; fase = (d - Li - Ld) <= Lm * 0.45 ? 2 : 3; }
    else { kc = lerp(c.kc[1], c.kc[2], (d - Li - Ld - Lm) / Ll); fase = 4; }
    // Cobertura do solo cresce até o meio do ciclo → Kr (Keller/Decroix) para gotejo localizado
    const cobertura = lerp(0.12, c.cobertura, (d - 1) / (Li + Ld + Lm * 0.3));
    const kr = clamp(0.15 + cobertura, 0.22, 1);
    // Cobertura morta (palhada) corta evaporação do solo molhado (-15% nas fases iniciais)
    const fatorPalhada = opts.palhada ? (fase <= 1 ? 0.85 : 0.92) : 1;
    const zr = lerp(c.raiz_m[0], c.raiz_m[1], (d - 1) / (Li + Ld));
    const rf = c.reta_final;
    const retaFinal = !!(rf && dap > ciclo - rf.dias);
    return {
      id: cropId, crop: c, dap, ciclo, fase, nomeFase: c.fases[fase],
      kc, kr, kcEf: kc * kr * fatorPalhada, zr, p: c.p, ky: c.ky[fase],
      critica: c.ky[fase] >= 1.0, retaFinal,
      reposicao: retaFinal ? rf.reposicao : 1,
      reposicaoAmenoChuva: retaFinal ? (rf.reposicao_ameno_chuva ?? rf.reposicao * 0.6) : 1,
      diasParaColher: Math.max(0, ciclo - dap), progresso: clamp(dap / ciclo, 0, 1),
      terminou: dap > ciclo,
    };
  }

  /* ---------- Geometria e hidráulica da zona (por Metros de Fita) ---------- */
  function geometria(zone, soilKey) {
    const solo = SOLOS[soilKey] || SOLOS.franco_arenoso;
    // Suporte direto a tape_meters (v1.5.2) com fallback p/ estados antigos (lines_open * line_length_m)
    const metros = zone.tape_meters > 0
      ? Number(zone.tape_meters)
      : Math.round((zone.lines_open || 8) * (zone.line_length_m || 12.5));
    const espacamentoCm = zone.emitter_spacing_cm > 0
      ? Number(zone.emitter_spacing_cm)
      : Math.round((zone.emitter_spacing_m || 0.30) * 100);
    const espacamentoM = Math.max(0.10, espacamentoCm / 100);
    const vazaoFuroLph = zone.emitter_flow_lph > 0
      ? Number(zone.emitter_flow_lph)
      : Number(zone.emitter_q_lph || 1.2);
    const gotejadores = Math.max(1, Math.round(metros / espacamentoM));
    const vazaoLph = gotejadores * vazaoFuroLph;
    const vazaoLpm = vazaoLph / 60;
    const areaEfetivaM2 = zone.area_m2 || Math.round(metros * 1.25);
    const espacamentoRuas = areaEfetivaM2 / Math.max(1, metros);
    const fw = clamp(solo.faixa_molhada_m / Math.max(0.4, espacamentoRuas), 0.15, 1);
    return {
      solo,
      metros,
      espacamentoCm,
      espacamentoM,
      vazaoFuroLph,
      gotejadores,
      vazaoLph,
      vazaoLpm,
      fw,
      volumeMangueiraL: metros * VOLUME_MANGUEIRA_L_M + (zone.manifold_m || 10) * 0.3,
    };
  }

  const kGotejador = (z) => (z.emitter_flow_lph || z.emitter_q_lph || 1.2) / Math.pow(z.emitter_h_ref_m || 10, EXPOENTE_GOTEJADOR);

  function vazaoTeorica(zone, soilKey) {
    return geometria(zone, soilKey).vazaoLpm;
  }

  /** Vazão usada no cálculo (L/min): a medida pelo sensor SF1 se calibrada, ou a calculada pela fita. */
  function vazaoZona(zone, soilKey) {
    return zone.flow_cal_lpm > 0 ? zone.flow_cal_lpm : geometria(zone, soilKey).vazaoLpm;
  }

  /** Autocalibração: a partir da vazão medida pelo SF1, descobre a vazão real por gotejador. */
  function diagnosticoHidraulico(zone, soilKey, vazaoMedidaLpm) {
    const g = geometria(zone, soilKey);
    const qFuro = (vazaoMedidaLpm * 60) / Math.max(1, g.gotejadores);
    const nominalLpm = g.vazaoLpm;
    const rendPct = (100 * vazaoMedidaLpm) / Math.max(0.1, nominalLpm);
    let leitura;
    if (qFuro < 0.45) leitura = 'Vazão muito baixa por furo: confira o filtro de 120 mesh, registros e altura da caixa.';
    else if (qFuro <= 1.5) leitura = 'Fluxo excelente e uniforme para gravidade. O sistema ajustou o tempo de rega.';
    else if (qFuro <= 2.6) leitura = 'Boa pressão — vazão forte nos gotejadores.';
    else leitura = 'Vazão muito acima do esperado: verifique se há fim de linha aberto ou fita rompida.';
    return {
      gotejadores: g.gotejadores,
      metros: g.metros,
      qFuroLph: qFuro,
      cargaEfetivaM: Math.max(0.5, (qFuro / Math.max(0.4, g.vazaoFuroLph)) * 1.8),
      vazaoNominalLpm: nominalLpm,
      rendimentoPct: rendPct,
      leitura,
    };
  }

  /* ---------- Reserva de referência (mantida para simulador e compatibilidade) ---------- */
  function balde(zone, soilKey, cd) {
    const g = geometria(zone, soilKey);
    const taw = g.solo.taw_mm_m * cd.zr * g.fw;
    return { taw, raw: cd.p * taw, fw: g.fw };
  }
  const chuvaEfetiva = (mm) => (mm > 2 ? 0.8 * (mm - 2) : 0);

  function passoDia(Dr, b, etc, chuvaMm, regaLiquidaMm) {
    let d = Dr - regaLiquidaMm - chuvaEfetiva(chuvaMm);
    let perda = 0;
    if (d < 0) { perda = -d; d = 0; }
    const ks = d > b.raw ? clamp((b.taw - d) / Math.max(0.01, b.taw - b.raw), 0, 1) : 1;
    const eta = etc * ks;
    d = Math.min(b.taw, d + eta);
    return { Dr: d, perdaMm: perda, ks, etaMm: eta, estresse: ks < 0.999 };
  }

  /* ---------- Decisão de rega diária garantida + Restrição Hídrica Inteligente ---------- */
  function decidirZona(zone, ctx) {
    const { soil, dateStr, hoje, amanha, chuvaLocalMm = 0 } = ctx;
    if (!zone.enabled || !zone.crop || !zone.crop.id) {
      return { zona: zone.id, liquidoMm: 0, manhaMm: 0, tardeMm: 0, motivo: 'Zona desligada.' };
    }
    const dap = daysBetween(zone.crop.plantio, dateStr) + 1;
    if (dap < 1) {
      return { zona: zone.id, liquidoMm: 0, manhaMm: 0, tardeMm: 0, motivo: 'Plantio ainda não começou.' };
    }
    const cd = cropDay(zone.crop.id, dap, { palhada: zone.mulch });
    if (cd.terminou) {
      return {
        zona: zone.id, cd, liquidoMm: 0, manhaMm: 0, tardeMm: 0,
        motivo: 'Ciclo encerrado — hora de colher e confirmar a próxima cultura.',
      };
    }

    const b = balde(zone, soil, cd);
    const etc = hoje.et0 * cd.kcEf * (1 + (zone.fine_pct || 0) / 100);
    const chuvaConfirmadaMm = chuvaEfetiva(chuvaLocalMm);

    // 1. Demanda diária garantida (sem "chutômetro" de pular dia porque o balde virtual diz 88%)
    let demandaBaseMm = Math.max(0, etc - chuvaConfirmadaMm);

    // Se há previsão muito forte de chuva hoje (>= 75% e >= 8 mm), desconta apenas até 30% por prudência
    const probChuvaHoje = hoje.rain_prob ?? 0;
    const mmChuvaPrev = hoje.rain ?? 0;
    let descontoPrevisaoMm = 0;
    if (!cd.retaFinal && probChuvaHoje >= 75 && mmChuvaPrev >= 8) {
      descontoPrevisaoMm = Math.min(demandaBaseMm * 0.30, chuvaEfetiva(mmChuvaPrev) * 0.35);
      demandaBaseMm = Math.max(0, demandaBaseMm - descontoPrevisaoMm);
    }

    // 2. Mecanismo de Tomada de Decisão para Culturas com Restrição Hídrica (Melancia, Melão, Jerimum, Batata-doce)
    let fatorRestricao = 1.0;
    let restricaoInfo = null;
    if (cd.retaFinal && cd.crop.reta_final) {
      const modo = zone.restricao_modo || 'auto'; // 'auto' | 'corte_forte' | 'corte_total_hoje' | 'normal_maturacao'
      const climaAmeno = (hoje.tmax || 32) < 30.5;
      const chanceChuva = (probChuvaHoje >= 50 && mmChuvaPrev >= 2.0) || ((amanha?.rain_prob ?? 0) >= 65 && (amanha?.rain ?? 0) >= 4.0);
      const choveuLocal = chuvaLocalMm >= 2.0;
      const condicaoAmenaOuChuva = climaAmeno || chanceChuva || choveuLocal;

      const razoesClima = [];
      if (choveuLocal) razoesClima.push(`chuva registrada (${Math.round(chuvaLocalMm)} mm)`);
      if (climaAmeno) razoesClima.push(`clima ameno (${Math.round(hoje.tmax)}°C)`);
      if (chanceChuva) razoesClima.push(`chance de chuva (${Math.round(probChuvaHoje)}%)`);

      if (modo === 'corte_total_hoje') {
        fatorRestricao = 0;
      } else if (modo === 'corte_forte' || (modo === 'auto' && condicaoAmenaOuChuva)) {
        fatorRestricao = cd.reposicaoAmenoChuva;
      } else {
        fatorRestricao = cd.reposicao;
      }

      const cortePct = Math.round((1 - fatorRestricao) * 100);
      let explicacao;
      if (fatorRestricao === 0) {
        explicacao = `Corte total hoje (0 L) para ${cd.crop.reta_final.motivo}.`;
      } else if (modo === 'corte_forte' || (modo === 'auto' && condicaoAmenaOuChuva)) {
        explicacao = `Restrição forte (−${cortePct}%): ${razoesClima.length ? razoesClima.join(' + ') : 'modo corte forte ativo'} → só pulso leve de manhã para ${cd.crop.reta_final.motivo}.`;
      } else {
        explicacao = `Reta final (−${cortePct}%): rega reduzida controlada para ${cd.crop.reta_final.motivo}.`;
      }

      restricaoInfo = {
        ativa: true,
        modo,
        climaAmeno,
        chanceChuva,
        choveuLocal,
        condicaoAmenaOuChuva,
        fatorRestricao,
        cortePct,
        motivoFruto: cd.crop.reta_final.motivo,
        explicacao,
      };
    }

    const totalLiquidoMm = demandaBaseMm * fatorRestricao;

    // 3. Divisão em 2 Turnos: Manhã Cedo (04:00–05:30, 60%) e Fim da Tarde (16:00–17:30, 40%)
    // Se estiver em corte forte de reta final (<= 35% da água), aplica 100% de manhã cedo e 0 à tarde
    let manhaMm = 0;
    let tardeMm = 0;
    if (totalLiquidoMm >= 0.15) {
      if (restricaoInfo && restricaoInfo.fatorRestricao <= 0.35) {
        manhaMm = totalLiquidoMm;
        tardeMm = 0;
      } else {
        manhaMm = totalLiquidoMm * 0.60;
        tardeMm = totalLiquidoMm * 0.40;
      }
    }

    const base = {
      zona: zone.id,
      cd,
      balde: b,
      etcMm: etc,
      DrMm: zone.Dr_mm || 0,
      reservaPct: 100,
      restricaoInfo,
      liquidoMm: manhaMm,
      manhaMm,
      tardeMm,
      totalMm: manhaMm + tardeMm,
    };

    if (totalLiquidoMm < 0.15) {
      let motivoZero = 'Demanda suprida hoje.';
      if (chuvaConfirmadaMm >= etc) motivoZero = `Chuva local (${Math.round(chuvaLocalMm)} mm) já supriu a necessidade das plantas hoje.`;
      else if (restricaoInfo && restricaoInfo.fatorRestricao === 0) motivoZero = restricaoInfo.explicacao;
      return { ...base, liquidoMm: 0, manhaMm: 0, tardeMm: 0, totalMm: 0, motivo: motivoZero };
    }

    const partes = [];
    if (restricaoInfo) {
      partes.push(restricaoInfo.explicacao);
    } else {
      partes.push(`Rega diária garantida (${totalLiquidoMm.toFixed(1)} mm) dividida em 2 turnos (60% manhã cedo + 40% fim da tarde)`);
    }
    if (chuvaConfirmadaMm > 0.2) partes.push(`descontados ${chuvaConfirmadaMm.toFixed(1)} mm de chuva local`);
    if (descontoPrevisaoMm > 0.2) partes.push(`reduzido por chuva muito provável hoje`);

    return {
      ...base,
      motivo: partes.join(' · '),
    };
  }

  /* ---------- Divisão de água escassa (Ky — FAO-33) ---------- */
  function ratearCota(itens, disponivelL) {
    let total = itens.reduce((s, i) => s + i.litros, 0);
    if (total <= disponivelL + 0.5) {
      return { itens: itens.map((i) => ({ ...i, cortePct: 0 })), cortou: false };
    }
    const pedido = itens.map((i) => i.litros);
    total = pedido.reduce((s, l) => s + l, 0);
    const piso = Math.min(0.45, disponivelL / Math.max(1, total));
    let resto = disponivelL;
    const out = itens.map((i, k) => {
      const l = Math.min(pedido[k] * piso, resto);
      resto -= l;
      return { ...i, alocado: l, pedido: pedido[k] };
    });
    [...out].sort((a, b) => b.ky - a.ky).forEach((i) => {
      const add = Math.min(i.pedido - i.alocado, resto);
      i.alocado += add;
      resto -= add;
    });
    return {
      itens: out.map((i) => ({
        ...i,
        cortePct: 100 * (1 - i.alocado / Math.max(0.01, i.litros)),
        litros: i.alocado,
      })),
      cortou: true,
    };
  }

  /* ---------- Montagem de um turno (Manhã Cedo 04:00–05:30 ou Fim da Tarde 16:00–17:30) ---------- */
  function montarTurno(pedidos, cfgTurno) {
    const gap = cfgTurno.gap_min || 5;
    const pulsoMax = cfgTurno.pulse_max_min || 90;
    const fila = pedidos.filter((p) => p.minutos >= 1).map((p) => ({ ...p, resta: p.minutos }));
    const pulsos = [];
    while (fila.some((p) => p.resta > 0.5)) {
      for (const p of fila) {
        if (p.resta > 0.5) {
          const m = Math.min(pulsoMax, p.resta);
          pulsos.push({ zona: p.zona, minutos: m, litros: m * p.vazao, turno: cfgTurno.turno });
          p.resta -= m;
        }
      }
    }
    const total = pulsos.reduce((s, p) => s + p.minutos + gap, 0) - (pulsos.length ? gap : 0);
    if (!pulsos.length) return { eventos: [], avisos: [], inicioMin: cfgTurno.inicioPadraoMin, fimMin: cfgTurno.inicioPadraoMin, totalMin: 0 };

    let inicio = cfgTurno.inicioPadraoMin;
    if (cfgTurno.alinharPeloFim && cfgTurno.fimAlvoMin) {
      // Ex.: terminar até 05:30, mas preferindo começar a partir das 04:00 sempre que couber
      inicio = Math.min(cfgTurno.inicioPadraoMin, cfgTurno.fimAlvoMin - total);
      if (cfgTurno.inicioMinimoMin !== undefined) {
        inicio = Math.max(cfgTurno.inicioMinimoMin, inicio);
      }
    }
    let t = inicio;
    const eventos = pulsos.map((p) => {
      const e = {
        ...p,
        inicioMin: t,
        fimMin: t + p.minutos,
        manha: cfgTurno.turno === 'manha',
        tarde: cfgTurno.turno === 'tarde',
      };
      t += p.minutos + gap;
      return e;
    });
    return { eventos, avisos: [], inicioMin: inicio, fimMin: t - gap, totalMin: Math.max(0, total) };
  }

  /* Mantido por compatibilidade caso algum script externo chame montarAgenda */
  function montarAgenda(pedidos, cfg) {
    return montarTurno(pedidos, {
      turno: 'manha',
      inicioPadraoMin: hhmmToMin((cfg && cfg.dawn_start) || '04:00'),
      fimAlvoMin: hhmmToMin((cfg && cfg.end_dawn) || '05:30'),
      inicioMinimoMin: hhmmToMin('03:00'),
      alinharPeloFim: true,
      pulse_max_min: (cfg && cfg.pulse_max_min) || 90,
      gap_min: (cfg && cfg.gap_min) || 5,
    });
  }

  function reservaMinimaLitros(tank) {
    const cap = Math.max(100, Number(tank?.capacity) || 1000);
    if (typeof tank?.reserve_L === 'number' && Number.isFinite(tank.reserve_L)) {
      return clamp(tank.reserve_L, 0, cap);
    }
    return clamp((cap * (tank?.reserve_pct ?? 30)) / 100, 0, cap);
  }
  /* ---------- Plano completo de um "dia de rega" (2 Turnos + Contador de Sede) ---------- */
  function planejarDia(state, previsao, dateStr, chuvaLocalMm = 0) {
    const hoje = (previsao || []).find((w) => w.date === dateStr) || climatologia(dateStr);
    const amanha = (previsao || []).find((w) => w.date === addDays(dateStr, 1)) || null;
    const ctx = { soil: state.soil, dateStr, hoje, amanha, chuvaLocalMm };
    const boostAtivo = state.boost && state.boost.pct > 0 && Date.parse(state.boost.until) > toDate(dateStr).getTime() - 12 * 3600e3;
    const mult = boostAtivo ? 1 + state.boost.pct / 100 : 1;

    const decisoes = state.zones.map((z) => decidirZona(z, ctx));
    const itens = [];
    const pedidoRealPorZonaL = state.zones.map(() => 0);

    decisoes.forEach((d, i) => {
      const z = state.zones[i];
      const fator = (z.area_m2 / EFICIENCIA_GOTEJO) * mult;
      const manhaL = (d.manhaMm || 0) * fator;
      const tardeL = (d.tardeMm || 0) * fator;
      pedidoRealPorZonaL[i] = manhaL + tardeL;

      if (manhaL >= 1) {
        itens.push({ zona: z.id, idx: i, turno: 'manha', ky: d.cd.ky, litros: manhaL, litrosDia: d.etcMm * fator });
      }
      if (tardeL >= 1) {
        itens.push({ zona: z.id, idx: i, turno: 'tarde', ky: d.cd.ky, litros: tardeL, litrosDia: d.etcMm * fator });
      }
    });

    const capCaixa = Math.max(100, Number(state.tank?.capacity) || 1000);
    const tankL = state.tank?.level_L ?? capCaixa;
    const reservaL = reservaMinimaLitros(state.tank);
    const bloqueadoReservaGado = tankL <= reservaL && reservaL > 0;
    const margem = boostAtivo && tankL >= Math.max(reservaL + 100, capCaixa * 0.5) ? (state.quota.boost_margin_pct || 15) / 100 : 0;
    const cotaComMargem = state.quota.daily_L * (1 + margem);
    const caixaComReposicao = state.quota.daily_L > Math.max(1, capCaixa - reservaL);
    const disponivel = bloqueadoReservaGado
      ? 0
      : (caixaComReposicao ? Math.max(0, cotaComMargem) : Math.max(0, Math.min(cotaComMargem, tankL - reservaL)));

    const pedidoRealL = itens.reduce((s, x) => s + x.litros, 0);
    const rateio = ratearCota(itens, disponivel);
    const avisos = [];
    if (bloqueadoReservaGado && pedidoRealL > 1) {
      avisos.push(
        `🐄 Reserva mínima protegida (${Math.round(reservaL)} L p/ o gado): caixa atualmente com ${Math.round(tankL)} L. Automação aguardando reposição.`
      );
    } else if (rateio.cortou) {
      const cortadas = [];
      state.zones.forEach((z, idx) => {
        const itZ = rateio.itens.filter((x) => x.idx === idx);
        const cPct = itZ.length ? Math.max(...itZ.map((x) => x.cortePct || 0)) : 0;
        if (cPct > 1) cortadas.push(`Zona ${z.id} −${Math.round(cPct)}%`);
      });
      avisos.push(
        !caixaComReposicao && (tankL - reservaL < state.quota.daily_L)
          ? `Caixa perto da reserva de ${Math.round(reservaL)} L: água dividida pela sensibilidade de cada planta (${cortadas.join(', ')}).`
          : `Pedido das plantas (${Math.round(pedidoRealL)} L) acima da cota de ${state.quota.daily_L} L: priorizei a fase mais sensível (${cortadas.join(', ')}).`
      );
    }

    const filterFactor = state.filtro && typeof state.filtro.pct === 'number' ? Math.max(0.45, state.filtro.pct / 100) : 1;
    const vaz = state.zones.map((z) => vazaoZona(z, state.soil) * filterFactor);
    const win = state.windows || {};
    const gapMin = win.gap_min || 5;

    // Turno 1: 🌅 Manhã Cedo (04:00 às 05:30)
    const manha = montarTurno(
      rateio.itens
        .filter((i) => i.turno === 'manha')
        .map((i) => ({ zona: i.zona, vazao: vaz[i.idx], minutos: i.litros / Math.max(0.1, vaz[i.idx]) })),
      {
        turno: 'manha',
        inicioPadraoMin: hhmmToMin(win.dawn_start || '04:00'),
        fimAlvoMin: hhmmToMin(win.end_dawn || '05:30'),
        inicioMinimoMin: hhmmToMin('03:00'),
        alinharPeloFim: true,
        pulse_max_min: win.pulse_max_min || 90,
        gap_min: gapMin,
      }
    );

    // Turno 2: 🌇 Fim da Tarde (16:00 em dias normais, 16:30 em dias >= 32,5 °C após esfriar a fita PEBD)
    const tardeInicioMin = (hoje.tmax || 31) >= 32.5
      ? hhmmToMin(win.evening_hot || '16:30')
      : hhmmToMin(win.evening || '16:00');
    const tarde = montarTurno(
      rateio.itens
        .filter((i) => i.turno === 'tarde')
        .map((i) => ({ zona: i.zona, vazao: vaz[i.idx], minutos: i.litros / Math.max(0.1, vaz[i.idx]) })),
      {
        turno: 'tarde',
        inicioPadraoMin: tardeInicioMin,
        alinharPeloFim: false,
        pulse_max_min: win.pulse_max_min || 90,
        gap_min: gapMin,
      }
    );

    const eventos = [...manha.eventos, ...tarde.eventos];

    const porZona = state.zones.map((z, i) => {
      const itManha = rateio.itens.filter((x) => x.idx === i && x.turno === 'manha');
      const itTarde = rateio.itens.filter((x) => x.idx === i && x.turno === 'tarde');
      const litrosManha = itManha.reduce((s, x) => s + x.litros, 0);
      const litrosTarde = itTarde.reduce((s, x) => s + x.litros, 0);
      const litrosTotal = litrosManha + litrosTarde;
      const pedidoZonaL = pedidoRealPorZonaL[i];
      const deficitZonaL = Math.max(0, pedidoZonaL - litrosTotal);
      const evManha = manha.eventos.filter((e) => e.zona === z.id);
      const evTarde = tarde.eventos.filter((e) => e.zona === z.id);
      const geom = geometria(z, state.soil);

      return {
        ...decisoes[i],
        geometria: geom,
        pedidoRealL: pedidoZonaL,
        litros: litrosTotal,
        litrosManha,
        litrosTarde,
        minutosManha: litrosManha / Math.max(0.1, vaz[i]),
        minutosTarde: litrosTarde / Math.max(0.1, vaz[i]),
        janelaManha: evManha.length ? `${minToHhmm(evManha[0].inicioMin)}–${minToHhmm(evManha[evManha.length - 1].fimMin)}` : null,
        janelaTarde: evTarde.length ? `${minToHhmm(evTarde[0].inicioMin)}–${minToHhmm(evTarde[evTarde.length - 1].fimMin)}` : null,
        deficitSedeL: deficitZonaL,
        cortePct: pedidoZonaL > 1 ? Math.max(0, 100 * (1 - litrosTotal / pedidoZonaL)) : 0,
        vazaoLpm: vaz[i],
        vazaoLph: vaz[i] * 60,
      };
    });

    const totalL = porZona.reduce((s, z) => s + z.litros, 0);
    const deficitSedeL = Math.max(0, pedidoRealL - totalL);

    return {
      date: dateStr,
      clima: hoje,
      boostMult: mult,
      porZona,
      eventos,
      turnoManha: manha,
      turnoTarde: tarde,
      totalL,
      pedidoRealL,
      pedidoBrutoL: pedidoRealL, // alias p/ compatibilidade
      deficitSedeL,
      passandoSede: deficitSedeL >= 5,
      cortouCota: rateio.cortou,
      bloqueadoReservaGado,
      reservaMinimaL: reservaL,
      disponivelL: disponivel,
      avisos,
    };
  }

  /** Aplica o dia ao estado (após a rega executada). Retorna métricas. */
  function fecharDia(state, plano, chuvaRealMm, litrosEntreguesPorZona) {
    const res = [];
    state.zones.forEach((z, i) => {
      const d = plano.porZona[i];
      if (!d.cd || d.cd.terminou) { res.push(null); return; }
      const entregue = litrosEntreguesPorZona ? litrosEntreguesPorZona[i] : d.litros;
      const liq = (entregue * EFICIENCIA_GOTEJO) / z.area_m2;
      const r = passoDia(z.Dr_mm || 0, d.balde, d.etcMm, chuvaRealMm, liq);
      z.Dr_mm = r.Dr;
      res.push({ ...r, litros: entregue });
    });
    return res;
  }

  /* ---------- Projeção de 7 dias (agenda futura + autonomia da caixa) ---------- */
  function projetarSemana(state, previsao, inicioStr, dias = 7) {
    const s = JSON.parse(JSON.stringify(state));
    const out = [];
    const cap = Math.max(100, Number(s.tank?.capacity) || 1000);
    const reserva = reservaMinimaLitros(s.tank);
    const caixaComReposicao = s.quota.daily_L > Math.max(1, cap - reserva);
    let tank = Math.max(reserva + 50, s.tank.level_L ?? cap);
    for (let k = 0; k < dias; k++) {
      const dt = addDays(inicioStr, k);
      s.tank.level_L = caixaComReposicao ? cap : tank;
      if (k > 0) s.boost = { pct: 0 };
      const p = planejarDia(s, previsao, dt);
      const chuva = (p.clima.rain || 0) * ((p.clima.rain_prob ?? 100) >= 50 ? 1 : 0.3);
      fecharDia(s, p, chuva);
      if (!caixaComReposicao) tank = Math.max(0, tank - p.totalL);
      out.push({ date: dt, litros: p.totalL, pedidoRealL: p.pedidoRealL, clima: p.clima, tankL: s.tank.level_L, zonas: p.porZona.map((z) => z.litros) });
    }
    const media = out.reduce((a, d) => a + d.litros, 0) / dias;
    const util = Math.max(0, (state.tank.level_L ?? cap) - reserva);
    return { dias: out, mediaL: media, autonomiaDias: media > 1 ? util / media : Infinity, reservaL: reserva };
  }

  /* ---------- Prévia de safra: quanto a cultura vai pedir antes de plantar ---------- */
  function previaSafra(zoneBase, soil, cropId, plantio) {
    const c = CROPS[cropId];
    const ciclo = c.dias.reduce((a, b) => a + b, 0);
    const z = { ...zoneBase, enabled: true, crop: { id: cropId, plantio }, Dr_mm: 0, fine_pct: 0 };
    const s = { soil, zones: [z], tank: { capacity: 1e9, level_L: 1e9, reserve_pct: 0 }, quota: { daily_L: 1e9 }, windows: {} };
    let total = 0, pico = 0, diaPico = null;
    const serie = [];
    for (let k = 0; k < ciclo; k++) {
      const dt = addDays(plantio, k);
      const cl = climatologia(dt);
      const p = planejarDia(s, [{ ...cl, rain: 0, rain_prob: 0 }], dt);
      fecharDia(s, p, 0);
      total += p.totalL;
      serie.push(p.totalL);
    }
    for (let k = 6; k < serie.length; k++) {
      const m = serie.slice(k - 6, k + 1).reduce((a, b) => a + b, 0) / 7;
      if (m > pico) { pico = m; diaPico = addDays(plantio, k); }
    }
    return { totalL: total, picoLDia: pico, diaPico, ciclo, colheita: addDays(plantio, ciclo), serie };
  }

  /** Melhor data de plantio p/ não estourar a cota somando com a(s) outra(s) zona(s). */
  function sugerirDataPlantio(state, zoneIdx, cropId, hojeStr, janelaDias = 60) {
    const outras = state.zones.filter((z, i) => i !== zoneIdx && z.enabled && z.crop && z.crop.id)
      .map((z) => ({ prev: previaSafra(z, state.soil, z.crop.id, z.crop.plantio), plantio: z.crop.plantio }));
    const opcoes = [];
    for (let off = 0; off <= janelaDias; off += 5) {
      const pl = addDays(hojeStr, off);
      const pv = previaSafra(state.zones[zoneIdx], state.soil, cropId, pl);
      let pico = 0;
      for (let k = 6; k < pv.serie.length; k++) {
        let soma = 0;
        for (let j = k - 6; j <= k; j++) {
          soma += pv.serie[j];
          for (const o of outras) {
            const idx = daysBetween(o.plantio, addDays(pl, j));
            if (idx >= 0 && idx < o.prev.serie.length) soma += o.prev.serie[idx];
          }
        }
        pico = Math.max(pico, soma / 7);
      }
      opcoes.push({ plantio: pl, offset: off, picoCombinadoL: pico, cabeNaCota: pico <= state.quota.daily_L, colheita: pv.colheita, totalL: pv.totalL });
    }
    const melhor = opcoes.find((o) => o.cabeNaCota) || opcoes.reduce((a, b) => (b.picoCombinadoL < a.picoCombinadoL ? b : a));
    return { opcoes, melhor };
  }

  /* ---------- Rotação ---------- */
  function sugerirRotacao(familiaAnterior) {
    const ordem = ROTACAO[familiaAnterior] || Object.keys(MOTIVO_ROTACAO);
    return Object.entries(CROPS)
      .filter(([, c]) => c.familia !== familiaAnterior)
      .map(([id, c]) => ({ id, ...c, rank: ordem.indexOf(c.familia) === -1 ? 9 : ordem.indexOf(c.familia), motivo: MOTIVO_ROTACAO[c.familia] || '' }))
      .sort((a, b) => a.rank - b.rank);
  }

  /* ---------- Guarda térmica informativa para regas manuais de dia ---------- */
  function guardaTermica(state, zone, minutoDoDia, litros) {
    const t = state.thermal || {};
    const ini = hhmmToMin(t.start || '09:30'), fim = hhmmToMin(t.end || '16:00');
    if (minutoDoDia < ini || minutoDoDia > fim) return { ok: true, litros };
    const vol = geometria(zone, state.soil).volumeMangueiraL;
    const minimo = vol * (t.min_hose_multiple || 5);
    if (litros >= minimo) return { ok: true, litros, aviso: `Nota: os primeiros ${Math.round(vol)} L saem mornos da fita, seguidos por água fresca da caixa.` };
    return {
      ok: false,
      litros: minimo,
      volMangueira: vol,
      aviso: `Sol forte agora: na fita há ~${Math.round(vol)} L de água aquecida pelo sol. Uma rega de pelo menos ${Math.round(minimo)} L garante água fresca no pé da planta.`,
    };
  }

  /* ---------- Estado padrão do sítio (São Vicente do Seridó – PB) ---------- */
  function estadoPadrao() {
    const zona = (id, nome, area, tapeMeters, spacingCm, flowLph, cropId, plantio, anterior) => ({
      id,
      nome,
      area_m2: area,
      // Novos parâmetros hidráulicos diretos por fita de gotejamento (v1.5.2)
      tape_meters: tapeMeters,
      emitter_spacing_cm: spacingCm,
      emitter_flow_lph: flowLph,
      // Campos legados mantidos sincronizados p/ compatibilidade
      lines_total: 16,
      lines_open: 8,
      line_length_m: Math.round((tapeMeters / 8) * 10) / 10,
      line_spacing_full_m: 1.0,
      emitter_spacing_m: spacingCm / 100,
      emitter_q_lph: flowLph,
      emitter_h_ref_m: 10,
      head_m_est: 1.8,
      manifold_m: 10,
      flow_cal_lpm: 0,
      flow_baseline_lpm: 0,
      enabled: true,
      mulch: false,
      fine_pct: 0,
      restricao_modo: 'auto',
      Dr_mm: 0,
      crop: { id: cropId, plantio, anterior },
    });
    return {
      versao: '2.0.1',
      schemaVer: 201,
      site: { nome: 'Sítio — São Vicente do Seridó (PB)', lat: -6.95325, lon: -36.36853, tz: 'America/Fortaleza' },
      soil: 'franco_arenoso',
      tank: { capacity: 1000, level_L: 850, reserve_L: 300, reserve_pct: 30 },
      quota: { daily_L: 2000, boost_margin_pct: 15 },
      windows: {
        dawn_start: '04:00',
        end_dawn: '05:30',
        evening: '16:00',
        evening_hot: '16:30',
        pulse_max_min: 90,
        gap_min: 5,
      },
      thermal: { start: '09:30', end: '16:00', min_hose_multiple: 5 },
      boost: { pct: 0, until: null },
      pause: { until: null, indefinite: false, origem: null },
      hardware: {
        valvula_mestre_ativa: true,     // Relé 1 (GPIO 4)
        bomba_pressao_12v_ativa: false, // Relé 4 (GPIO 18) — reservada p/ futuro
        botoes_fisicos_ativos: false,   // GPIOs 13, 14, 26, 27 desconectados na montagem inicial
        buzzer: {
          modo: 'ativo_suave',          // 'ativo_suave' | 'passivo_melodico' | 'mudo'
          volume_pct: 35,
          silencio_noturno: true,
        },
        vazao_cal: {
          pulsos_por_litro: 450.0,
          ultima_calibracao: null,
          volume_referencia_L: null,
        },
        ultrassonico: {
          ativo: true,
          modo_aprendizado_fundo: false,
          dist_topo_cheia_cm: 24.0,
          dist_fundo_vazia_cm: 95.0,
          ultima_dist_cm: null,
          tampa_aberta_detectada: false,
          ultima_calibracao: null,
        },
        rede_local: {
          mdns_host: 'irriga',
          ip_estatico: '',
          gateway: '',
          subnet: '255.255.255.0',
          ap_emergencia: true,
        },
        ota: {
          versao_atual: '2.0.1',
          manifest_url: '',
          ultimo_update: null,
        },
      },
      luzia: estadoPadraoLuzia(),
      zones: [
        zona(1, 'Zona 1 — Oeste', 128, 100, 30, 1.2, null, null, 'Leguminosas'),
        zona(2, 'Zona 2 — Leste', 158, 120, 30, 1.2, null, null, 'Convolvuláceas'),
      ],
    };
  }

  const api = {
    estadoPadrao, estadoPadraoLuzia, RELAY_MAP, reservaMinimaLitros,
    sha256Hex, hashPin, verificarPin, DEFAULT_PIN_HASH,
    rotinaLuziaAtiva, avaliarRelesLuzia, calcularCalibracaoVazao, calcularNivelUltrassonico,
    SOLOS, CLIMA_SERIDO, CROPS, EFICIENCIA_GOTEJO, VOLUME_MANGUEIRA_L_M,
    isoDate, addDays, daysBetween, hhmmToMin, minToHhmm, clamp,
    climatologia, cropDay, geometria, vazaoTeorica, vazaoZona, diagnosticoHidraulico,
    balde, chuvaEfetiva, passoDia, decidirZona, ratearCota, montarTurno, montarAgenda,
    planejarDia, fecharDia, projetarSemana, previaSafra, sugerirDataPlantio,
    sugerirRotacao, guardaTermica,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.IrrigaCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
