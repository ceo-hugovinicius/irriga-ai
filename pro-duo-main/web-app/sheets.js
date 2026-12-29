/* ============================================================================
 * Irriga.ai Pro-Duo · v1.5.2-Argon — Sheets / Modais Interativos (sheets.js)
 * "Simplicidade de uso sem perda de funcionalidade"
 * ========================================================================== */
const Y = window.IrrigaYaml;
let sintomasSelecionados = [];
let relatoClaudeTexto = '';

function vincularScrollSeguroIos(scrim, sheet) {
  if (!scrim || !sheet || sheet._iosScrollBound) return;
  sheet._iosScrollBound = true;

  // Remove a camada de transform após a animação inicial para o WebKit do iOS não travar o hit-test de scroll
  sheet.addEventListener('animationend', () => {
    sheet.classList.add('no-anim');
  }, { once: true });

  // Truque 1px do iOS Safari: evita que o rubber-band no topo (0) ou fundo máximo transfira o gesto para a janela de trás
  sheet.addEventListener('touchstart', () => {
    window._modalTouchAtivo = Date.now();
    const maxScroll = sheet.scrollHeight - sheet.clientHeight;
    if (maxScroll > 2) {
      if (sheet.scrollTop <= 0) sheet.scrollTop = 1;
      else if (sheet.scrollTop >= maxScroll) sheet.scrollTop = maxScroll - 1;
    }
  }, { passive: true });

  sheet.addEventListener('touchmove', () => {
    window._modalTouchAtivo = Date.now();
  }, { passive: true });

  // Bloqueia scroll na cortina escura (.scrim) ou quando o conteúdo do modal não tem barra de rolagem
  scrim.addEventListener('touchmove', (ev) => {
    if (!sheet.contains(ev.target)) {
      ev.preventDefault();
      return;
    }
    if (sheet.scrollHeight <= sheet.clientHeight + 1) {
      ev.preventDefault();
    }
  }, { passive: false });
}

function abrirModal(html) {
  const m = document.getElementById('modal');
  if (!m) return;
  window._modalAberto = true;
  document.documentElement.classList.add('modal-open');
  document.body.classList.add('modal-open');

  // Se o modal já está aberto (ex: trocando chip no Guia de Culturas), atualiza in-place sem recriar a camada de toque do iOS!
  const sheetExistente = m.querySelector('.sheet');
  const scrimExistente = m.querySelector('.scrim');
  if (sheetExistente && scrimExistente) {
    const prevScroll = sheetExistente.scrollTop;
    sheetExistente.classList.add('no-anim');
    sheetExistente.innerHTML = `<div class="grab"></div>${html}`;
    sheetExistente.scrollTop = prevScroll;
    vincularScrollSeguroIos(scrimExistente, sheetExistente);
    return;
  }

  m.innerHTML = `<div class="scrim" onclick="if(event.target===this)fecharModal()">
    <div class="sheet" role="dialog" aria-modal="true">
      <div class="grab"></div>
      ${html}
    </div>
  </div>`;

  const novoScrim = m.querySelector('.scrim');
  const novoSheet = m.querySelector('.sheet');
  vincularScrollSeguroIos(novoScrim, novoSheet);
}

function fecharModal() {
  const m = document.getElementById('modal');
  if (m) m.innerHTML = '';
  window._modalAberto = false;
  window._modalTouchAtivo = 0;
  document.documentElement.classList.remove('modal-open');
  document.body.classList.remove('modal-open');
}
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharModal(); });

function destravarPeloModal(btn) {
  solicitarDestravamentoComPin(() => {
    if (btn) {
      const box = btn.closest('.locked-note') || btn.closest('.alert.warn') || btn.parentElement;
      if (box) {
        box.outerHTML = `<div class="alert success" style="margin-top:8px;padding:8px 12px;font-size:13px;display:flex;align-items:center;gap:6px"><span>✅ Painel destravado para edições</span></div>`;
      }
    }
    const m = document.getElementById('modal');
    if (m) {
      m.querySelectorAll('[disabled]').forEach((el) => {
        el.removeAttribute('disabled');
        el.style.opacity = '1';
      });
    }
  });
}

function avisoCadeado() {
  if (!S.ui.locked) return '';
  return `<div class="locked-note row between">
    <span>🔒 Cadeado ativo contra toques acidentais.</span>
    <button class="btn sm" style="background:var(--card);padding:5px 10px" onclick="destravarPeloModal(this)">🔓 Destravar</button>
  </div>`;
}

const PIN_LOCKOUT_KEY = 'irriga_pin_lockout_ts';
const PIN_ATTEMPTS_KEY = 'irriga_pin_attempts_cnt';

function verificarLockoutPin() {
  const lockoutUntil = parseInt(localStorage.getItem(PIN_LOCKOUT_KEY) || '0', 10);
  const agora = Date.now();
  if (lockoutUntil > agora) {
    return Math.ceil((lockoutUntil - agora) / 1000);
  }
  return 0;
}

function registrarErroPin() {
  const tentativas = parseInt(localStorage.getItem(PIN_ATTEMPTS_KEY) || '0', 10) + 1;
  localStorage.setItem(PIN_ATTEMPTS_KEY, String(tentativas));
  if (tentativas >= 5) {
    const lockoutUntil = Date.now() + 300000; // 5 minutos
    localStorage.setItem(PIN_LOCKOUT_KEY, String(lockoutUntil));
    if (typeof audit === 'function') {
      audit('segurança', '🚨 5 erros consecutivos de PIN: painel bloqueado por 5 minutos (Anti-Brute-Force)', 'segurança');
    }
    return { bloqueado: true, segundos: 300 };
  } else if (tentativas >= 3) {
    const lockoutUntil = Date.now() + 60000; // 1 minuto
    localStorage.setItem(PIN_LOCKOUT_KEY, String(lockoutUntil));
    if (typeof audit === 'function') {
      audit('segurança', '⚠️ 3 erros consecutivos de PIN: painel bloqueado por 1 minuto (Anti-Brute-Force)', 'segurança');
    }
    return { bloqueado: true, segundos: 60 };
  }
  return { bloqueado: false, tentativas, restantes: Math.max(1, 3 - tentativas) };
}

function limparErrosPin() {
  localStorage.removeItem(PIN_ATTEMPTS_KEY);
  localStorage.removeItem(PIN_LOCKOUT_KEY);
}

let _pinSuccessCallback = null;

function abrirModalPin(onSuccess) {
  if (onSuccess) _pinSuccessCallback = onSuccess;
  const segRest = verificarLockoutPin();
  if (segRest > 0) {
    abrirModal(`
      <div style="text-align:center;padding:16px 0">
        <div style="font-size:36px">🛑</div>
        <h3 style="margin-top:6px;color:var(--red)">Painel Temporariamente Bloqueado</h3>
        <p class="t13 mute" style="margin-top:4px">Excesso de tentativas incorretas de PIN.</p>
        <div class="card" style="margin:16px 0;background:var(--red-bg);border:1px solid var(--red-bd);padding:12px">
          <div class="t14 b" style="color:var(--red)">Proteção Anti-Brute-Force Ativa</div>
          <div class="t13" style="margin-top:4px">Aguarde <b>${segRest} segundos</b> para digitar o PIN novamente.</div>
        </div>
        <button class="btn full" onclick="fecharModal()">Fechar</button>
      </div>
    `);
    return;
  }

  let pinDigitado = '';
  function atualizarVisorPin() {
    const visor = document.getElementById('pin-visor-dots');
    if (!visor) return;
    visor.innerHTML = [0, 1, 2, 3].map((idx) => {
      const preenchido = idx < pinDigitado.length;
      return `<span style="width:14px;height:14px;border-radius:50%;background:${preenchido ? 'var(--green)' : 'var(--line)'};border:2px solid ${preenchido ? 'var(--green)' : 'var(--mute)'};display:inline-block"></span>`;
    }).join('');
  }

  window._digitarPin = function(digito) {
    if (verificarLockoutPin() > 0) {
      abrirModalPin(onSuccess || _pinSuccessCallback);
      return;
    }
    if (pinDigitado.length < 4) {
      pinDigitado += digito;
      atualizarVisorPin();
      if (pinDigitado.length === 4) {
        setTimeout(window._confirmarPin, 120);
      }
    }
  };

  window._apagarPin = function() {
    if (pinDigitado.length > 0) {
      pinDigitado = pinDigitado.slice(0, -1);
      atualizarVisorPin();
    }
  };

  window._confirmarPin = function() {
    const segRestNow = verificarLockoutPin();
    if (segRestNow > 0) {
      toast(`🔒 Painel bloqueado (${segRestNow}s restantes).`);
      abrirModalPin(onSuccess || _pinSuccessCallback);
      return;
    }

    const hashSalvo = S.security?.pinHash || C.DEFAULT_PIN_HASH;
    if (C.verificarPin(pinDigitado, hashSalvo)) {
      limparErrosPin();
      if (!S.security) S.security = { pinHash: hashSalvo, enabled: true };
      if (!S.security.pinHash || S.security.pinHash.length !== 64) {
        S.security.pinHash = C.DEFAULT_PIN_HASH;
      }
      delete S.security.pin;
      S.ui.locked = false;
      if (typeof iniciarTimerRelock === 'function') iniciarTimerRelock();
      salvarLocal();
      render();
      fecharModal();
      toast('🔓 Painel destravado com sucesso!');
      const cb = onSuccess || _pinSuccessCallback;
      _pinSuccessCallback = null;
      if (typeof cb === 'function') cb();
      return;
    }

    const visor = document.getElementById('pin-visor-dots');
    if (visor) {
      visor.style.transform = 'translateX(8px)';
      setTimeout(() => { if (visor) visor.style.transform = 'translateX(-8px)'; }, 70);
      setTimeout(() => { if (visor) visor.style.transform = 'translateX(0)'; }, 140);
    }
    const res = registrarErroPin();
    if (res.bloqueado) {
      toast(`🚨 Bloqueio de segurança: aguarde ${res.segundos}s para novas tentativas.`);
      abrirModalPin(onSuccess || _pinSuccessCallback);
      return;
    }
    toast(`❌ PIN incorreto! Restam ${res.restantes} tentativa(s) antes do bloqueio.`);
    pinDigitado = '';
    atualizarVisorPin();
  };

  abrirModal(`
    <div style="text-align:center;padding:10px 0">
      <div style="font-size:36px">🔒</div>
      <h3 style="margin-top:6px">Destravar Painel</h3>
      <p class="t13 mute" style="margin-top:2px">Digite o PIN de 4 dígitos (protegido por SHA-256).</p>
      
      <div id="pin-visor-dots" style="display:flex;justify-content:center;gap:12px;margin:20px 0;transition:transform .15s ease">
        <span style="width:14px;height:14px;border-radius:50%;background:var(--line);border:2px solid var(--mute);display:inline-block"></span>
        <span style="width:14px;height:14px;border-radius:50%;background:var(--line);border:2px solid var(--mute);display:inline-block"></span>
        <span style="width:14px;height:14px;border-radius:50%;background:var(--line);border:2px solid var(--mute);display:inline-block"></span>
        <span style="width:14px;height:14px;border-radius:50%;background:var(--line);border:2px solid var(--mute);display:inline-block"></span>
      </div>

      <div style="display:grid;grid-template-columns:repeat(3, 1fr);gap:10px;max-width:240px;margin:0 auto">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `
          <button class="btn" style="height:54px;font-size:20px;font-weight:700;border-radius:14px" onclick="window._digitarPin('${n}')">${n}</button>
        `).join('')}
        <button class="btn" style="height:54px;font-size:18px;border-radius:14px" onclick="window._apagarPin()">⌫</button>
        <button class="btn" style="height:54px;font-size:20px;font-weight:700;border-radius:14px" onclick="window._digitarPin('0')">0</button>
        <button class="btn green" style="height:54px;font-size:16px;font-weight:700;border-radius:14px" onclick="window._confirmarPin()">✓</button>
      </div>

      <div style="margin-top:16px">
        <button class="btn sm" onclick="fecharModal()">Cancelar</button>
      </div>
    </div>
  `);
}

function trocarPinModal() {
  if (S.ui.locked && S.security?.enabled !== false) {
    solicitarDestravamentoComPin(trocarPinModal);
    return;
  }
  abrirModal(`
    <h3>🔑 Redefinir PIN Criptografado</h3>
    <p class="t13 mute">Por segurança de conhecimento zero (SHA-256), o PIN nunca é salvo em texto puro. Informe o PIN atual e o novo PIN de 4 dígitos.</p>
    <div class="field" style="margin-top:14px">
      <label>PIN Atual (4 dígitos)</label>
      <input id="input-atual-pin" type="password" maxlength="4" inputmode="numeric" pattern="[0-9]*" placeholder="••••" style="font-size:20px;letter-spacing:8px;text-align:center" />
    </div>
    <div class="field">
      <label>Novo PIN (4 dígitos numéricos)</label>
      <div style="display:flex;gap:8px;align-items:center">
        <input id="input-novo-pin" type="password" maxlength="4" inputmode="numeric" pattern="[0-9]*" placeholder="••••" style="font-size:20px;letter-spacing:8px;text-align:center" />
        <button class="btn" type="button" style="height:46px;padding:0 12px" onclick="const inp=document.getElementById('input-novo-pin');if(inp){inp.type=inp.type==='password'?'text':'password';this.innerText=inp.type==='password'?'👁️':'🔒';}">👁️</button>
      </div>
    </div>
    <div style="display:grid;gap:8px;margin-top:14px">
      <button class="btn primary full" onclick="salvarNovoPin()">💾 Salvar Novo Hash do PIN</button>
      <button class="btn full" onclick="abrirAjustes()">Voltar</button>
    </div>
  `);
}

function salvarNovoPin() {
  const inpAtual = document.getElementById('input-atual-pin');
  const inpNovo = document.getElementById('input-novo-pin');
  const pinAtual = inpAtual ? inpAtual.value.trim() : '';
  const val = inpNovo ? inpNovo.value.trim() : '';
  const oldHash = S.security?.pinHash || C.DEFAULT_PIN_HASH;

  if (!C.verificarPin(pinAtual, oldHash)) {
    toast('❌ O PIN atual informado não confere!');
    return;
  }
  if (!val || val.length !== 4 || !/^\d{4}$/.test(val)) {
    toast('❌ Digite exatamente 4 dígitos numéricos para o novo PIN!');
    return;
  }
  const newHash = C.hashPin(val);
  S.security = { pinHash: newHash, enabled: S.security?.enabled !== false };
  try { localStorage.removeItem('irriga_pin_backup'); } catch (e) {}
  enviarComando({ acao: 'ping', auth_hash: C.hashPin(pinAtual), set_pin_hash: newHash });
  salvarConfigCloud();
  salvarLocal();
  toast('✅ PIN criptografado atualizado com sucesso!');
  abrirAjustes();
}

/* ============================================================================
 * 1. MODAL DAS LUZES DE ESPIA (CLICÁVEL MESMO COM CADEADO 🔒 TRANCADO)
 * ========================================================================== */
function abrirEspia(id) {
  const lista = window.ULTIMAS_ESPIAS || [];
  const e = lista.find((x) => x.id === id) || lista[0];
  if (!e) return;

  const outras = lista.filter((x) => x.id !== e.id);

  abrirModal(`
    <div class="row between" style="margin-bottom:8px">
      <span class="pill ${e.cor}"><span class="espia-led"></span>Luz de Espia do Painel</span>
      <span class="t12 mute">${S.ui.locked ? '🔒 Consulta livre' : '🔓 Painel aberto'}</span>
    </div>
    <h3>${e.titulo}</h3>
    <p class="t14 ink2" style="margin-top:6px;line-height:1.5">${e.resumo}</p>
    ${e.detalhe ? `<div class="alert info" style="margin-top:12px"><span class="ic">💡</span><div class="t14" style="line-height:1.45">${e.detalhe}</div></div>` : ''}
    ${e.acao ? `<button class="btn primary full" style="margin-top:14px" onclick='${e.acao[1]}'>${e.acao[0]} →</button>` : ''}
    ${outras.length ? `
      <div style="margin-top:16px">
        <div class="t12 mute b" style="margin-bottom:6px;text-transform:uppercase">Outros avisos ativos:</div>
        <div class="telltales">
          ${outras.map((x) => `<button class="espia ${x.cor}" onclick="abrirEspia('${x.id}')"><span class="espia-led"></span><span>${x.ic} ${esc(x.curto)}</span></button>`).join('')}
        </div>
      </div>` : ''}
    <button class="btn full" style="margin-top:14px" onclick="fecharModal()">Fechar</button>
  `);
}

function abrirModalCota() {
  const P = planos();
  const pedidoRealL = P.pHoje.pedidoRealL || 0;
  const liberadoAutoL = P.pHoje.totalL || 0;
  const manualExtraL = manualLitrosHoje();
  const gastoTotalDiaL = liberadoAutoL + manualExtraL;
  const deficitSedeL = Math.max(0, pedidoRealL - gastoTotalDiaL);
  const passandoSede = deficitSedeL >= 5;
  const cotaL = S.quota.daily_L;
  const saldoCotaL = Math.max(0, cotaL - gastoTotalDiaL);
  const pctCota = Math.round((100 * gastoTotalDiaL) / Math.max(1, cotaL));
  const capCaixa = S.tank.capacity || 1000;
  const nivelCaixa = S.tank.level_L ?? capCaixa;
  const reservaGadoL = C.reservaMinimaLitros(S.tank);
  const pctCaixa = Math.round((100 * nivelCaixa) / capCaixa);

  abrirModal(`
    <div class="row between" style="margin-bottom:8px">
      <span class="pill ${passandoSede ? 'red' : (gastoTotalDiaL > cotaL ? 'blue' : 'green')}">
        ${passandoSede ? '⚠️ Alerta de Sede' : (gastoTotalDiaL > cotaL ? '💧 Acima da Cota (Rega Manual)' : '✅ Cota em Ordem')}
      </span>
      <span class="t12 mute">${S.ui.locked ? '🔒 Consulta livre' : '🔓 Painel aberto'}</span>
    </div>
    <h3>🚰 Painel Hídrico & Reserva do Gado</h3>
    <p class="t14 ink2" style="margin-top:4px">
      Controle da cota diária de irrigação e proteção da reserva mínima da caixa compartilhada com o gado.
    </p>

    <div class="card" style="margin-top:12px;background:var(--sub);padding:12px 14px">
      <div class="list t13">
        <div class="li"><span>🚰 Cota diária autorizada</span><b>${fmtL(cotaL)}</b></div>
        <div class="li"><span>🌱 Pedido real das culturas</span><b>${fmtL(pedidoRealL)}</b></div>
        <div class="li"><span>⚙️ Programado automático</span><b>${fmtL(liberadoAutoL)}</b></div>
        <div class="li"><span>💧 Rega manual extra hoje</span><b>${fmtL(manualExtraL)}</b></div>
        <div class="li" style="border-top:1px dashed var(--line);padding-top:8px">
          <span><b>📊 Total do dia</b></span>
          <b>${fmtL(gastoTotalDiaL)} (${pctCota}%)</b>
        </div>
        <div class="li">
          <span>${gastoTotalDiaL > cotaL ? '⚠️ Acima da cota' : '🟢 Saldo restante na cota'}</span>
          <b>${gastoTotalDiaL > cotaL ? '+' + fmtL(gastoTotalDiaL - cotaL) : fmtL(saldoCotaL)}</b>
        </div>
      </div>
    </div>

    <div class="card" style="margin-top:10px;background:var(--card);padding:10px 14px;border:1px solid var(--line)">
      <div class="row between t13">
        <span>🪣 Caixa d'água de ${fmtL(capCaixa)}</span>
        <b>${fmtL(nivelCaixa)} (${pctCaixa}%)</b>
      </div>
      <div class="bar-track" style="margin-top:6px"><div class="bar-fill" style="width:${pctCaixa}%"></div></div>
      <div class="row between t12 mute" style="margin-top:6px">
        <span>🐄 Reserva mínima do gado (automação para antes):</span>
        <b>${fmtL(reservaGadoL)}</b>
      </div>
    </div>

    <div class="alert good" style="margin-top:10px">
      <span class="ic">🛡️</span>
      <div class="t12">
        <b>Isolamento Estrito de Cota Ativo:</b> A cota diária contabiliza <b>exclusivamente</b> os litros entregues enquanto as válvulas próprias do S.A.B.I.Á. (Zona 1 ou Zona 2) estão abertas. Aberturas de registros manuais em PVC, usos externos e relés do sistema <b>L.U.Z.I.A.</b> jamais consomem a cota de irrigação.
      </div>
    </div>

    <div style="display:grid;gap:8px;margin-top:14px">
      <button class="btn primary full" onclick="fecharModal();abrirAjustes()">⚙️ Alterar Cota Diária ou Nível da Caixa</button>
      <button class="btn full" onclick="fecharModal()">Fechar</button>
    </div>
  `);
}

/* ============================================================================
 * 2. OS 4 BOTÕES DE AÇÃO HUMANA + NOVO OVERRIDE "REGAR AGORA" (HORAS ⇄ LITROS)
 * ========================================================================== */
function abrirPausa() {
  const p = pausado();
  if (p) {
    abrirModal(`
      <h3>▶️ Retomar irrigação automática?</h3>
      <p class="t14 ink2">${S.pause.indefinite ? 'As regas estão pausadas sem prazo.' : `A pausa atual terminaria sozinha ${quando(Date.parse(S.pause.until))}.`}</p>
      <div style="display:grid;gap:8px;margin-top:14px">
        <button class="btn primary full" onclick="retomar('app');fecharModal();toast('▶️ Piloto automático retomado!')">▶️ Retomar automático agora</button>
        <button class="btn full" onclick="pausar(4,'app');fecharModal();toast('⏸️ Pausa estendida por +4 horas')">⏸️ Continuar pausado por mais 4 h</button>
        <button class="btn full" onclick="fecharModal()">Fechar</button>
      </div>
    `);
    return;
  }
  abrirModal(`
    <h3>⏸️ Pausar regas</h3>
    <p class="t14 ink2">Na pausa com tempo, o sistema <b>volta sozinho ao automático</b> depois — sem risco de esquecer desligado.</p>
    <div style="display:grid;gap:8px;margin-top:14px">
      <button class="btn primary full" onclick="pausar(2,'app');fecharModal();toast('⏸️ Pausado por 2 h (volta sozinho)')">⏸️ Pausar por 2 horas (volta sozinho)</button>
      <button class="btn full" onclick="pausar(6,'app');fecharModal();toast('⏸️ Pausado por 6 h (volta sozinho)')">⏸️ Pausar por 6 horas (trabalho na horta)</button>
      <button class="btn danger full" onclick="pausar(0,'app');fecharModal();toast('⏸️ Pausado até você retomar')">🛑 Pausar sem prazo (manual)</button>
      <button class="btn full" onclick="fecharModal()">Cancelar</button>
    </div>
  `);
}

/* Estado do Modal "Regar Agora" (Override / Flex com Conversor Horas ⇄ Litros) */
let regarModo = 'horas';      // 'horas' | 'litros'
let regarHorasVal = 1.0;      // ex.: 1 hora no total
let regarLitrosVal = 500;     // ex.: 500 litros no total
let regarZonasSel = [0, 1];   // [0, 1] (As 2 zonas), [0] (Só Zona 1), [1] (Só Zona 2)

function calcularConversaoRegar(modo, valor, zonasIdx) {
  const alvos = (Array.isArray(zonasIdx) && zonasIdx.length) ? zonasIdx : [0, 1];
  const vazoesLpm = alvos.map((idx) => Math.max(0.1, C.vazaoZona(S.zones[idx], S.soil)));
  const detalhes = [];

  if (modo === 'horas') {
    const horasTotal = Math.max(0.1, Number(valor) || 1);
    const minTotal = horasTotal * 60;
    // Se 2 zonas selecionadas, divide o tempo igualmente (ex: 1h = 30 min Zona 1 + 30 min Zona 2)
    const minPorZona = minTotal / alvos.length;
    const minutosMap = {};
    let litrosTotal = 0;
    alvos.forEach((idx, k) => {
      const l = minPorZona * vazoesLpm[k];
      minutosMap[idx] = minPorZona;
      litrosTotal += l;
      detalhes.push({
        zona: S.zones[idx].id,
        nome: S.zones[idx].nome.split('—')[0].trim(),
        minutos: minPorZona,
        litros: l,
        vazaoLph: Math.round(vazoesLpm[k] * 60),
      });
    });
    return {
      modo: 'horas',
      horasTotal,
      minTotal,
      litrosTotal,
      minutosMap,
      litrosMap: null,
      detalhes,
      frasePrincipal: `Regando por ${ fmtMin(minTotal) } → Vai gastar ${ fmtL(litrosTotal) }`,
      fraseSub: alvos.length === 2
        ? `Dividido em ${fmtMin(minPorZona)} na Zona 1 (${fmtL(detalhes[0].litros)}) + ${fmtMin(minPorZona)} na Zona 2 (${fmtL(detalhes[1].litros)})`
        : `Em ${detalhes[0].nome} com vazão de ${detalhes[0].vazaoLph} L/hora`,
    };
  } else {
    const litrosTotal = Math.max(10, Number(valor) || 500);
    // Se 2 zonas selecionadas, divide os litros igualmente entre as zonas selecionadas
    const litrosPorZona = litrosTotal / alvos.length;
    const litrosMap = {};
    let minTotal = 0;
    alvos.forEach((idx, k) => {
      const m = litrosPorZona / vazoesLpm[k];
      litrosMap[idx] = litrosPorZona;
      minTotal += m;
      detalhes.push({
        zona: S.zones[idx].id,
        nome: S.zones[idx].nome.split('—')[0].trim(),
        minutos: m,
        litros: litrosPorZona,
        vazaoLph: Math.round(vazoesLpm[k] * 60),
      });
    });
    return {
      modo: 'litros',
      horasTotal: minTotal / 60,
      minTotal,
      litrosTotal,
      minutosMap: null,
      litrosMap,
      detalhes,
      frasePrincipal: `Irrigando ${ fmtL(litrosTotal) } → Vai durar ${ fmtMin(minTotal) }`,
      fraseSub: alvos.length === 2
        ? `Dividido em ${fmtL(litrosPorZona)} na Zona 1 (${fmtMin(detalhes[0].minutos)}) + ${fmtL(litrosPorZona)} na Zona 2 (${fmtMin(detalhes[1].minutos)})`
        : `Em ${detalhes[0].nome} com vazão de ${detalhes[0].vazaoLph} L/hora`,
    };
  }
}

function atualizarInputRegar(val) {
  if (regarModo === 'horas') regarHorasVal = Math.max(0.1, Number(val) || 0.5);
  else regarLitrosVal = Math.max(10, Number(val) || 100);
  const calc = calcularConversaoRegar(regarModo, regarModo === 'horas' ? regarHorasVal : regarLitrosVal, regarZonasSel);
  const elPrin = document.getElementById('conv-frase-principal');
  const elSub = document.getElementById('conv-frase-sub');
  const elLista = document.getElementById('conv-lista-zonas');
  const elBtn = document.getElementById('btn-confirmar-override');
  if (elPrin) elPrin.textContent = calc.frasePrincipal;
  if (elSub) elSub.textContent = calc.fraseSub;
  if (elLista) {
    elLista.innerHTML = calc.detalhes.map((d) => `
      <div class="li t14">
        <span class="b">${esc(d.nome)} <span class="mute t12">(${d.vazaoLph} L/h)</span></span>
        <span><b>${fmtL(d.litros)}</b> · <b>${fmtMin(d.minutos)}</b></span>
      </div>
    `).join('');
  }
  if (elBtn) {
    elBtn.textContent = `💧 Regar Agora (${fmtL(calc.litrosTotal)} · ${fmtMin(calc.minTotal)})`;
  }
}

function confirmarOverrideModal() {
  const calc = calcularConversaoRegar(regarModo, regarModo === 'horas' ? regarHorasVal : regarLitrosVal, regarZonasSel);
  acionarOverrideRega({
    zonasIdx: regarZonasSel,
    minutosPorZona: calc.minutosMap,
    litrosPorZona: calc.litrosMap,
    origem: 'app',
    rotulo: `💧 Regar agora (${calc.modo === 'horas' ? fmtMin(calc.minTotal) : fmtL(calc.litrosTotal)})`,
  });
  fecharModal();
  toast(`💧 Rega manual iniciada: ${fmtL(calc.litrosTotal)} (${fmtMin(calc.minTotal)})!`);
}

function abrirRegarAgora(zonasIniciais) {
  if (Array.isArray(zonasIniciais) && zonasIniciais.length) regarZonasSel = zonasIniciais;
  const manualAtivo = S.manual && S.manual.fim > Date.now();
  const selKey = regarZonasSel.length === 2 ? 'ambas' : String(regarZonasSel[0]);
  const calc = calcularConversaoRegar(regarModo, regarModo === 'horas' ? regarHorasVal : regarLitrosVal, regarZonasSel);

  // Calcula também quanto dá +1h Flex (30 min Z1 + 30 min Z2) para exibir no botão rápido
  const flexCalc = calcularConversaoRegar('horas', 1.0, [0, 1]);

  abrirModal(`
    <div class="row between" style="margin-bottom:4px">
      <h3>💧 Regar Agora</h3>
      <span class="pill blue">Ação Manual</span>
    </div>
    <p class="t13 ink2">
      Ligue a irrigação na hora que quiser. Entra na conta do dia, mas <b>libera água mesmo se a cota diária ou a trava automática da caixa já tiverem sido atingidas</b>.
    </p>

    ${manualAtivo ? `
      <div class="alert warn">
        <span class="ic">💧</span>
        <div style="flex:1">
          <b>Rega manual em andamento (${fmtL(S.manual.litrosTotal)} liberados hoje).</b>
          <div class="t12">Você pode somar mais tempo/água abaixo ou parar agora.</div>
          <div style="margin-top:6px">
            <button class="btn danger sm" onclick="cancelarRegaManual();fecharModal()">✕ Parar e cancelar rega manual</button>
          </div>
        </div>
      </div>
    ` : ''}

    <!-- Botão Rápido "Little Treat / Flex" igual ao botão físico da caixa -->
    <div class="card" style="margin-top:12px;background:var(--sub);padding:12px 14px;border:1px dashed var(--blue-bd)">
      <div class="row between">
        <div>
          <div class="t13 b">🔥 Atalho "+1 Hora Flex" (Igual ao Botão Físico)</div>
          <div class="t12 mute">30 min na Zona 1 + 30 min na Zona 2 = <b>${fmtL(flexCalc.litrosTotal)}</b></div>
        </div>
        <button class="btn blue sm" onclick="botaoFisicoFlex1Hora('app');fecharModal()">+1h Agora</button>
      </div>
    </div>

    <!-- 1. Seleção de Zonas -->
    <div class="field">
      <label>1. Onde você quer irrigar?</label>
      <div class="seg">
        <button class="${selKey === 'ambas' ? 'sel' : ''}" onclick="regarZonasSel=[0,1];abrirRegarAgora()">As 2 zonas (1 e 2)</button>
        <button class="${selKey === '0' ? 'sel' : ''}" onclick="regarZonasSel=[0];abrirRegarAgora()">Só Zona 1</button>
        <button class="${selKey === '1' ? 'sel' : ''}" onclick="regarZonasSel=[1];abrirRegarAgora()">Só Zona 2</button>
      </div>
    </div>

    <!-- 2. Seleção de Unidade: Horas vs. Litros -->
    <div class="field">
      <label>2. Como prefere definir a rega?</label>
      <div class="seg">
        <button class="${regarModo === 'horas' ? 'sel' : ''}" onclick="regarModo='horas';abrirRegarAgora()">⏱️ Por Tempo (Horas)</button>
        <button class="${regarModo === 'litros' ? 'sel' : ''}" onclick="regarModo='litros';abrirRegarAgora()">🪣 Por Volume (Litros)</button>
      </div>
    </div>

    <!-- 3. Entrada de Valor + Atalhos Rápidos -->
    ${regarModo === 'horas' ? `
      <div class="field">
        <label>Quantas horas de rega? (Ex.: 0,5h = 30 min · 2h = 2 horas)</label>
        <div class="chips" style="margin-bottom:8px">
          ${[
            { h: 0.5, lbl: '30 min (0,5h)' },
            { h: 1.0, lbl: '1 hora' },
            { h: 1.5, lbl: '1h 30m' },
            { h: 2.0, lbl: '2 horas' },
            { h: 3.0, lbl: '3 horas' },
          ].map((op) => `<button class="chip ${Math.abs(regarHorasVal - op.h) < 0.05 ? 'sel' : ''}" onclick="regarHorasVal=${op.h};abrirRegarAgora()">${op.lbl}</button>`).join('')}
        </div>
        <input type="number" step="0.25" min="0.1" max="12" value="${regarHorasVal}" oninput="atualizarInputRegar(this.value)" placeholder="Digite as horas (ex: 2)" />
      </div>
    ` : `
      <div class="field">
        <label>Quantos litros de água quer jogar?</label>
        <div class="chips" style="margin-bottom:8px">
          ${[200, 500, 1000, 1500, 2000].map((l) => `<button class="chip ${Math.abs(regarLitrosVal - l) < 5 ? 'sel' : ''}" onclick="regarLitrosVal=${l};abrirRegarAgora()">${fmtL(l)}</button>`).join('')}
        </div>
        <input type="number" step="50" min="20" max="5000" value="${regarLitrosVal}" oninput="atualizarInputRegar(this.value)" placeholder="Digite os litros (ex: 1500)" />
      </div>
    `}

    <!-- 4. Painel de Conversão Automática em Tempo Real (Horas ⇄ Litros) -->
    <div class="conv-box">
      <div class="t12 b" style="text-transform:uppercase;letter-spacing:.04em;opacity:.85">🔄 Conversão Automática</div>
      <div id="conv-frase-principal" style="font-size:17px;font-weight:850;margin-top:3px">${esc(calc.frasePrincipal)}</div>
      <div id="conv-frase-sub" class="t12" style="margin-top:3px;opacity:.9">${esc(calc.fraseSub)}</div>
    </div>

    <div id="conv-lista-zonas" class="card" style="margin-top:10px;background:var(--sub);padding:10px 14px">
      ${calc.detalhes.map((d) => `
        <div class="li t14">
          <span class="b">${esc(d.nome)} <span class="mute t12">(${d.vazaoLph} L/h)</span></span>
          <span><b>${fmtL(d.litros)}</b> · <b>${fmtMin(d.minutos)}</b></span>
        </div>
      `).join('')}
    </div>

    <div style="display:grid;gap:8px;margin-top:14px">
      <button id="btn-confirmar-override" class="btn blue full" onclick="confirmarOverrideModal()">
        💧 Regar Agora (${fmtL(calc.litrosTotal)} · ${fmtMin(calc.minTotal)})
      </button>
      <button class="btn full" onclick="fecharModal()">Fechar</button>
    </div>
  `);
}

function abrirBoost() {
  const atual = S.boost.pct > 0 && Date.parse(S.boost.until) > Date.now() ? S.boost.pct : 0;
  abrirModal(`
    <h3>🌧️ "Era bom que chovesse"</h3>
    <p class="t14 ink2">Achou o dia muito quente ou seco? Aumente a água das próximas <b>24 horas</b> com 1 toque. Depois volta sozinho ao normal.</p>
    <div style="display:grid;gap:8px;margin-top:14px">
      <button class="btn ${atual === 25 ? 'primary' : ''} full" onclick="S.boost={pct:25,until:new Date(Date.now()+86400e3).toISOString()};S.boostLog.push(hoje());audit('app','🌧️ Era bom que chovesse: +25% por 24 h','boost',{pct:25});enviarComando({acao:'boost',pct:25});salvarConfigCloud();sincronizarEsp32();salvarLocal();render();fecharModal();toast('🌧️ +25% ativado por 24 horas!')">🌧️ Mais água (+25% por 24 horas)</button>
      <button class="btn ${atual === 50 ? 'primary' : ''} full" onclick="S.boost={pct:50,until:new Date(Date.now()+86400e3).toISOString()};S.boostLog.push(hoje());audit('app','🌧️ Era bom que chovesse: +50% por 24 h','boost',{pct:50});enviarComando({acao:'boost',pct:50});salvarConfigCloud();sincronizarEsp32();salvarLocal();render();fecharModal();toast('⛈️ +50% ativado por 24 horas!')">⛈️ Bastante água (+50% por 24 horas)</button>
      ${atual > 0 ? `<button class="btn danger full" onclick="cancelarBoost();fecharModal()">✕ Cancelar reforço (+${atual}%)</button>` : ''}
      <button class="btn full" onclick="fecharModal()">Fechar</button>
    </div>
  `);
}

function abrirChuva() {
  const hojeMm = S.chuvaLocal[hoje()] || 0;
  abrirModal(`
    <h3>☔ "Choveu aqui"</h3>
    <p class="t14 ink2">Caiu uma chuva no sítio? Anote aqui para o sistema descontar essa água e poupar a caixa de ${fmtL(S.tank.capacity || 1000)}.</p>
    ${hojeMm > 0 ? `
      <div class="alert good">
        <span class="ic">✅</span>
        <div style="flex:1">
          Já anotado hoje: <b>${hojeMm} mm</b> de chuva.
          <div style="margin-top:6px">
            <button class="btn danger sm" onclick="cancelarChuvaHoje();fecharModal()">✕ Desfazer registro de chuva</button>
          </div>
        </div>
      </div>` : ''}
    <div style="display:grid;gap:8px;margin-top:14px">
      <button class="btn primary full" onclick="choveuAqui(5,'app');fecharModal();toast('☔ +5 mm anotados!')">🌦️ Chuva fraca (~5 mm · só apagou a poeira)</button>
      <button class="btn primary full" onclick="choveuAqui(15,'app');fecharModal();toast('☔ +15 mm anotados!')">🌧️ Chuva boa (~15 mm · molhou bem a terra)</button>
      <button class="btn primary full" onclick="choveuAqui(30,'app');fecharModal();toast('☔ +30 mm anotados!')">⛈️ Chuva forte (~30 mm · lavou tudo)</button>
      <button class="btn full" onclick="fecharModal()">Fechar</button>
    </div>
  `);
}

/* ============================================================================
 * 3. DETALHES E HIDRÁULICA DA ZONA POR METROS DE FITA DE GOTEJAMENTO
 * ========================================================================== */
function salvarHidraulicaFita(i, campo, valor) {
  if (S.ui.locked) {
    solicitarDestravamentoComPin(() => salvarHidraulicaFita(i, campo, valor));
    return;
  }
  const z = S.zones[i];
  const num = Number(valor);
  if (!num || num <= 0) return;
  if (campo === 'tape_meters') z.tape_meters = C.clamp(Math.round(num), 10, 2000);
  if (campo === 'emitter_spacing_cm') {
    z.emitter_spacing_cm = C.clamp(Math.round(num), 10, 100);
    z.emitter_spacing_m = z.emitter_spacing_cm / 100;
  }
  if (campo === 'emitter_flow_lph') {
    z.emitter_flow_lph = C.clamp(Number(num.toFixed(2)), 0.2, 10);
    z.emitter_q_lph = z.emitter_flow_lph;
  }
  // Quando o usuário altera a fita/gotejador, usa a nova vazão calculada pela fita
  z.flow_cal_lpm = 0;
  const g = C.geometria(z, S.soil);
  audit('app', `📏 Zona ${z.id}: ${g.metros}m de fita · furos a ${g.espacamentoCm}cm · ${g.vazaoFuroLph} L/h → ${Math.round(g.vazaoLph)} L/h`, 'config');
  salvarConfigCloud();
  sincronizarEsp32();
  salvarLocal();
  render();
  abrirZona(i);
  toast('📏 Medidas salvas e sincronizadas na nuvem!');
}

function abrirZona(i) {
  const z = S.zones[i];
  const P = planos();
  const d = P.pHoje.porZona[i];
  const cd = d.cd;
  const g = C.geometria(z, S.soil);
  const dis = S.ui.locked ? 'disabled style="opacity:.55"' : '';

  abrirModal(`
    <h3>${cd ? cd.crop.emoji : '🟫'} ${esc(z.nome)}</h3>
    <p class="t14 mute">${cd ? `${cd.crop.nome} (${cd.crop.familia}) · Dia ${cd.dap} de ${cd.ciclo} · ${cd.nomeFase}` : 'Zona sem cultura ativa'}</p>
    ${avisoCadeado()}

    <!-- 1. Metragem da Fita de Gotejamento -->
    <div class="field">
      <label>📏 Metragem total de fita de gotejamento na zona (<b>${g.metros} metros</b>)</label>
      <div class="chips" style="margin-bottom:7px">
        ${[60, 80, 100, 120, 160, 200].map((m) => `
          <button ${dis} class="chip ${g.metros === m ? 'sel' : ''}" onclick="salvarHidraulicaFita(${i},'tape_meters',${m})">${m} m</button>
        `).join('')}
      </div>
      <input ${dis} type="number" step="5" min="10" max="2000" value="${g.metros}" onchange="salvarHidraulicaFita(${i},'tape_meters',this.value)" placeholder="Metros totais de fita (ex: 100)" />
    </div>

    <!-- 2. Espaçamento entre Gotejadores -->
    <div class="field">
      <label>📍 Espaçamento entre gotejadores na fita (<b>a cada ${g.espacamentoCm} cm</b>)</label>
      <div class="seg">
        ${[20, 30, 40, 50].map((cm) => `
          <button ${dis} class="${g.espacamentoCm === cm ? 'sel' : ''}" onclick="salvarHidraulicaFita(${i},'emitter_spacing_cm',${cm})">${cm} cm</button>
        `).join('')}
      </div>
    </div>

    <!-- 3. Vazão por Hora de Cada Gotejador -->
    <div class="field">
      <label>💧 Vazão de cada gotejador (<b>${g.vazaoFuroLph} L/hora por furo</b>)</label>
      <div class="chips" style="margin-bottom:7px">
        ${[
          { v: 0.8, lbl: '0,8 L/h (gravidade baixa)' },
          { v: 1.2, lbl: '1,2 L/h (gravidade padrão)' },
          { v: 1.6, lbl: '1,6 L/h (nominal)' },
          { v: 2.0, lbl: '2,0 L/h' },
        ].map((op) => `
          <button ${dis} class="chip ${Math.abs(g.vazaoFuroLph - op.v) < 0.05 ? 'sel' : ''}" onclick="salvarHidraulicaFita(${i},'emitter_flow_lph',${op.v})">${op.lbl}</button>
        `).join('')}
      </div>
      <input ${dis} type="number" step="0.1" min="0.3" max="8" value="${g.vazaoFuroLph}" onchange="salvarHidraulicaFita(${i},'emitter_flow_lph',this.value)" placeholder="Vazão L/h de cada gotejador" />
    </div>

    <!-- Resumo Hidráulico Calculado pela Fita -->
    <div class="card" style="margin-top:12px;background:var(--sub);padding:12px 14px">
      <div class="t12 mute b" style="text-transform:uppercase;margin-bottom:6px">🚰 Volume de Saída Calculado da Zona ${z.id}</div>
      <div class="list t14">
        <div class="li"><span>Total de gotejadores (${g.metros}m ÷ ${g.espacamentoCm}cm)</span><b>${g.gotejadores} gotejadores</b></div>
        <div class="li"><span>Saída por hora da zona</span><b style="color:var(--blue)">${Math.round(d.vazaoLph).toLocaleString('pt-BR')} L/hora</b></div>
        <div class="li"><span>Saída por minuto</span><b>${d.vazaoLpm.toFixed(1)} L/min</b></div>
      </div>
    </div>

    <!-- 4. Palhada e Ajuste Fino Permanente -->
    <div class="field">
      <label>🌾 Cobertura morta no solo (Palhada)</label>
      <div class="seg">
        <button ${dis} class="${!z.mulch ? 'sel' : ''}" onclick="if(!S.ui.locked){S.zones[${i}].mulch=false;salvarConfigCloud();sincronizarEsp32();salvarLocal();render();abrirZona(${i});}">Terra descoberta</button>
        <button ${dis} class="${z.mulch ? 'sel' : ''}" onclick="if(!S.ui.locked){S.zones[${i}].mulch=true;audit('app','🌾 Palhada ativada na Zona ${z.id}','config');salvarConfigCloud();sincronizarEsp32();salvarLocal();render();abrirZona(${i});}">🌾 Com palhada (−15% água)</button>
      </div>
    </div>

    <div class="field">
      <label>🎛️ Ajuste fino permanente da zona (${z.fine_pct >= 0 ? '+' : ''}${z.fine_pct || 0}%)</label>
      <div class="seg">
        ${[-20, -10, 0, 10, 20].map((v) => `<button ${dis} class="${(z.fine_pct || 0) === v ? 'sel' : ''}" onclick="if(!S.ui.locked){S.zones[${i}].fine_pct=${v};audit('app','Zona ${z.id}: ajuste fino ${v > 0 ? '+' + v : v}%','config');salvarConfigCloud();sincronizarEsp32();salvarLocal();render();abrirZona(${i});}">${v > 0 ? '+' + v : v}%</button>`).join('')}
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:16px">
      <button class="btn" onclick="abrirGuiaCulturas(${i})">📖 Guia & Espaçamentos</button>
      <button class="btn primary" onclick="abrirPlantio(${i})">🔄 Trocar cultura</button>
    </div>
    <button class="btn full" style="margin-top:10px" onclick="fecharModal()">Fechar</button>
  `);
}

/* ============================================================================
 * 4. GUIA DE CULTURAS & ESPAÇAMENTOS (CONSULTA 100% SEGURA — NÃO APAGA SAFRA!)
 * ========================================================================== */
function abrirGuiaCulturas(i, cropIdSel) {
  const z = S.zones[i];
  const famAtual = (z.crop && C.CROPS[z.crop.id] ? C.CROPS[z.crop.id].familia : z.crop?.anterior) || 'Leguminosas';
  const recomendadas = C.sugerirRotacao(famAtual);
  const cid = cropIdSel || recomendadas[0]?.id || 'feijao_verde';
  const c = C.CROPS[cid];
  const prev = C.previaSafra(z, S.soil, cid, hoje());
  const ehRecomendada = c.familia !== famAtual;

  abrirModal(`
    <div class="row between" style="margin-bottom:6px">
      <span class="pill green">📖 Modo Consulta Segura</span>
      <span class="t12 mute">Não altera sua safra atual</span>
    </div>
    <h3>📖 Culturas Possíveis & Espaçamentos</h3>
    <p class="t13 ink2">
      Consulte com calma o <b>espaçamento mínimo entre ruas (fitas)</b>, <b>espaçamento entre plantas</b> e preparo do solo para se planejar antes da próxima safra na <b>${esc(z.nome.split('—')[0].trim())}</b>.
    </p>

    <div class="field">
      <label>Toque em uma cultura para ver o preparo e espaçamento:</label>
      <div class="chips">
        ${Object.entries(C.CROPS).map(([id, cr]) => {
          const boaRotacao = cr.familia !== famAtual;
          return `<button class="chip ${id === cid ? 'sel' : ''}" onclick="abrirGuiaCulturas(${i},'${id}')">${cr.emoji} ${cr.nome}${boaRotacao ? '' : ' ⚠️'}</button>`;
        }).join('')}
      </div>
    </div>

    <!-- Ficha Técnica de Preparo e Espaçamento da Cultura Selecionada -->
    <div class="card" style="margin-top:12px;background:var(--sub);padding:14px 16px">
      <div class="row between">
        <div style="font-size:17px;font-weight:850">${c.emoji} ${esc(c.nome)} <span class="t12 mute">(${esc(c.familia)})</span></div>
        <span class="pill ${ehRecomendada ? 'green' : 'amber'}">${ehRecomendada ? '✅ Ótima rotação' : '⚠️ Mesma família'}</span>
      </div>

      <div class="shifts-grid" style="margin-top:10px">
        <div class="shift-box" style="background:var(--card)">
          <div class="t12 mute b">↔️ ESPAÇAMENTO DA RUA</div>
          <div class="t14 b" style="margin-top:3px;color:var(--blue)">${esc(c.espacamento_ruas_m || '1,0 m')}</div>
          <div class="t12 mute" style="margin-top:2px">Distância mínima entre fitas</div>
        </div>
        <div class="shift-box" style="background:var(--card)">
          <div class="t12 mute b">🌱 ENTRE PLANTAS / COVAS</div>
          <div class="t14 b" style="margin-top:3px;color:var(--green)">${esc(c.espacamento_plantas_m || '0,30 m')}</div>
          <div class="t12 mute" style="margin-top:2px">Ao longo da linha de gotejo</div>
        </div>
      </div>

      <div class="list t13" style="margin-top:10px">
        <div class="li"><span>⏳ Duração média do ciclo</span><b>${prev.ciclo} dias</b></div>
        <div class="li"><span>💧 Consumo médio na zona</span><b>~${fmtL(prev.totalL / prev.ciclo)}/dia (pico ${fmtL(prev.picoLDia)}/dia)</b></div>
        <div class="li"><span>🚜 Preparo recomendado</span><b style="text-align:right;max-width:62%">${esc(c.preparo || 'Canteiro adubado com fita central')}</b></div>
        <div class="li"><span>🧺 Ponto de colheita</span><b style="text-align:right;max-width:62%">${esc(c.colheita)}</b></div>
        ${c.reta_final ? `
          <div class="li">
            <span>🍯 Restrição hídrica final</span>
            <b style="text-align:right;max-width:62%;color:var(--amber)">Nos últimos ${c.reta_final.dias}d reduz rega p/ ${esc(c.reta_final.motivo)}</b>
          </div>
        ` : ''}
      </div>
    </div>

    <div style="display:grid;gap:8px;margin-top:14px">
      <button class="btn full" onclick="fecharModal()">✅ Fechar guia (manter safra atual intacta)</button>
      <button class="btn sm" style="color:var(--amber);border-color:var(--amber-bd)" onclick="abrirPlantio(${i},'${cid}')">
        Já colhi e quero substituir a cultura desta zona →
      </button>
    </div>
  `);
}

/* ============================================================================
 * 5. TROCAR CULTURA COM DUPLA CONFIRMAÇÃO EXPLÍCITA (EVITA PERDA ACIDENTAL)
 * ========================================================================== */
function executarTrocaCulturaConfirmada(i, cid, dt, famAnterior) {
  if (S.ui.locked) {
    solicitarDestravamentoComPin(() => executarTrocaCulturaConfirmada(i, cid, dt, famAnterior));
    return;
  }
  const z = S.zones[i];
  const antiga = z.crop && C.CROPS[z.crop.id] ? C.CROPS[z.crop.id].nome : 'canteiro livre';
  z.enabled = true;
  if (cid === 'nenhuma' || !cid) {
    z.crop = null;
    z.restricao_modo = 'auto';
    audit('app', `🔄 Confirmou canteiro livre na Zona ${z.id}: encerrou ${antiga} → Canteiro Livre (0 L/dia)`, 'config');
    toast(`🟫 Zona ${z.id} agora está como Canteiro Livre!`);
  } else {
    z.crop = { id: cid, plantio: dt, anterior: famAnterior };
    z.restricao_modo = 'auto';
    z.Dr_mm = 1.0;
    audit('app', `🔄 Confirmou troca de cultura na Zona ${z.id}: encerrou ${antiga} → plantou ${C.CROPS[cid].emoji} ${C.CROPS[cid].nome}`, 'config');
    toast(`🌱 Troca confirmada: ${C.CROPS[cid].nome} ativo na Zona ${z.id}!`);
  }
  salvarConfigCloud();
  sincronizarEsp32();
  render();
  fecharModal();
}

function abrirPlantio(i, cropIdSel, dataSel, pedirConfirmacao = false) {
  const z = S.zones[i];
  const temCulturaAtiva = !!(z.enabled && z.crop && z.crop.id && C.CROPS[z.crop.id]);
  const cropAtual = temCulturaAtiva ? C.CROPS[z.crop.id] : null;
  const dapAtual = temCulturaAtiva ? (C.daysBetween(z.crop.plantio, hoje()) + 1) : 0;
  const cicloAtual = cropAtual ? cropAtual.dias.reduce((a, b) => a + b, 0) : 0;

  const famAnterior = (cropAtual ? cropAtual.familia : z.crop?.anterior) || 'Leguminosas';
  const recomendadas = C.sugerirRotacao(famAnterior);
  const cid = cropIdSel !== undefined ? cropIdSel : (temCulturaAtiva ? z.crop.id : 'nenhuma');
  const isNenhuma = cid === 'nenhuma' || !cid;
  const cNova = isNenhuma
    ? { nome: 'Nenhuma (Canteiro Livre)', emoji: '🟫', familia: 'Nenhuma', espacamento_ruas_m: '—', espacamento_plantas_m: '—' }
    : (C.CROPS[cid] || C.CROPS['feijao_verde']);
  const dt = dataSel || hoje();
  const prev = isNenhuma ? { ciclo: 0, colheita: dt, totalL: 0 } : C.previaSafra(z, S.soil, cid, dt);
  const sug = (!isNenhuma && C.sugerirDataPlantio) ? C.sugerirDataPlantio(S, i, cid, dt) : null;
  const opcaoAtual = sug ? (sug.opcoes.find((o) => o.plantio === dt) || sug.opcoes[0]) : null;
  const choqueCota = opcaoAtual && !opcaoAtual.cabeNaCota;
  const melhorData = sug ? sug.melhor : null;

  abrirModal(`
    <div class="row between" style="margin-bottom:4px">
      <h3>🔄 ${temCulturaAtiva ? 'Trocar Cultura da Zona' : 'Cadastrar Cultura'} · Zona ${z.id}</h3>
      <button class="btn sm" onclick="abrirGuiaCulturas(${i},'${isNenhuma ? 'feijao_verde' : cid}')">📖 Só consultar guia</button>
    </div>

    ${temCulturaAtiva ? `
      <div class="alert warn" style="margin-top:6px">
        <span class="ic">⚠️</span>
        <div>
          <b>Safra em andamento: ${cropAtual.emoji} ${esc(cropAtual.nome)} (Dia ${dapAtual} de ${cicloAtual}).</b>
          <div class="t12" style="margin-top:2px">
            Use esta tela <b>apenas quando já tiver colhido</b> e for realmente iniciar a nova cultura. Para apenas planejar ou ver espaçamentos sem apagar a safra atual, toque em <b>"📖 Só consultar guia"</b> acima.
          </div>
        </div>
      </div>
    ` : ''}

    ${avisoCadeado()}

    <div class="field">
      <label>1. Escolha a nova cultura (ou deixe como canteiro livre)</label>
      <div class="chips">
        <button class="chip ${isNenhuma ? 'sel' : ''}" onclick="abrirPlantio(${i},'nenhuma','${dt}',false)">🟫 Nenhuma (Canteiro Livre)</button>
        ${Object.entries(C.CROPS).map(([id, c]) => {
          const rec = c.familia !== famAnterior;
          return `<button class="chip ${id === cid ? 'sel' : ''}" onclick="abrirPlantio(${i},'${id}','${dt}',false)">${c.emoji} ${c.nome}${rec ? '' : ' ⚠️'}</button>`;
        }).join('')}
      </div>
      <div class="t12 mute" style="margin-top:6px">
        ${isNenhuma
          ? '🟫 <b>Canteiro livre:</b> Irrigação automática = 0 L/dia. O botão manual "Regar Agora" continua liberado para molhar a terra antes do plantio.'
          : (cNova.familia === famAnterior
            ? `⚠️ Atenção: ${cNova.nome} repete a família <b>${famAnterior}</b> na mesma zona.`
            : `✅ Boa rotação (${cNova.familia}): ${C.sugerirRotacao(famAnterior).find((x) => x.id === cid)?.motivo || 'descansa a terra'}.`)}
      </div>
    </div>

    ${!isNenhuma ? `
      <div class="field">
        <label>2. Data do plantio da nova safra</label>
        <input type="date" value="${dt}" onchange="abrirPlantio(${i},'${cid}',this.value,false)" />
      </div>

      <!-- Resumo + Espaçamentos Mínimos da Nova Cultura -->
      <div class="card" style="margin-top:12px;background:var(--sub);padding:12px 14px">
        <div class="t12 mute b" style="text-transform:uppercase;margin-bottom:6px">📐 Espaçamento & Ciclo de ${cNova.emoji} ${cNova.nome}</div>
        <div class="list t13">
          <div class="li"><span>↔️ Espaçamento mínimo da rua</span><b>${esc(cNova.espacamento_ruas_m || '1,0 m')}</b></div>
          <div class="li"><span>🌱 Espaçamento entre plantas</span><b>${esc(cNova.espacamento_plantas_m || '0,30 m')}</b></div>
          <div class="li"><span>⏳ Ciclo até a colheita</span><b>${prev.ciclo} dias (~${fmtData(prev.colheita)})</b></div>
          <div class="li"><span>💧 Consumo total estimado</span><b>${fmtL(prev.totalL)}</b></div>
        </div>
      </div>

      ${choqueCota ? `
        <div class="alert warn" style="margin-top:10px;background:#fef3c7;border:1px solid #f59e0b;color:#92400e;padding:12px;border-radius:10px">
          <div class="t13 b" style="display:flex;align-items:center;gap:6px">
            <span>⚠️ Alerta: Risco de Estourar Cota de Água</span>
          </div>
          <p class="t12" style="margin:4px 0 8px 0;line-height:1.4">
            Plantando em <b>${fmtData(dt)}</b>, o consumo combinado das duas zonas atingirá pico de <b>${Math.round(opcaoAtual.picoCombinadoL)} L/dia</b>, superando a cota diária de <b>${S.quota.daily_L} L/dia</b>.
          </p>
          ${melhorData && melhorData.plantio !== dt ? `
            <div style="background:#fff;padding:8px 10px;border-radius:6px;border:1px dashed #d97706;margin-top:6px">
              <div class="t12" style="color:#78350f">
                💡 <b>Data recomendada para evitar choque:</b><br/>
                Plantando em <b>${fmtData(melhorData.plantio)}</b> (+${melhorData.offset} dias), o pico combinado cai para <b>${Math.round(melhorData.picoCombinadoL)} L/dia</b> ${melhorData.cabeNaCota ? '(cabe 100% na cota)' : '(mitigado)'}.
              </div>
              <button class="btn sm primary" style="margin-top:8px;width:100%" onclick="abrirPlantio(${i},'${cid}','${melhorData.plantio}',false)">
                📅 Usar Data Recomendada (${fmtData(melhorData.plantio)})
              </button>
            </div>
          ` : ''}
        </div>
      ` : ''}
    ` : ''}

    <!-- Passo de Dupla Confirmação Explícita ("Confirmar troca de cultura") -->
    ${pedirConfirmacao ? `
      <div class="card" style="margin-top:14px;background:var(--red-bg);border:2px solid var(--red-bd);padding:14px 16px">
        <div class="t14 b" style="color:var(--red)">🛑 Confirmar Alteração?</div>
        <p class="t13 ink2" style="margin-top:4px">
          Ao confirmar, a safra atual de <b>${cropAtual ? cropAtual.nome : 'cultura anterior'} (Dia ${dapAtual})</b> será encerrada e substituída por <b>${cNova.emoji} ${cNova.nome}</b>.
        </p>
        <div style="display:grid;gap:8px;margin-top:12px">
          <button class="btn primary full" onclick="executarTrocaCulturaConfirmada(${i},'${cid}','${dt}','${famAnterior}')">
            ✅ Sim, Confirmar Alteração
          </button>
          <button class="btn full" style="background:var(--card)" onclick="abrirPlantio(${i},'${cid}','${dt}',false)">
            ⬅️ Não, voltar sem trocar
          </button>
        </div>
      </div>
    ` : `
      <div style="display:grid;gap:8px;margin-top:14px">
        ${temCulturaAtiva ? `
          <button class="btn primary full" onclick="if(S.ui.locked){solicitarDestravamentoComPin(()=>abrirPlantio(${i},'${cid}','${dt}',true));return;} abrirPlantio(${i},'${cid}','${dt}',true)">
            🔄 Preparar Alteração para ${cNova.nome}...
          </button>
        ` : `
          <button class="btn primary full" onclick="executarTrocaCulturaConfirmada(${i},'${cid}','${dt}','${famAnterior}')">
            ✅ Confirmar ${isNenhuma ? 'Canteiro Livre' : `Plantio de ${cNova.nome}`}
          </button>
        `}
        <button class="btn full" onclick="fecharModal()">Cancelar (Manter como está)</button>
      </div>
    `}
  `);
}

/* ============================================================================
 * 6. CONSULTOR CLAUDE IA (SINTOMAS RÁPIDOS + YAML)
 * ========================================================================== */
function alternarSintoma(id) {
  if (sintomasSelecionados.includes(id)) sintomasSelecionados = sintomasSelecionados.filter((x) => x !== id);
  else sintomasSelecionados.push(id);
  abrirClaude();
}

async function compartilharYamlComClaude() {
  const P = planos();
  const yamlStr = Y.gerarYaml(S, P.pHoje, { sintomas: sintomasSelecionados, relato: relatoClaudeTexto });
  const blob = new Blob([yamlStr], { type: 'text/yaml;charset=utf-8' });
  const file = new File([blob], 'plano_irrigacao_sitio.yaml', { type: 'text/yaml' });

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        title: 'Irriga.ai Pro-Duo — Plano YAML',
        text: relatoClaudeTexto || 'Analise o arquivo plano_irrigacao_sitio.yaml do meu sítio.',
        files: [file],
      });
      audit('claude', '📤 Arquivo .yaml compartilhado com o Claude', 'claude');
      return;
    } catch (e) {}
  }

  try { await navigator.clipboard.writeText(yamlStr); } catch (e) {}
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'plano_irrigacao_sitio.yaml';
  a.click();
  toast('📥 Arquivo .yaml baixado e copiado!');
}

function aplicarRespostaClaude() {
  const txt = document.getElementById('claude-yaml-in')?.value || '';
  const res = Y.importarYaml(txt, S);
  if (!res.ok) { toast('⚠️ ' + res.erros[0]); return; }
  S = Object.assign(S, res.state);
  audit('claude', `🧠 Ajuste do Claude aplicado (${res.mudancas.join(', ') || 'revisão'})`, 'claude');
  salvar(); render(); fecharModal();
  toast(`✅ Ajustes do Claude aplicados!`);
}

function abrirClaude() {
  abrirModal(`
    <h3>🤖 Consultar o Claude IA</h3>
    <p class="t14 ink2">Toque nos sintomas abaixo se notou algo diferente na planta e envie o arquivo <code>.yaml</code> para o Claude analisar.</p>

    <div class="field">
      <label>O que você observou na planta? (opcional)</label>
      <div class="chips">
        ${Y.SINTOMAS_RAPIDOS.map((s) => `
          <button class="chip ${sintomasSelecionados.includes(s.id) ? 'sel' : ''}" onclick="alternarSintoma('${s.id}')">${s.emoji} ${esc(s.label)}</button>
        `).join('')}
      </div>
    </div>

    <div class="field">
      <label>Observação ou pergunta</label>
      <input type="text" placeholder="Ex: Quero trocar a Zona 1 para feijão verde..." value="${esc(relatoClaudeTexto)}" oninput="relatoClaudeTexto=this.value" />
    </div>

    <button class="btn primary full" style="margin-top:12px" onclick="compartilharYamlComClaude()">📤 Compartilhar .YAML c/ Claude</button>

    <div class="field" style="margin-top:16px;padding-top:12px;border-top:1px solid var(--line)">
      <div class="row between" style="margin-bottom:6px">
        <label style="margin:0">Receber resposta do Claude</label>
        <button class="btn sm" onclick="document.getElementById('yaml-file').click()">📂 Abrir arquivo .yaml</button>
      </div>
      <textarea id="claude-yaml-in" rows="3" placeholder="Ou cole aqui o bloco YAML que o Claude respondeu..."></textarea>
      <button class="btn blue full" style="margin-top:8px" onclick="aplicarRespostaClaude()">📥 Aplicar Ajuste do Claude</button>
    </div>

    <button class="btn full" style="margin-top:10px" onclick="fecharModal()">Fechar</button>
  `);
}

document.addEventListener('DOMContentLoaded', () => {
  const inp = document.getElementById('yaml-file');
  if (inp) {
    inp.addEventListener('change', async (ev) => {
      const f = ev.target.files?.[0];
      if (!f) return;
      const txt = await f.text();
      const res = Y.importarYaml(txt, S);
      if (!res.ok) { toast('⚠️ ' + res.erros[0]); return; }
      S = Object.assign(S, res.state);
      audit('claude', `📂 Arquivo ${f.name} importado`, 'claude');
      salvar(); render(); fecharModal();
      toast(`✅ Arquivo ${f.name} aplicado!`);
      inp.value = '';
    });
  }
});

/* ============================================================================
 * 7. AJUSTES GERAIS DO SISTEMA (SIMPLES E DIRETO)
 * ========================================================================== */
function abrirAjustes() {
  if (S.ui.locked && S.security?.enabled !== false) {
    solicitarDestravamentoComPin(abrirAjustes);
    return;
  }
  const dis = S.ui.locked ? 'disabled style="opacity:.55"' : '';
  const espOnline = !!(S.device?.online && (Date.now() - (S.device?.lastSeen || 0) < 35000));
  abrirModal(`
    <h3>⚙️ Ajustes do Sítio</h3>
    ${avisoCadeado()}

    <div class="field">
      <label>Aparência da tela</label>
      <div class="seg">
        <button class="${!S.ui.dark ? 'sel' : ''}" onclick="S.ui.dark=false;salvarLocal();render();abrirAjustes()">☀️ Tema Claro (Sol)</button>
        <button class="${S.ui.dark ? 'sel' : ''}" onclick="S.ui.dark=true;salvarLocal();render();abrirAjustes()">🌙 Modo Noite</button>
      </div>
    </div>

    <!-- Caixa d'Água, Reserva Mínima do Gado e Cota Diária -->
    <div class="card" style="margin-top:12px;background:var(--sub);padding:13px 14px;border:1px solid var(--line)">
      <div class="t13 b" style="margin-bottom:8px">🪣 Caixa d'Água, Reserva do Gado & Cota Diária</div>
      <div class="field" style="margin-top:4px">
        <label>Capacidade total da caixa d'água (<b>${fmtL(S.tank.capacity || 1000)}</b>)</label>
        <div class="chips" style="margin-bottom:6px">
          ${[500, 1000, 2000, 5000].map((cap) => `
            <button ${dis} class="chip ${(S.tank.capacity || 1000) === cap ? 'sel' : ''}" onclick="S.tank.capacity=${cap};S.tank.level_L=Math.min(S.tank.level_L??${cap},${cap});S.tank.reserve_L=C.clamp(C.reservaMinimaLitros(S.tank),0,${cap});S.tank.reserve_pct=Math.round((100*S.tank.reserve_L)/${cap});audit('app','Capacidade da caixa: ${cap} L','config');salvar();render();abrirAjustes()">${fmtL(cap)}</button>
          `).join('')}
        </div>
        <input ${dis} type="number" step="50" min="100" max="50000" value="${S.tank.capacity || 1000}" onchange="const cap=C.clamp(Number(this.value)||1000,100,50000);S.tank.capacity=cap;S.tank.level_L=Math.min(S.tank.level_L??cap,cap);S.tank.reserve_L=C.clamp(C.reservaMinimaLitros(S.tank),0,cap);S.tank.reserve_pct=Math.round((100*S.tank.reserve_L)/cap);audit('app','Capacidade da caixa: '+cap+' L','config');salvar();render();abrirAjustes()" />
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <div class="field">
          <label>🐄 Reserva mínima do gado (L)</label>
          <input ${dis} type="number" step="25" min="0" max="${S.tank.capacity || 1000}" value="${Math.round(C.reservaMinimaLitros(S.tank))}" onchange="const cap=S.tank.capacity||1000;const r=C.clamp(Number(this.value)||0,0,cap);S.tank.reserve_L=r;S.tank.reserve_pct=Math.round((100*r)/cap);audit('app','Reserva mínima do gado: '+r+' L','config');salvar();render();abrirAjustes()" />
        </div>
        <div class="field">
          <label>🚰 Cota diária máxima (L/dia)</label>
          <input ${dis} type="number" step="50" min="100" max="10000" value="${S.quota.daily_L}" onchange="S.quota.daily_L=C.clamp(Number(this.value)||2000,100,10000);audit('app','Cota diária: '+S.quota.daily_L+' L','config');salvar();render()" />
        </div>
      </div>

      <div class="field">
        <label>Nível atual estimado na caixa (0 a ${fmtL(S.tank.capacity || 1000)} — atualizado pelo ultrassom)</label>
        <input ${dis} type="number" step="25" min="0" max="${S.tank.capacity || 1000}" value="${Math.round(S.tank.level_L ?? 850)}" onchange="S.tank.level_L=C.clamp(Number(this.value)||0,0,S.tank.capacity||1000);salvar();render()" />
      </div>
      <div class="t12 mute" style="margin-top:6px">
        🛡️ A irrigação automática nunca baixa a caixa além de <b>${fmtL(C.reservaMinimaLitros(S.tank))}</b>. Se você acionar <b>"Regar agora"</b> manualmente, sua intervenção continua liberada.
      </div>
    </div>

    <div class="field">
      <label>Tipo de terra do sítio</label>
      <select ${dis} onchange="S.soil=this.value;audit('app','Solo: '+this.value,'config');salvarConfigCloud();sincronizarEsp32();salvarLocal();render()">
        ${Object.entries(C.SOLOS).map(([k, v]) => `<option value="${k}" ${S.soil === k ? 'selected' : ''}>${v.nome}</option>`).join('')}
      </select>
    </div>

    <!-- Seção de Segurança Anti-Griefing (PIN Criptografado SHA-256) -->
    <div class="card" style="margin-top:14px;background:var(--sub);padding:12px 14px;border:1px solid var(--line)">
      <div class="row between" style="align-items:center">
        <div>
          <div class="t13 b">🔒 Segurança Anti-Griefing (SHA-256)</div>
          <div class="t12 mute">Exigir PIN criptografado de 4 dígitos para destravar edições</div>
        </div>
        <input ${dis} type="checkbox" style="width:20px;height:20px" ${S.security?.enabled !== false ? 'checked' : ''} onchange="if(!S.security)S.security={pinHash:C.DEFAULT_PIN_HASH,enabled:true};S.security.enabled=this.checked;salvarConfigCloud();salvarLocal();render();toast(this.checked?'🔒 PIN ativado':'🔓 PIN desativado');abrirAjustes()" />
      </div>
      <div class="row between" style="margin-top:10px;align-items:center;border-top:1px dashed var(--line);padding-top:8px">
        <div class="t12 mute">Status: <b>🔒 PIN Protegido (Zero Texto Claro)</b></div>
        <button ${dis} class="btn sm" onclick="trocarPinModal()">🔑 Redefinir PIN</button>
      </div>
    </div>

    <!-- Avisos Sonoros Suaves (Buzzer Ativo 5V PWM "Canto do Sabiá") -->
    <div class="card" style="margin-top:14px;background:var(--sub);padding:12px 14px;border:1px solid var(--line)">
      <div class="row between" style="align-items:center;margin-bottom:8px">
        <div>
          <div class="t13 b">🎵 Avisos Sonoros do Quadro (Buzzer GPIO 2)</div>
          <div class="t12 mute">Envelope PWM 24 kHz suave para Buzzer Ativo 5V</div>
        </div>
        <button class="btn sm" onclick="enviarComando({acao:'testar_som',evento:'sabia'});toast('🔊 Reproduzindo Canto do Sabiá no ESP32!')">🔊 Testar</button>
      </div>
      <div class="seg">
        <button ${dis} class="${(S.hardware?.buzzer?.modo || 'ativo_suave') === 'ativo_suave' ? 'sel' : ''}" onclick="S.hardware.buzzer.modo='ativo_suave';salvar();render();abrirAjustes()">🐦 Ativo Suave</button>
        <button ${dis} class="${S.hardware?.buzzer?.modo === 'passivo_melodico' ? 'sel' : ''}" onclick="S.hardware.buzzer.modo='passivo_melodico';salvar();render();abrirAjustes()">🎹 Passivo</button>
        <button ${dis} class="${S.hardware?.buzzer?.modo === 'mudo' ? 'sel' : ''}" onclick="S.hardware.buzzer.modo='mudo';salvar();render();abrirAjustes()">🔇 Mudo</button>
      </div>
      <div class="row between" style="margin-top:10px;gap:10px">
        <label class="t12 mute" style="margin:0;flex:1">Volume Suave PWM (<b>${S.hardware?.buzzer?.volume_pct ?? 35}%</b>)</label>
        <input ${dis} type="range" min="15" max="90" step="5" style="max-width:170px" value="${S.hardware?.buzzer?.volume_pct ?? 35}" onchange="S.hardware.buzzer.volume_pct=Number(this.value);salvar();abrirAjustes()" />
      </div>
      <div class="row between" style="margin-top:8px">
        <span class="t12 mute">🌙 Silêncio Noturno (21:00 às 06:00 — não apita na rega das 04h)</span>
        <input ${dis} type="checkbox" style="width:18px;height:18px" ${S.hardware?.buzzer?.silencio_noturno !== false ? 'checked' : ''} onchange="S.hardware.buzzer.silencio_noturno=this.checked;salvar()" />
      </div>
    </div>

    <!-- Hardware Físico do Quadro Elétrico (Relés S.A.B.I.Á. e Botões) -->
    <div class="card" style="margin-top:14px;background:var(--sub);padding:12px 14px;border:1px solid var(--line)">
      <div class="t13 b" style="margin-bottom:8px">🔌 Hardware do Quadro Elétrico</div>
      <div class="list t12">
        <div class="li">
          <div><b>🚰 Válvula Mestre no Relé 1 (GPIO 4)</b><div class="mute">Abre junto com a Zona 1 ou Zona 2</div></div>
          <input ${dis} type="checkbox" style="width:19px;height:19px" ${S.hardware?.valvula_mestre_ativa !== false ? 'checked' : ''} onchange="S.hardware.valvula_mestre_ativa=this.checked;salvar();render()" />
        </div>
        <div class="li">
          <div><b>⚡ Bomba Pressurizadora 12V no Relé 4 (GPIO 18)</b><div class="mute">Reservada para dar pressão futura no sistema</div></div>
          <input ${dis} type="checkbox" style="width:19px;height:19px" ${S.hardware?.bomba_pressao_12v_ativa ? 'checked' : ''} onchange="S.hardware.bomba_pressao_12v_ativa=this.checked;salvar();render();toast(this.checked?'⚡ Relé 4 (Bomba 12V) ativado!':'⚡ Relé 4 mantido em reserva')" />
        </div>
        <div class="li">
          <div><b>🔘 Botões Físicos Soldados (GPIOs 13, 14, 26, 27)</b><div class="mute">Desligado evita falsos toques com fios desconectados</div></div>
          <input ${dis} type="checkbox" style="width:19px;height:19px" ${S.hardware?.botoes_fisicos_ativos ? 'checked' : ''} onchange="S.hardware.botoes_fisicos_ativos=this.checked;salvar();render();toast(this.checked?'🔘 Botões físicos habilitados (debounce 80ms)':'🛡️ Pinos dos botões isolados com segurança')" />
        </div>
      </div>
    </div>

    <!-- Ferramentas de Campo: Calibração, Tag NFC & Atualização Remota OTA -->
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px">
      <button class="btn" onclick="abrirModalCalibracao('vazao')">🎯 Calibrar Sensores</button>
      <button class="btn" onclick="abrirModalNfcRede()">📲 Tag NFC & IP Local</button>
      <button class="btn blue" onclick="abrirModalOta()">🚀 Atualização OTA</button>
      <button class="btn" onclick="abrirModalMapaReles()">🔌 Mapa Relés 1–8</button>
    </div>

    <!-- Telegram & Alertas do Sítio -->
    <div class="card" style="margin-top:14px;background:var(--sub);padding:12px 14px;border:1px solid var(--line)">
      <div class="row between" style="align-items:center">
        <div>
          <div class="t13 b">✈️ Telegram do Sítio & Família</div>
          <div class="t12 mute">Boletins diários, Pro Tips e alertas no grupo</div>
        </div>
        <button class="btn green sm" onclick="abrirModalTelegram('manha')">Abrir ✈️</button>
      </div>
    </div>

    <!-- Dispositivo SABIÁ (Hardware Autônomo & Nuvem) -->
    <div class="card" style="margin-top:14px;background:var(--sub);padding:12px 14px;border:1px solid var(--line)">
      <div class="t12 mute b" style="text-transform:uppercase;margin-bottom:4px">📡 SABIÁ: Sistema Autônomo de Balanço hídrico e Irrigação Assistida</div>
      <div class="t13" style="margin-bottom:8px">
        Status em Campo: <b>${espOnline ? '🟢 SABIÁ Conectado em Tempo Real' : '🟠 SABIÁ Offline (Aguardando Conexão)'}</b>
      </div>
      <button class="btn blue full sm" onclick="salvarConfigCloud();sincronizarEsp32();toast('☁️ Sincronização disparada para o SABIÁ!')">
        ☁️ Sincronizar Tudo com o SABIÁ via Nuvem
      </button>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:14px">
      <a class="btn" href="./dev-gui.html" style="text-decoration:none">🛠️ Bancada de Testes</a>
      <button class="btn danger" ${dis} onclick="if(!S.ui.locked && confirm('Restaurar o estado inicial de fábrica (Canteiro Livre)?')){localStorage.removeItem(KEY);S=novoEstado();salvarConfigCloud();render();fecharModal();toast('Sistema restaurado!')}">♻️ Restaurar padrão</button>
    </div>
    <button class="btn full" style="margin-top:10px" onclick="fecharModal()">Fechar</button>
  `);
}

/* ============================================================================
 * 8. MODAL INFORMATIVO DO SABIÁ (EXPLICAÇÃO DO SERVIDOR AUTÔNOMO)
 * ========================================================================== */
function abrirModalSabia() {
  const espOnline = !!(S.device?.online && (Date.now() - (S.device?.lastSeen || 0) < 35000));
  const tel = S.device?.telemetry;
  const lastSeenStr = S.device?.lastSeen ? quando(S.device.lastSeen) : 'Nenhuma conexão recente';

  abrirModal(`
    <div class="row between" style="margin-bottom:8px;align-items:center">
      <div style="display:flex;align-items:center;gap:10px">
        <span style="font-size:32px">🦅</span>
        <div>
          <h3 style="margin:0">SABIÁ</h3>
          <div class="t12 mute">Sistema Autônomo de Balanço hídrico e Irrigação Assistida</div>
        </div>
      </div>
      <span class="pill ${espOnline ? 'green' : 'amber'}" style="font-size:12px;font-weight:700">
        ${espOnline ? '🟢 Online' : '🟠 Offline'}
      </span>
    </div>

    <!-- O que é o SABIÁ e o que ele faz pelo agricultor -->
    <div class="card" style="margin-top:12px;background:var(--sub);border:1px solid var(--line);padding:14px">
      <div class="t13 b" style="margin-bottom:6px;color:var(--ink)">🌱 O que é o SABIÁ e o que ele faz por você?</div>
      <p class="t13 ink2" style="margin-bottom:10px;line-height:1.5">
        O <b>SABIÁ</b> é o servidor de tomada de decisões de irrigação eficiente da sua propriedade. Ele atua como o cérebro autônomo em campo, garantindo que suas plantas recebam exatamente a água necessária com máxima economia e segurança:
      </p>
      
      <div class="list t13">
        <div class="li" style="padding:6px 0;border-bottom:1px solid var(--line)">
          <span>💧 <b>Decisão Agronômica Precisa (FAO-56):</b></span>
          <span class="mute">Calcula a sede real de cada canteiro considerando sol, vento, umidade, palhada e fase da cultura.</span>
        </div>
        <div class="li" style="padding:6px 0;border-bottom:1px solid var(--line)">
          <span>🌅 <b>2 Turnos no Fresco (04h e 16h):</b></span>
          <span class="mute">Irriga quando a evaporação é menor e dá tempo para o poço recompor a caixa de ${fmtL(S.tank.capacity || 1000)}.</span>
        </div>
        <div class="li" style="padding:6px 0;border-bottom:1px solid var(--line)">
          <span>🛡️ <b>Fila Anti-Colisão (Filtro 120 Mesh):</b></span>
          <span class="mute">Nunca abre duas zonas ao mesmo tempo, mantendo a pressão correta e protegendo o filtro de discos.</span>
        </div>
        <div class="li" style="padding:6px 0;border-bottom:1px solid var(--line)">
          <span>🚨 <b>Guardião Hidráulico contra Acidentes:</b></span>
          <span class="mute">Desliga tudo se a mangueira estourar ou se a tubulação secar (falta de sucção ou bomba parada).</span>
        </div>
        <div class="li" style="padding:6px 0">
          <span>📶 <b>Autonomia sem Internet:</b></span>
          <span class="mute">Trabalha 100% sozinho na roça. Mesmo que você saia com o celular ou caia a internet, o SABIÁ continua regando.</span>
        </div>
      </div>
    </div>

    <!-- Telemetria em Tempo Real -->
    <div class="card" style="margin-top:12px;background:var(--card);border:1px solid var(--line);padding:12px 14px">
      <div class="t12 mute b" style="text-transform:uppercase;margin-bottom:8px">📊 Diagnóstico & Telemetria em Tempo Real</div>
      <div class="list t13">
        <div class="li"><span>Comunicação com o Campo:</span><b>${espOnline ? '🟢 Ativa e Operacional' : '🟠 Aguardando Sinal do SABIÁ'}</b></div>
        <div class="li"><span>Último Pacote Recebido:</span><b>${lastSeenStr}</b></div>
        <div class="li"><span>Vazão Hidráulica (Sensor SF1):</span><b>${tel && typeof tel.flow_lpm === 'number' ? tel.flow_lpm.toFixed(1) + ' L/min' : '0.0 L/min'}</b></div>
        <div class="li"><span>Nível da Caixa d'Água:</span><b>${Math.round(S.tank.level_L ?? 3750)} L (${Math.round((100 * (S.tank.level_L ?? 3750)) / S.tank.capacity)}%)</b></div>
        <div class="li"><span>Saúde do Filtro 120 Mesh:</span><b>${Math.round(S.filtro?.pct ?? 96)}%</b></div>
        <div class="li"><span>Operação no Momento:</span><b>${tel && tel.active_zone > 0 ? `Regando Zona ${tel.active_zone} (~${Math.round(tel.active_rem_L || 0)} L restantes)` : 'Repouso / Standby'}</b></div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:16px">
      <button class="btn blue full" onclick="salvarConfigCloud();sincronizarEsp32();toast('☁️ Sincronização disparada com o SABIÁ!');fecharModal()">
        🔄 Sincronizar Agora
      </button>
      <button class="btn full" onclick="fecharModal()">Fechar</button>
    </div>
    <button class="btn green full sm" style="margin-top:8px" onclick="abrirModalTelegram('manha')">
      ✈️ Ver Boletim do SABIÁ para o Telegram
    </button>
  `);
}

/* ============================================================================
 * 9. MODAL DE AUTOMAÇÃO · ROBÔ DO TELEGRAM (GRUPO DA FAMÍLIA)
 * ========================================================================== */
function abrirModalTelegram(aba = 'robo', subtipoAlerta = 'tubo_seco') {
  const Notif = window.SabiaNotificacoes;
  if (!Notif) {
    toast('⚠️ Módulo de notificações carregando...');
    return;
  }

  const P = typeof planos === 'function' ? planos() : null;
  const usadoL = typeof usadoHoje === 'function' ? usadoHoje() : 0;
  const hojeStr = typeof hoje === 'function' ? hoje() : null;

  let textoMsg = '';
  if (aba === 'manha') {
    textoMsg = Notif.gerarResumoManha(S, P, hojeStr);
  } else if (aba === 'tarde') {
    textoMsg = Notif.gerarResumoTarde(S, P, hojeStr, usadoL);
  } else if (aba === 'alertas') {
    textoMsg = Notif.gerarAlertaEmergencia(subtipoAlerta, {
      siteNome: S.site?.nome,
      zona: 1,
      nivel_L: Math.round(S.tank?.level_L ?? 1000),
      pct: Math.round(100 * (S.tank?.level_L ?? 1000) / (S.tank?.capacity || 5000)),
      pctFiltro: Math.round(S.filtro?.pct ?? 65),
    });
  }

  const segTg = typeof lerSegredoTelegram === 'function' ? lerSegredoTelegram() : { token: '', chat_id: '' };
  const botConfigurado = !!(segTg.token && segTg.chat_id);
  window._boletimParaEnvio = textoMsg;

  window._salvarConfigRoboTelegram = function() {
    if (!S.site) S.site = {};
    const tokenInput = document.getElementById('tg-bot-token');
    const chatInput = document.getElementById('tg-chat-id');
    const autoManha = document.getElementById('tg-check-manha');
    const autoTarde = document.getElementById('tg-check-tarde');
    const autoEmerg = document.getElementById('tg-check-emerg');

    const tk = tokenInput ? tokenInput.value.trim() : segTg.token;
    const ch = chatInput ? chatInput.value.trim() : segTg.chat_id;
    if (typeof salvarSegredoTelegram === 'function') salvarSegredoTelegram(tk, ch);
    delete S.site.telegram_token;
    delete S.site.telegram_chat_id;

    if (autoManha) S.site.telegram_auto_manha = autoManha.checked;
    if (autoTarde) S.site.telegram_auto_tarde = autoTarde.checked;
    if (autoEmerg) S.site.telegram_auto_emergencias = autoEmerg.checked;
    S.site.telegram_bot_ativo = true;

    // Envia credenciais diretamente para a memória NVS do ESP32 (sem retain público!)
    if (tk && ch) {
      enviarComando({ acao: 'ping', tg_token: tk, tg_chat: ch });
    }
    salvarConfigCloud();
    salvarLocal();
    toast('💾 Configurações do Telegram salvas com segurança!');
    abrirModalTelegram('robo');
  };

  window._detectarChatIdTelegram = async function() {
    const tokenInput = document.getElementById('tg-bot-token');
    const token = tokenInput ? tokenInput.value.trim() : (segTg.token || '');
    if (!token) {
      toast('⚠️ Preencha o Token do Bot antes de detectar o grupo.');
      return;
    }
    toast('🔍 Buscando mensagens recentes no bot do Telegram...');
    try {
      const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/getUpdates`);
      const data = await res.json();
      if (!data.ok || !data.result || data.result.length === 0) {
        toast('ℹ️ Nenhuma mensagem encontrada. Adicione o bot ao grupo e envie qualquer mensagem (ex: /start).');
        return;
      }
      // Procura a última mensagem de grupo ou supergrupo
      let chatEncontrado = null;
      for (let i = data.result.length - 1; i >= 0; i--) {
        const msg = data.result[i].message || data.result[i].channel_post;
        if (msg && msg.chat) {
          chatEncontrado = msg.chat;
          break;
        }
      }
      if (chatEncontrado) {
        const chatInput = document.getElementById('tg-chat-id');
        if (chatInput) chatInput.value = chatEncontrado.id;
        toast(`✅ Grupo detectado: "${chatEncontrado.title || chatEncontrado.first_name || 'Grupo'}" (ID: ${chatEncontrado.id})`);
      } else {
        toast('ℹ️ Envie uma mensagem dentro do grupo do Telegram e tente de novo.');
      }
    } catch (e) {
      toast('❌ Falha ao consultar a API do Telegram.');
    }
  };

  window._testarDisparoNoGrupoTelegram = async function(customTexto = null) {
    const segNow = typeof lerSegredoTelegram === 'function' ? lerSegredoTelegram() : { token: '', chat_id: '' };
    const token = segNow.token;
    const chatId = segNow.chat_id;
    if (!token || !chatId) {
      toast('⚠️ Configure o Token e o Chat ID do Telegram antes de testar.');
      return;
    }
    const envio = customTexto || textoMsg || `🔔 *TESTE OPERACIONAL DO SABIÁ* 🦅\n📍 *${S.site?.nome || 'Sítio'}*\n\nConexão com o grupo da família realizada com sucesso! O robô enviará boletins diários às 06:00 e 18:00 com 100% de segurança e privacidade.`;
    toast('🔔 Disparando mensagem para o grupo do Telegram...');
    try {
      if (typeof dispararMensagemTelegram === 'function') {
        const ok = await dispararMensagemTelegram(envio, 'teste');
        if (ok) {
          toast('✅ Mensagem entregue no grupo do Telegram com sucesso!');
          if (typeof audit === 'function') audit('app', '🔔 Mensagem de teste enviada ao grupo do Telegram', 'notificacao');
        } else {
          toast('⚠️ Telegram respondeu com erro. Verifique se o Bot é membro do grupo.');
        }
      }
    } catch (e) {
      toast('❌ Falha ao conectar ao Telegram.');
    }
  };

  abrirModal(`
    <div class="row between" style="margin-bottom:8px;align-items:center">
      <div style="display:flex;align-items:center;gap:10px">
        <span style="font-size:30px">✈️</span>
        <div>
          <h3 style="margin:0">Robô do Telegram (Grupo da Família)</h3>
          <div class="t12 mute">Envio 100% autônomo, seguro e oficial direto do ESP32/Nuvem</div>
        </div>
      </div>
      <span class="pill ${botConfigurado ? 'green' : 'amber'}" style="font-size:11px;font-weight:700">
        ${botConfigurado ? '🟢 Bot Conectado' : '🟠 Aguardando Dados'}
      </span>
    </div>

    <!-- Navegação de Abas -->
    <div class="seg" style="margin:12px 0 14px 0">
      <button class="${aba === 'robo' ? 'sel' : ''}" onclick="abrirModalTelegram('robo')">⚙️ Robô & Grupo</button>
      <button class="${aba === 'manha' ? 'sel' : ''}" onclick="abrirModalTelegram('manha')">☀️ Manhã (06h)</button>
      <button class="${aba === 'tarde' ? 'sel' : ''}" onclick="abrirModalTelegram('tarde')">🌙 Noite (18h)</button>
      <button class="${aba === 'alertas' ? 'sel' : ''}" onclick="abrirModalTelegram('alertas', '${subtipoAlerta}')">🚨 Alertas</button>
    </div>

    ${aba === 'robo' ? `
      <!-- Configurações do Bot do Telegram -->
      <div class="card" style="background:var(--sub);border:1px solid var(--line);padding:14px;margin-bottom:14px">
        <div class="t13 b" style="margin-bottom:4px">👥 Conectar ao Grupo do Telegram</div>
        <p class="t12 mute" style="margin-bottom:12px;line-height:1.5">
          O bot entrega os boletins no grupo de forma oficial e silenciosa. Não tem acesso a conversas particulares, fotos ou dados pessoais.
        </p>

        <div class="field">
          <label>Token do Bot (obtido no @BotFather do Telegram — salvo apenas localmente)</label>
          <input id="tg-bot-token" type="password" placeholder="Ex: 7123456789:AAHkQZp_X9..." value="${esc(segTg.token || '')}" />
        </div>

        <div class="field" style="margin-top:10px">
          <div class="row between" style="align-items:center;margin-bottom:4px">
            <label style="margin:0">ID do Grupo do Telegram (Chat ID)</label>
            <button class="btn sm" onclick="window._detectarChatIdTelegram()" style="padding:2px 8px;font-size:11px" title="Busca automaticamente o grupo em que o bot foi adicionado">
              🔍 Detectar Automaticamente
            </button>
          </div>
          <input id="tg-chat-id" type="text" placeholder="Ex: -1001234567890 ou @nomedogrupo" value="${esc(segTg.chat_id || '')}" />
        </div>

        <div class="locked-note" style="margin-top:12px;font-size:12px;background:var(--green-bg);color:var(--green);border-color:var(--green-bd)">
          🛡️ <b>Segurança e Privacidade Máxima:</b> O Telegram não pede leitura de QR Code da sua conta. O robô tem identidade própria e opera de graça direto pelo ESP32 ou pela nuvem sem precisar de PC ligado!
        </div>

        <div class="list" style="margin-top:14px">
          <div class="li" style="padding:8px 0;border-bottom:1px solid var(--line)">
            <div>
              <div class="t13 b">☀️ Boletim Matinal às 06:00</div>
              <div class="t12 mute">Status da lavoura, DAP e Pro Tip agronômica do dia</div>
            </div>
            <input id="tg-check-manha" type="checkbox" style="width:20px;height:20px" ${S.site?.telegram_auto_manha !== false ? 'checked' : ''} />
          </div>
          <div class="li" style="padding:8px 0;border-bottom:1px solid var(--line)">
            <div>
              <div class="t13 b">🌙 Fechamento do Dia às 18:00</div>
              <div class="t12 mute">Total regado, cota economizada e repouso noturno</div>
            </div>
            <input id="tg-check-tarde" type="checkbox" style="width:20px;height:20px" ${S.site?.telegram_auto_tarde !== false ? 'checked' : ''} />
          </div>
          <div class="li" style="padding:8px 0">
            <div>
              <div class="t13 b">🚨 Alertas Urgentes Imediatos</div>
              <div class="t12 mute">Cano seco, bomba sem vazão ou caixa abaixo de 20%</div>
            </div>
            <input id="tg-check-emerg" type="checkbox" style="width:20px;height:20px" ${S.site?.telegram_auto_emergencias !== false ? 'checked' : ''} />
          </div>
        </div>

        <div class="locked-note" style="margin-top:12px;font-size:12px">
          🛡️ <b>Quedas de Internet:</b> Quedas rápidas de Wi-Fi não geram alertas para não incomodar a família. O aviso de conexão só é disparado se o SABIÁ passar <b>mais de 24 horas consecutivas</b> sem ping.
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:14px">
          <button class="btn blue full" onclick="window._salvarConfigRoboTelegram()">
            💾 Salvar Configurações
          </button>
          <button class="btn full" onclick="window._testarDisparoNoGrupoTelegram()">
            🔔 Disparar Teste no Grupo
          </button>
        </div>
      </div>
    ` : `
      <!-- Prévia do Conteúdo Automático que o Robô Envia -->
      ${aba === 'alertas' ? `
        <div style="margin-bottom:12px">
          <label class="t12 b mute" style="display:block;margin-bottom:6px">Selecione o Tipo de Alerta para Visualizar:</label>
          <div class="seg" style="flex-wrap:wrap">
            <button class="${subtipoAlerta === 'tubo_seco' ? 'sel' : ''}" onclick="abrirModalTelegram('alertas', 'tubo_seco')">🚨 Tubo Seco</button>
            <button class="${subtipoAlerta === 'caixa_critica' ? 'sel' : ''}" onclick="abrirModalTelegram('alertas', 'caixa_critica')">🪣 Caixa Baixa</button>
            <button class="${subtipoAlerta === 'filtro_sujo' ? 'sel' : ''}" onclick="abrirModalTelegram('alertas', 'filtro_sujo')">🧹 Filtro 120M</button>
            <button class="${subtipoAlerta === 'sabia_offline_24h' ? 'sel' : ''}" onclick="abrirModalTelegram('alertas', 'sabia_offline_24h')">📡 Sem Sinal >24h</button>
          </div>
        </div>
      ` : ''}

      <div class="card" style="background:var(--sub);border:1px solid var(--line);padding:14px;border-radius:16px;margin-bottom:14px">
        <div class="row between" style="margin-bottom:8px;align-items:center">
          <span class="t12 mute b" style="text-transform:uppercase">
            ${aba === 'manha' ? '☀️ O que o bot envia às 06:00' : (aba === 'tarde' ? '🌙 O que o bot envia às 18:00' : '🚨 Mensagem de emergência imediata')}
          </span>
          <span class="pill green" style="font-size:11px;padding:2px 8px">Disparo Automático</span>
        </div>
        <div style="background:#E7FCE3;color:#0F1D15;border-radius:12px;padding:14px 16px;border:1px solid #BCEAB8;font-size:13px;line-height:1.55;white-space:pre-wrap;word-break:break-word;max-height:280px;overflow-y:auto;box-shadow:0 1px 3px rgba(0,0,0,0.05);font-family:inherit">
${esc(textoMsg)}
        </div>
      </div>

      <button class="btn green full" style="font-weight:700;margin-bottom:10px" onclick="window._testarDisparoNoGrupoTelegram(window._boletimParaEnvio)">
        🔔 Disparar Este Boletim no Grupo Agora
      </button>
    `}

    <button class="btn full" onclick="fecharModal()">Fechar</button>
  `);
}

// Retrocompatibilidade
window.abrirModalWhatsApp = abrirModalTelegram;

/* ============================================================================
 * 10. L.U.Z.I.A. — MAPA FÍSICO DOS 8 RELÉS E EDITOR DE AGENDAS / APELIDOS
 * ========================================================================== */
function abrirModalMapaReles() {
  const tel = S.device?.telemetry || {};
  const relOn = Array.isArray(tel.relays) ? tel.relays : [];

  const linhas = C.RELAY_MAP.map((rm, idx) => {
    const chLz = (S.luzia?.reles || []).find((x) => Number(x.rele) === rm.rele);
    const ligado = !!relOn[idx];
    let desc = rm.papel;
    if (!rm.reservado && chLz?.apelido) {
      desc = `${chLz.apelido} (Canal L.U.Z.I.A.)`;
    } else if (rm.rele === 4) {
      desc = S.hardware?.bomba_pressao_12v_ativa
        ? 'Bomba Hidráulica 12V (Ativa junto às zonas)'
        : 'Bomba Hidráulica 12V (Reservada p/ uso futuro)';
    }
    return `
      <div class="card" style="padding:11px 13px;background:var(--sub);border:1px solid var(--line);margin-bottom:7px;display:flex;align-items:center;justify-content:space-between;gap:8px">
        <div style="min-width:0;flex:1">
          <div class="row" style="gap:6px;flex-wrap:wrap">
            <span class="pill ${rm.reservado ? 'blue' : 'violet'}" style="font-size:11px;padding:2px 8px">
              Relé ${rm.rele} · ${rm.bornera} · GPIO ${rm.gpio}
            </span>
            <span class="pill" style="font-size:10.5px;padding:2px 7px">${rm.sistema === 'SABIA' ? '🦅 S.A.B.I.Á.' : '✨ L.U.Z.I.A.'}</span>
          </div>
          <div class="t13 b" style="margin-top:4px">${rm.icone} ${esc(desc)}</div>
        </div>
        <div>
          ${rm.reservado
            ? `<span class="pill ${ligado ? 'green' : ''}" style="font-size:11px">${ligado ? '🟢 ON' : '🔒 Auto'}</span>`
            : `<button class="btn sm" onclick="abrirModalReleLuzia(${rm.rele})">Configurar →</button>`}
        </div>
      </div>
    `;
  }).join('');

  abrirModal(`
    <h3>🔌 Mapa Físico da Placa de 8 Relés</h3>
    <p class="t13 ink2" style="margin-bottom:12px">
      Identificação exata de cada borne (<b>Relé 1 a Relé 8</b>) para facilitar a ligação dos fios numerados no quadro elétrico:
    </p>
    ${linhas}
    <div class="alert info" style="margin-top:10px">
      <span class="ic">💡</span>
      <div class="t12">
        <b>Dica de Montagem:</b> Os <b>Relés 1 a 4</b> ficam agrupados de um lado da placa para o sistema de irrigação principal (<b>S.A.B.I.Á.</b> + reserva de bomba 12V), e os <b>Relés 5 a 8</b> ficam 100% livres do outro lado para as rotinas do <b>L.U.Z.I.A.</b>!
      </div>
    </div>
    <button class="btn full" style="margin-top:12px" onclick="fecharModal()">Fechar</button>
  `);
}

let _luziaDiasTemp = [0, 1, 2, 3, 4, 5, 6];

function salvarApelidoReleLuzia(releNum, apelidoNovo, iconeNovo) {
  if (S.ui.locked) {
    solicitarDestravamentoComPin(() => salvarApelidoReleLuzia(releNum, apelidoNovo, iconeNovo));
    return;
  }
  migrarHardwareELuzia(S);
  const ch = S.luzia.reles.find((r) => Number(r.rele) === Number(releNum));
  if (!ch) return;
  if (apelidoNovo !== undefined && apelidoNovo !== null) ch.apelido = String(apelidoNovo).trim().slice(0, 28);
  if (iconeNovo) ch.icone = iconeNovo;
  audit('app', `✨ L.U.Z.I.A. · Relé ${releNum} identificado como "${ch.apelido || 'Sem apelido'}"`, 'luzia');
  enviarComando({ acao: 'luzia_sync', luzia: S.luzia });
  salvar();
  render();
  abrirModalReleLuzia(releNum);
  toast(`✅ Relé ${releNum} salvo!`);
}

function alternarDiaLuziaTemp(d, releNum) {
  if (_luziaDiasTemp.includes(d)) {
    if (_luziaDiasTemp.length > 1) _luziaDiasTemp = _luziaDiasTemp.filter((x) => x !== d);
  } else {
    _luziaDiasTemp.push(d);
    _luziaDiasTemp.sort((a, b) => a - b);
  }
  abrirModalReleLuzia(releNum, 'diaria');
}

function adicionarRotinaLuzia(releNum, tipo) {
  if (S.ui.locked) {
    solicitarDestravamentoComPin(() => adicionarRotinaLuzia(releNum, tipo));
    return;
  }
  migrarHardwareELuzia(S);
  const ch = S.luzia.reles.find((r) => Number(r.rele) === Number(releNum));
  if (!ch) return;
  if ((ch.rotinas || []).length >= 8) {
    toast('⚠️ Limite de 8 agendas por relé atingido. Remova uma antiga primeiro.');
    return;
  }

  const abre = document.getElementById('lz-hora-abre')?.value || '18:00';
  const fecha = document.getElementById('lz-hora-fecha')?.value || '05:30';
  let nova;

  if (tipo === 'data') {
    const dataAbre = document.getElementById('lz-data-abre')?.value || hoje();
    const dataFecha = document.getElementById('lz-data-fecha')?.value || dataAbre;
    if (`${dataFecha}T${fecha}` <= `${dataAbre}T${abre}`) {
      toast('⚠️ A data/hora de fechamento deve ser posterior à abertura!');
      return;
    }
    nova = {
      id: 'lz_' + Date.now(),
      ativa: true,
      tipo: 'data',
      dataAbre,
      abre,
      dataFecha,
      fecha,
    };
  } else {
    if (abre === fecha) {
      toast('⚠️ Os horários de abrir e fechar não podem ser idênticos!');
      return;
    }
    const dataInicio = document.getElementById('lz-dt-ini')?.value || '';
    const dataFim = document.getElementById('lz-dt-fim')?.value || '';
    nova = {
      id: 'lz_' + Date.now(),
      ativa: true,
      tipo: 'diaria',
      dias: [..._luziaDiasTemp],
      abre,
      fecha,
      dataInicio: dataInicio || null,
      dataFim: dataFim || null,
    };
  }

  ch.rotinas.push(nova);
  ch.modo = 'auto';
  audit('app', `✨ L.U.Z.I.A. · Nova agenda no Relé ${releNum}${ch.apelido ? ' (' + ch.apelido + ')' : ''}: ${abre} → ${fecha}`, 'luzia');
  enviarComando({ acao: 'luzia_sync', luzia: S.luzia });
  salvar();
  render();
  abrirModalReleLuzia(releNum, tipo);
  toast('✅ Agenda adicionada ao L.U.Z.I.A.!');
}

function removerRotinaLuzia(releNum, rotId) {
  if (S.ui.locked) {
    solicitarDestravamentoComPin(() => removerRotinaLuzia(releNum, rotId));
    return;
  }
  const ch = S.luzia.reles.find((r) => Number(r.rele) === Number(releNum));
  if (!ch) return;
  ch.rotinas = (ch.rotinas || []).filter((x) => x.id !== rotId);
  enviarComando({ acao: 'luzia_sync', luzia: S.luzia });
  salvar();
  render();
  abrirModalReleLuzia(releNum);
  toast('🗑️ Agenda removida!');
}

function alternarRotinaLuziaAtiva(releNum, rotId) {
  if (S.ui.locked) {
    solicitarDestravamentoComPin(() => alternarRotinaLuziaAtiva(releNum, rotId));
    return;
  }
  const ch = S.luzia.reles.find((r) => Number(r.rele) === Number(releNum));
  if (!ch) return;
  const rot = (ch.rotinas || []).find((x) => x.id === rotId);
  if (!rot) return;
  rot.ativa = rot.ativa === false;
  enviarComando({ acao: 'luzia_sync', luzia: S.luzia });
  salvar();
  render();
  abrirModalReleLuzia(releNum);
}

function descreverRotinaLuzia(rot) {
  const diasNomes = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  if (rot.tipo === 'data') {
    return `📅 ${fmtData(rot.dataAbre)} às <b>${esc(rot.abre)}</b> → ${fmtData(rot.dataFecha || rot.dataAbre)} às <b>${esc(rot.fecha)}</b>`;
  }
  const dias = Array.isArray(rot.dias) ? rot.dias : [0, 1, 2, 3, 4, 5, 6];
  const txtDias = dias.length === 7 ? 'Todos os dias' : dias.map((d) => diasNomes[d]).join(', ');
  const virada = C.hhmmToMin(rot.abre) > C.hhmmToMin(rot.fecha) ? ' (vira a noite)' : '';
  const faixaDt = (rot.dataInicio || rot.dataFim)
    ? ` · Período: ${rot.dataInicio ? fmtData(rot.dataInicio) : 'hoje'} até ${rot.dataFim ? fmtData(rot.dataFim) : 'contínuo'}`
    : '';
  return `🔁 <b>${txtDias}</b> · Abre <b>${esc(rot.abre)}</b> → Fecha <b>${esc(rot.fecha)}</b>${virada}${faixaDt}`;
}

function abrirModalReleLuzia(releNum, tipoNova = 'diaria') {
  migrarHardwareELuzia(S);
  const ch = S.luzia.reles.find((r) => Number(r.rele) === Number(releNum));
  if (!ch) return;
  const dis = S.ui.locked ? 'disabled style="opacity:.55"' : '';
  const diasNomes = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

  const sugestoesApelido = [
    { ic: '💡', nome: 'Lâmpada Externa' },
    { ic: '🐄', nome: 'Cocho do Gado' },
    { ic: '🍊', nome: 'Laranjeiras' },
    { ic: '🌿', nome: 'Pés de Capim' },
    { ic: '🔦', nome: 'Refletor Vigia' },
    { ic: '🚿', nome: 'Válvula Auxiliar' },
  ];

  abrirModal(`
    <div class="row between" style="margin-bottom:4px">
      <span class="relay-num-badge">Relé ${ch.rele} · Borne ${ch.bornera} · GPIO ${ch.gpio}</span>
      <span class="pill violet">✨ L.U.Z.I.A.</span>
    </div>
    <h3>${ch.icone || '💡'} Configurar Relé ${ch.rele} ${ch.apelido ? `(${esc(ch.apelido)})` : ''}</h3>
    <p class="t13 mute">
      Ativação puramente por data e horário agendados (zero interferência de clima e zero desconto na cota de água).
    </p>
    ${avisoCadeado()}

    <!-- 1. Apelido do Relé -->
    <div class="field">
      <label>🏷️ Apelido do Relé ${ch.rele} (para identificar os fios facilmente)</label>
      <div class="chips" style="margin-bottom:8px">
        ${sugestoesApelido.map((s) => `
          <button ${dis} class="chip ${ch.apelido === s.nome ? 'sel' : ''}" onclick="salvarApelidoReleLuzia(${ch.rele},'${s.nome}','${s.ic}')">${s.ic} ${s.nome}</button>
        `).join('')}
      </div>
      <div class="row" style="gap:8px">
        <input ${dis} id="lz-input-apelido" type="text" maxlength="28" value="${esc(ch.apelido)}" placeholder="Ex: Lâmpada externa, Laranjeiras, Cocho..." />
        <button ${dis} class="btn primary sm" style="white-space:nowrap" onclick="salvarApelidoReleLuzia(${ch.rele},document.getElementById('lz-input-apelido').value)">Salvar Nome</button>
      </div>
    </div>

    <!-- 2. Lista de Agendas Cadastradas -->
    <div class="field">
      <label>🗓️ Agendas de Abertura e Fechamento (${(ch.rotinas || []).length})</label>
      ${(ch.rotinas || []).length ? `
        <div class="card" style="padding:8px 12px;background:var(--sub)">
          <div class="list t13">
            ${ch.rotinas.map((rot) => `
              <div class="li" style="flex-wrap:wrap">
                <div style="flex:1;min-width:180px;opacity:${rot.ativa === false ? '.5' : '1'}">${descreverRotinaLuzia(rot)}</div>
                <div class="row" style="gap:6px">
                  <button ${dis} class="btn sm" style="padding:4px 8px;font-size:11.5px" onclick="alternarRotinaLuziaAtiva(${ch.rele},'${rot.id}')">
                    ${rot.ativa === false ? '⚪ Off' : '🟢 Ativa'}
                  </button>
                  <button ${dis} class="del-btn undo" onclick="removerRotinaLuzia(${ch.rele},'${rot.id}')">✕ Remover</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : '<div class="card t13 mute" style="padding:12px;background:var(--sub)">Nenhuma rotina agendada ainda neste relé. Adicione abaixo!</div>'}
    </div>

    <!-- 3. Adicionar Nova Rotina -->
    <div class="card" style="margin-top:14px;background:var(--sub);padding:13px 14px;border:1px dashed var(--violet-bd)">
      <div class="t13 b" style="margin-bottom:8px">➕ Adicionar Nova Agenda no Relé ${ch.rele}</div>
      <div class="seg" style="margin-bottom:10px">
        <button class="${tipoNova === 'diaria' ? 'sel' : ''}" onclick="abrirModalReleLuzia(${ch.rele},'diaria')">🔁 Dias da Semana</button>
        <button class="${tipoNova === 'data' ? 'sel' : ''}" onclick="abrirModalReleLuzia(${ch.rele},'data')">📅 Data Específica</button>
      </div>

      ${tipoNova === 'diaria' ? `
        <label class="t12 b mute" style="display:block;margin-bottom:5px">Dias em que o relé deve abrir:</label>
        <div class="chips" style="margin-bottom:10px">
          ${diasNomes.map((nm, idx) => `
            <button ${dis} class="chip ${_luziaDiasTemp.includes(idx) ? 'sel' : ''}" style="padding:5px 9px;font-size:12px" onclick="alternarDiaLuziaTemp(${idx},${ch.rele})">${nm}</button>
          `).join('')}
          <button ${dis} class="chip" style="padding:5px 9px;font-size:12px" onclick="_luziaDiasTemp=[0,1,2,3,4,5,6];abrirModalReleLuzia(${ch.rele},'diaria')">Todos</button>
        </div>
        <div class="shifts-grid">
          <div>
            <label class="t12 b">🟢 Horário de Abrir (Ligar)</label>
            <input ${dis} id="lz-hora-abre" type="time" value="18:00" />
          </div>
          <div>
            <label class="t12 b">⚪ Horário de Fechar (Desligar)</label>
            <input ${dis} id="lz-hora-fecha" type="time" value="05:30" />
          </div>
        </div>
        <div class="shifts-grid" style="margin-top:8px">
          <div>
            <label class="t12 mute">Validade inicial (opcional)</label>
            <input ${dis} id="lz-dt-ini" type="date" />
          </div>
          <div>
            <label class="t12 mute">Validade final (opcional)</label>
            <input ${dis} id="lz-dt-fim" type="date" />
          </div>
        </div>
      ` : `
        <div class="shifts-grid">
          <div>
            <label class="t12 b">🟢 Data de Abertura</label>
            <input ${dis} id="lz-data-abre" type="date" value="${hoje()}" />
          </div>
          <div>
            <label class="t12 b">🟢 Hora de Abrir</label>
            <input ${dis} id="lz-hora-abre" type="time" value="08:00" />
          </div>
        </div>
        <div class="shifts-grid" style="margin-top:8px">
          <div>
            <label class="t12 b">⚪ Data de Fechamento</label>
            <input ${dis} id="lz-data-fecha" type="date" value="${hoje()}" />
          </div>
          <div>
            <label class="t12 b">⚪ Hora de Fechar</label>
            <input ${dis} id="lz-hora-fecha" type="time" value="09:00" />
          </div>
        </div>
      `}

      <button ${dis} class="btn primary full" style="margin-top:12px" onclick="adicionarRotinaLuzia(${ch.rele},'${tipoNova}')">
        ➕ Salvar Agenda no Relé ${ch.rele}
      </button>
    </div>

    <button class="btn full" style="margin-top:12px" onclick="fecharModal()">Fechar</button>
  `);
}

/* ============================================================================
 * 11. ASSISTENTES GUIADOS DE CALIBRAÇÃO (VAZÃO SF1 & ULTRASSÔNICO DA CAIXA)
 * ========================================================================== */
function abrirModalCalibracao(aba = 'vazao') {
  migrarHardwareELuzia(S);
  const dis = S.ui.locked ? 'disabled style="opacity:.55"' : '';
  const espOnline = !!(S.device?.online && (Date.now() - (S.device?.lastSeen || 0) < 35000));
  const tel = S.device?.telemetry || {};
  const pplAtual = tel.sf1_ppl || S.hardware.vazao_cal.pulsos_por_litro || 450.0;
  const calFlowAtiva = !!tel.cal_flow_active;
  const pulsosLidos = tel.cal_flow_pulses || 0;
  const segLidos = tel.cal_flow_sec || 0;

  const ultraCfg = S.hardware.ultrassonico;
  const learnAtivo = typeof tel.ultra_learn === 'boolean' ? tel.ultra_learn : !!ultraCfg.modo_aprendizado_fundo;
  const distAtual = (espOnline && tel.ultra_ok && typeof tel.ultra_cm === 'number') ? tel.ultra_cm : ultraCfg.ultima_dist_cm;
  const topoCm = tel.ultra_top_cm || ultraCfg.dist_topo_cheia_cm || 25;
  const fundoCm = tel.ultra_bot_cm || ultraCfg.dist_fundo_vazia_cm || 170;

  window._iniciarCalVazaoApp = function() {
    if (S.ui.locked) { solicitarDestravamentoComPin(() => window._iniciarCalVazaoApp()); return; }
    const abrirMestre = document.getElementById('chk-cal-mestre')?.checked !== false;
    enviarComando({ acao: 'calibrar_vazao_iniciar', abrir_mestre: abrirMestre });
    toast('🚰 Contagem iniciada! Abra o registro manual para encher o balde/garrafa.');
    setTimeout(() => abrirModalCalibracao('vazao'), 700);
  };

  window._salvarCalVazaoApp = function() {
    if (S.ui.locked) { solicitarDestravamentoComPin(() => window._salvarCalVazaoApp()); return; }
    const litros = parseFloat(document.getElementById('inp-cal-litros')?.value || '0');
    if (!litros || litros < 0.25) {
      toast('⚠️ Informe quantos litros reais encheram o recipiente!');
      return;
    }
    const telAgora = S.device?.telemetry || {};
    const pulsosAgora = telAgora.cal_flow_pulses || 0;
    const segAgora = telAgora.cal_flow_sec || 0;
    if (pulsosAgora >= 15) {
      const res = C.calcularCalibracaoVazao(pulsosAgora, litros, segAgora);
      if (!res.ok) { toast('⚠️ ' + res.erro); return; }
      S.hardware.vazao_cal.pulsos_por_litro = res.pulsosPorLitro;
      S.hardware.vazao_cal.ultima_calibracao = hoje();
      S.hardware.vazao_cal.volume_referencia_L = litros;
      audit('app', `🎯 Sensor SF1 calibrado: ${res.pulsosPorLitro} pulsos/L (${litros} L aferidos)`, 'config');
    }
    enviarComando({ acao: 'calibrar_vazao_salvar', litros_reais: litros });
    salvar();
    toast('✅ Fator de vazão real salvo na memória do ESP32!');
    setTimeout(() => abrirModalCalibracao('vazao'), 800);
  };

  window._alternarAprendizadoFundo = function() {
    if (S.ui.locked) { solicitarDestravamentoComPin(() => window._alternarAprendizadoFundo()); return; }
    const novo = !learnAtivo;
    S.hardware.ultrassonico.modo_aprendizado_fundo = novo;
    audit('app', novo ? '🎯 Ativou calibração passiva do fundo da caixa' : '🔒 Travou calibração do fundo da caixa (protegido contra tampa aberta)', 'config');
    enviarComando({ acao: 'ultrassonico_config', learn: novo });
    salvar();
    render();
    abrirModalCalibracao('ultrassonico');
    toast(novo ? '🎯 Aferição passiva do fundo ATIVADA!' : '🔒 Calibração TRAVADA com segurança!');
  };

  window._salvarMedidasUltraManuais = function() {
    if (S.ui.locked) { solicitarDestravamentoComPin(() => window._salvarMedidasUltraManuais()); return; }
    const t = parseFloat(document.getElementById('inp-ul-topo')?.value || '25');
    const b = parseFloat(document.getElementById('inp-ul-fundo')?.value || '170');
    if (t < 18 || b <= t + 15) {
      toast('⚠️ O nível cheia deve ser ≥ 18 cm (zona morta do sensor) e o fundo pelo menos 15 cm maior!');
      return;
    }
    S.hardware.ultrassonico.dist_topo_cheia_cm = t;
    S.hardware.ultrassonico.dist_fundo_vazia_cm = b;
    enviarComando({ acao: 'ultrassonico_config', top_cm: t, bot_cm: b });
    salvar();
    render();
    abrirModalCalibracao('ultrassonico');
    toast('✅ Limites do sensor ultrassônico salvos!');
  };

  abrirModal(`
    <div class="row between" style="margin-bottom:6px">
      <h3>🎯 Assistentes de Calibração</h3>
      <span id="cal-modal-esp-pill" class="pill ${espOnline ? 'green' : 'amber'}">${espOnline ? '🟢 ESP32 Online' : '🟠 ESP32 Offline'}</span>
    </div>
    ${avisoCadeado()}

    <div class="seg" style="margin:10px 0 14px">
      <button class="${aba === 'vazao' ? 'sel' : ''}" onclick="abrirModalCalibracao('vazao')">🚰 Sensor de Vazão (Balde/Tê)</button>
      <button class="${aba === 'ultrassonico' ? 'sel' : ''}" onclick="abrirModalCalibracao('ultrassonico')">🪣 Caixa d'Água (Ultrassônico)</button>
    </div>

    ${aba === 'vazao' ? `
      <div class="card" style="background:var(--sub);padding:14px">
        <div class="t14 b">🚰 Aferição Prática pelo Tê + Registro Manual (Zero Cronômetro!)</div>
        <p class="t13 ink2" style="margin-top:4px;line-height:1.45">
          Você não precisa cronometrar nada: o próprio ESP32 conta cada giro interno do sensor e mede os milissegundos automaticamente!
        </p>
        <ol class="t13 ink2" style="margin:8px 0 10px;padding-left:18px;line-height:1.5">
          <li>Encoste um recipiente de volume conhecido (ex: <b>Garrafa PET de 2 L</b> ou <b>Balde de 10 L</b>) na saída manual após o sensor.</li>
          <li>Toque em <b>Iniciar Contagem</b> abaixo e abra o registro manual até encher até a boca.</li>
          <li>Feche o registro manual e toque no volume enchido para gravar!</li>
        </ol>

        <label class="row" style="gap:8px;font-size:12.5px;margin-bottom:10px;cursor:pointer">
          <input ${dis} type="checkbox" id="chk-cal-mestre" checked style="width:18px;height:18px" />
          <span>Abrir Válvula Mestre (Relé 1) durante o teste (mantém Zonas 1 e 2 fechadas)</span>
        </label>

        <div class="oled-screen" style="margin-bottom:10px">
          <div class="oled-head">
            <span>CONTADOR DO SENSOR SF1 (GPIO 21)</span>
            <span id="cal-modal-flow-st">${calFlowAtiva ? '🟢 MEDINDO' : 'PARADO'}</span>
          </div>
          <div id="cal-modal-flow-main" style="font-size:15px;color:#FFF;font-weight:800">
            Pulsos contados: ${pulsosLidos} · (~${(pulsosLidos / Math.max(1, pplAtual)).toFixed(2)} L)
          </div>
          <div id="cal-modal-flow-sub">Tempo de fluxo: ${Number(segLidos).toFixed(1)} s | Fator atual salvo: ${Number(pplAtual).toFixed(1)} pulsos/L</div>
          <div id="cal-modal-flow-diag" style="font-size:11.5px;color:#A7F3D0;margin-top:2px">
            GPIO 21 agora: ${typeof tel.sf1_pin_high === 'boolean' ? (tel.sf1_pin_high ? '🟢 HIGH (~3,3V livre)' : '🔴 LOW (0V / GND)') : '--'} · Total (boot): ${tel.sf1_total_pulses || 0} pulsos
          </div>
        </div>

        <div style="display:grid;grid-template-columns:1fr auto;gap:8px;margin-bottom:12px">
          <button ${dis} class="btn blue" onclick="window._iniciarCalVazaoApp()">▶️ 1. Iniciar Contagem de Pulsos</button>
          <button ${dis} class="btn danger" onclick="enviarComando({acao:'calibrar_vazao_cancelar'});setTimeout(()=>abrirModalCalibracao('vazao'),500)">✕ Parar</button>
        </div>

        <div class="field">
          <label>2. Qual recipiente você encheu?</label>
          <div class="chips" style="margin-bottom:8px">
            ${[
              { v: 2, lbl: '🍾 Garrafa PET 2 L' },
              { v: 5, lbl: '🪣 Galão 5 L' },
              { v: 10, lbl: '🪣 Balde 10 L' },
              { v: 20, lbl: '🪣 Balde 20 L' },
            ].map((b) => `<button ${dis} class="chip" onclick="document.getElementById('inp-cal-litros').value='${b.v}'">${b.lbl}</button>`).join('')}
          </div>
          <div class="row" style="gap:8px">
            <input ${dis} id="inp-cal-litros" type="number" step="0.1" min="0.5" max="200" value="5" placeholder="Litros reais (ex: 5)" />
            <button ${dis} class="btn primary" style="white-space:nowrap" onclick="window._salvarCalVazaoApp()">✅ 3. Salvar Real</button>
          </div>
        </div>

        <!-- Sessão Opcional de Prova Real ("Tirar a Teima" disparando X litros exatos na Válvula Mestre) -->
        <details style="margin-top:14px;padding-top:12px;border-top:1px dashed var(--line)">
          <summary class="t13 b" style="color:var(--blue)">🔬 Teste Opcional de Prova Real (Disparar Volume Exato)</summary>
          <p class="t12 mute" style="margin-top:6px;line-height:1.45">
            Quer tirar a prova real da calibração? Deixe o registro manual do Tê aberto apontando para uma garrafa ou balde vazio, escolha quantos litros quer despejar e o ESP32 abrirá a <b>Válvula Mestre (Relé 1)</b> e a fechará sozinho no pulso exato!
          </p>
          <div class="oled-screen" style="margin:8px 0">
            <div class="oled-head">
              <span>PROVA REAL AUTOMÁTICA (RELÉ 1)</span>
              <span id="cal-modal-prova-st">${tel.test_flow_active ? '💧 ENCHENDO...' : (tel.test_flow_done ? '✅ CONCLUÍDO' : 'PRONTO')}</span>
            </div>
            <div id="cal-modal-prova-main" style="color:#FFF;font-weight:800">
              Entregue no teste: ${((tel.test_flow_pulses || 0) / Math.max(1, pplAtual)).toFixed(2)} L / ${(tel.test_flow_target_L || 0).toFixed(2)} L
            </div>
            <div id="cal-modal-prova-sub">Pulsos cortados via hardware: ${tel.test_flow_pulses || 0} pulsos</div>
          </div>
          <div class="chips" style="margin-bottom:8px">
            ${[1, 2, 5, 10].map((v) => `<button ${dis} class="chip" onclick="document.getElementById('inp-prova-litros').value='${v}'">${v} L${v === 2 ? ' (PET)' : ''}</button>`).join('')}
          </div>
          <div class="row" style="gap:8px">
            <input ${dis} id="inp-prova-litros" type="number" step="0.5" min="0.5" max="50" value="2" placeholder="Litros (ex: 2)" />
            <button ${dis} class="btn blue" style="white-space:nowrap" onclick="if(S.ui.locked){solicitarDestravamentoComPin(()=>this.click());return;} const l=parseFloat(document.getElementById('inp-prova-litros').value||'2'); enviarComando({acao:'teste_vazao_disparar',litros_alvo:l}); toast('💧 Disparando '+l+' L exatos na Válvula Mestre!')">▶️ Disparar</button>
            <button ${dis} class="btn danger" onclick="enviarComando({acao:'teste_vazao_cancelar'});toast('🛑 Teste interrompido!')">🛑</button>
          </div>
        </details>
      </div>
    ` : `
      <div class="card" style="background:var(--sub);padding:14px">
        <div class="row between" style="align-items:flex-start;gap:10px">
          <div style="flex:1">
            <div class="t14 b">🪣 Calibração Passiva Automática do Fundo da Caixa</div>
            <p class="t12 mute" style="margin-top:3px;line-height:1.45">
              Zero contas de diâmetro ou trena! Com este modo <b>Ligado</b>, sempre que a água baixar até uma nova profundidade estável (6 leituras seguidas firmes), o ESP32 atualiza sozinho o fundo real. <b>Após a caixa secar uma vez, desligue/trave</b> para que abrir a tampa da caixa nunca bagunce a medida!
            </p>
          </div>
        </div>

        <!-- Chave Principal Liga / Desliga da Calibração Passiva -->
        <div class="card" style="margin-top:12px;padding:12px 14px;background:${learnAtivo ? 'var(--amber-bg)' : 'var(--green-bg)'};border:1px solid ${learnAtivo ? 'var(--amber-bd)' : 'var(--green-bd)'}">
          <div class="row between">
            <div>
              <div class="t13 b" style="color:${learnAtivo ? 'var(--amber)' : 'var(--green)'}">
                ${learnAtivo ? '🎯 Aprendizado do Fundo: LIGADO (Aferindo)' : '🔒 Fundo da Caixa: TRAVADO (Protegido)'}
              </div>
              <div class="t12 ink2" style="margin-top:2px">
                ${learnAtivo
                  ? 'Não abra a tampa da caixa enquanto estiver aferindo o fundo.'
                  : 'Seguro contra abertura humana da tampa (filtro anti-salto ativo!).'}
              </div>
            </div>
            <button ${dis} class="btn sm ${learnAtivo ? 'primary' : ''}" style="background:var(--card)" onclick="window._alternarAprendizadoFundo()">
              ${learnAtivo ? '🔒 Travar Agora' : '🎯 Ligar Aferição'}
            </button>
          </div>
        </div>

        <!-- Leitura ao Vivo do Sensor Ultrassônico -->
        <div class="oled-screen" style="margin-top:10px">
          <div class="oled-head">
            <span>ULTRASSÔNICO À PROVA D'ÁGUA (TRIG 32 / ECHO 33)</span>
            <span id="cal-modal-ul-st">${tel.ultra_ok ? '🟢 ECO OK' : 'AGUARDANDO'}</span>
          </div>
          <div id="cal-modal-ul-dist" style="color:#FFF;font-weight:800">
            Distância até a água agora: ${distAtual ? `${Number(distAtual).toFixed(1)} cm` : '-- cm'}
            ${tel.ultra_lid ? ' ⚠️ [TAMPA ABERTA IGNORADA]' : ''}
          </div>
          <div id="cal-modal-ul-lim">Topo 100% cheia: ${Number(topoCm).toFixed(1)} cm | Fundo 0% seca: ${Number(fundoCm).toFixed(1)} cm</div>
          <div id="cal-modal-ul-vol">Lâmina útil total: ${Math.max(15, fundoCm - topoCm).toFixed(1)} cm → Volume estimado: ${fmtL(S.tank.level_L)}</div>
        </div>

        <!-- Atalhos de 1 Toque (Sem Usar o Cérebro!) -->
        <div class="field">
          <label>⚡ Atalhos Rápidos de 1 Toque (Opcional):</label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <button ${dis} class="btn primary sm" onclick="enviarComando({acao:'ultrassonico_marcar_cheia'});toast('🪣 Topo 100% cheia capturado do sensor!');setTimeout(()=>abrirModalCalibracao('ultrassonico'),700)">
              🪣 A Caixa Está Cheia Agora
            </button>
            <button ${dis} class="btn sm" onclick="enviarComando({acao:'ultrassonico_marcar_vazia'});S.hardware.ultrassonico.modo_aprendizado_fundo=false;salvar();toast('🏜️ Fundo salvo e calibração travada!');setTimeout(()=>abrirModalCalibracao('ultrassonico'),700)">
              🏜️ Secou Agora (Salvar & Travar)
            </button>
          </div>
        </div>

        <details style="margin-top:12px">
          <summary class="t12 mute b">⚙️ Ajuste manual avançado em centímetros (caixa ${fmtL(S.tank.capacity || 1000)})</summary>
          <div class="alert info" style="margin-top:8px">
            <span class="ic">📏</span>
            <div class="t12">
              <b>Nota física do sensor à prova d'água (JSN-SR04T):</b> Mantenha a sonda na tampa a pelo menos <b>22–25 cm</b> acima do nível máximo da boia mecânica (zona morta acústica). Caixas de 1.000 L costumam ter cerca de <b>65 a 80 cm</b> de lâmina útil de água.
            </div>
          </div>
          <div class="shifts-grid" style="margin-top:8px">
            <div>
              <label class="t12 b">Distância Cheia 100% (cm)</label>
              <input ${dis} id="inp-ul-topo" type="number" min="18" max="150" step="1" value="${Math.round(topoCm)}" />
            </div>
            <div>
              <label class="t12 b">Distância Fundo 0% (cm)</label>
              <input ${dis} id="inp-ul-fundo" type="number" min="50" max="380" step="1" value="${Math.round(fundoCm)}" />
            </div>
          </div>
          <button ${dis} class="btn full sm" style="margin-top:8px" onclick="window._salvarMedidasUltraManuais()">💾 Salvar Distâncias Manuais</button>
        </details>
      </div>
    `}

    <button class="btn full" style="margin-top:12px" onclick="fecharModal()">Fechar</button>
  `);
}

window.atualizarModalCalibracaoAoVivo = function() {
  const pill = document.getElementById('cal-modal-esp-pill');
  if (!pill) return;
  const espOnline = !!(S.device?.online && (Date.now() - (S.device?.lastSeen || 0) < 35000));
  const tel = S.device?.telemetry || {};
  pill.className = `pill ${espOnline ? 'green' : 'amber'}`;
  pill.textContent = espOnline ? '🟢 ESP32 Online' : '🟠 ESP32 Offline';

  const pplAtual = Number(tel.sf1_ppl || S.hardware?.vazao_cal?.pulsos_por_litro || 450.0);
  const flowMain = document.getElementById('cal-modal-flow-main');
  if (flowMain) {
    const pulsos = tel.cal_flow_pulses || 0;
    const seg = Number(tel.cal_flow_sec || 0);
    const stEl = document.getElementById('cal-modal-flow-st');
    const subEl = document.getElementById('cal-modal-flow-sub');
    const diagEl = document.getElementById('cal-modal-flow-diag');
    if (stEl) stEl.textContent = tel.cal_flow_active ? '🟢 MEDINDO' : 'PARADO';
    flowMain.textContent = `Pulsos contados: ${pulsos} · (~${(pulsos / Math.max(1, pplAtual)).toFixed(2)} L)`;
    if (subEl) subEl.textContent = `Tempo de fluxo: ${seg.toFixed(1)} s | Fator atual salvo: ${pplAtual.toFixed(1)} pulsos/L`;
    if (diagEl) {
      const pinTxt = typeof tel.sf1_pin_high === 'boolean'
        ? (tel.sf1_pin_high ? '🟢 HIGH (~3,3V livre)' : '🔴 LOW (0V / GND)')
        : '--';
      diagEl.textContent = `GPIO 21 agora: ${pinTxt} · Total (boot): ${tel.sf1_total_pulses || 0} pulsos`;
    }
    const pSt = document.getElementById('cal-modal-prova-st');
    const pMain = document.getElementById('cal-modal-prova-main');
    const pSub = document.getElementById('cal-modal-prova-sub');
    if (pSt) pSt.textContent = tel.test_flow_active ? '💧 ENCHENDO...' : (tel.test_flow_done ? '✅ CONCLUÍDO' : 'PRONTO');
    if (pMain) pMain.textContent = `Entregue no teste: ${((tel.test_flow_pulses || 0) / Math.max(1, pplAtual)).toFixed(2)} L / ${Number(tel.test_flow_target_L || 0).toFixed(2)} L`;
    if (pSub) pSub.textContent = `Pulsos cortados via hardware: ${tel.test_flow_pulses || 0} pulsos`;
  }

  const ulDist = document.getElementById('cal-modal-ul-dist');
  if (ulDist) {
    const ultraCfg = S.hardware?.ultrassonico || {};
    const distAtual = (espOnline && tel.ultra_ok && typeof tel.ultra_cm === 'number') ? tel.ultra_cm : ultraCfg.ultima_dist_cm;
    const topoCm = Number(tel.ultra_top_cm || ultraCfg.dist_topo_cheia_cm || 25);
    const fundoCm = Number(tel.ultra_bot_cm || ultraCfg.dist_fundo_vazia_cm || 170);
    const ulSt = document.getElementById('cal-modal-ul-st');
    const ulLim = document.getElementById('cal-modal-ul-lim');
    const ulVol = document.getElementById('cal-modal-ul-vol');
    if (ulSt) ulSt.textContent = tel.ultra_ok ? '🟢 ECO OK' : 'AGUARDANDO';
    ulDist.textContent = `Distância até a água agora: ${distAtual ? `${Number(distAtual).toFixed(1)} cm` : '-- cm'}${tel.ultra_lid ? ' ⚠️ [TAMPA ABERTA IGNORADA]' : ''}`;
    if (ulLim) ulLim.textContent = `Topo 100% cheia: ${topoCm.toFixed(1)} cm | Fundo 0% seca: ${fundoCm.toFixed(1)} cm`;
    if (ulVol) ulVol.textContent = `Lâmina útil total: ${Math.max(15, fundoCm - topoCm).toFixed(1)} cm → Volume estimado: ${fmtL(S.tank.level_L)}`;
  }
};

/* ============================================================================
 * 12. REDE LOCAL / TAG NFC (SEM INTERNET) & ATUALIZAÇÃO REMOTA OTA
 * ========================================================================== */
function abrirModalNfcRede() {
  migrarHardwareELuzia(S);
  const dis = S.ui.locked ? 'disabled style="opacity:.55"' : '';
  const tel = S.device?.telemetry || {};
  const ipAtual = (tel.ip && tel.ip !== '0.0.0.0') ? tel.ip : (S.hardware.rede_local.ip_estatico || '');
  const urlNfcRecomendada = ipAtual ? `http://${ipAtual}/` : `http://${S.hardware.rede_local.mdns_host || 'irriga'}.local/`;

  window._salvarRedeLocalNfc = function(usarManual) {
    if (S.ui.locked) { solicitarDestravamentoComPin(() => window._salvarRedeLocalNfc(usarManual)); return; }
    const ssid = document.getElementById('nfc-ssid')?.value.trim() || '';
    const pass = document.getElementById('nfc-pass')?.value || '';
    const ipFixo = usarManual ? (document.getElementById('nfc-ip-fixo')?.value.trim() || '') : '';
    const gw = usarManual ? (document.getElementById('nfc-gw')?.value.trim() || '') : '';

    S.hardware.rede_local.ip_estatico = ipFixo;
    S.hardware.rede_local.gateway = gw;
    if (ipFixo) S.device.url = `http://${ipFixo}`;

    if (ssid) {
      enviarComando({ acao: 'config_wifi', ssid, pass, static_ip: ipFixo, gateway: gw });
      toast(ipFixo ? `📡 Wi-Fi "${ssid}" com IP fixo ${ipFixo} enviado!` : `📡 Wi-Fi "${ssid}" (DHCP automático) enviado ao ESP32!`);
    } else {
      salvar();
      toast('💾 Endereço local salvo no aplicativo!');
    }
    abrirModalNfcRede();
  };

  window._autoFixarIpNfc = function() {
    if (S.ui.locked) { solicitarDestravamentoComPin(() => window._autoFixarIpNfc()); return; }
    enviarComando({ acao: 'auto_fixar_ip' });
    toast('✨ ESP32 buscando IP livre na faixa do roteador via ARP...');
  };

  window._voltarDhcpNfc = function() {
    if (S.ui.locked) { solicitarDestravamentoComPin(() => window._voltarDhcpNfc()); return; }
    S.hardware.rede_local.ip_estatico = '';
    S.hardware.rede_local.gateway = '';
    enviarComando({ acao: 'usar_dhcp' });
    toast('🔄 DHCP automático solicitado ao ESP32!');
  };

  const modoIpTxt = tel.ip_mode === 'static'
    ? `IP Fixo (${esc(tel.static_ip || ipAtual)})`
    : `DHCP Automático (${esc(ipAtual || 'aguardando')})`;

  abrirModal(`
    <h3>📲 Acesso Presencial via Tag NFC (Zero Internet)</h3>
    <p class="t13 ink2">
      O próprio ESP32 hospeda o <b>Console Presencial Completo</b> na memória interna dele! Assim, ao encostar o celular na Tag NFC colada no quadro elétrico, a tela abre direto pelo Wi-Fi local em menos de 1 segundo — <b>mesmo que a internet do sítio tenha caído</b>.
    </p>
    ${avisoCadeado()}

    <div class="card" style="margin-top:12px;background:var(--blue-bg);border:1px solid var(--blue-bd);padding:13px 14px">
      <div class="t12 b" style="color:var(--blue);text-transform:uppercase">🔗 Link Oficial para Gravar na Tag NFC</div>
      <div class="row between" style="margin-top:6px">
        <code style="font-size:15px;font-weight:800;color:var(--blue)">${esc(urlNfcRecomendada)}</code>
        <button class="btn blue sm" onclick="navigator.clipboard?.writeText('${esc(urlNfcRecomendada)}');toast('📋 Link copiado para gravar na Tag NFC!')">📋 Copiar Link</button>
      </div>
      <div class="t12 ink2" style="margin-top:6px">
        • Modo atual: <b>${modoIpTxt}</b>${tel.gw ? ` · Roteador: <code>${esc(tel.gw)}</code>` : ''}<br/>
        • Também responde via mDNS em <b>http://irriga.local/</b> (iPhone/PC/Android 12+).<br/>
        • Resgate físico: segure o botão <b>BOOT</b> na placa ESP32 por <b>5s</b> para reabrir o Wi-Fi <b>Irriga.ai-Local</b> (<code>http://192.168.4.1/</code>).
      </div>
    </div>

    <div class="card" style="margin-top:12px;background:var(--sub);padding:13px 14px">
      <div class="t13 b" style="margin-bottom:6px">✨ Fixação Automática de IP Seguro (Recomendado)</div>
      <p class="t12 ink2" style="margin-bottom:10px">
        O ESP32 detecta automaticamente a faixa do seu roteador (ex: <code>192.168.0.x</code> ou <code>192.168.1.x</code>), verifica via <b>ARP</b> um IP livre fora da faixa DHCP e fixa sem risco de conflito ou erro de digitação!
      </p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <button ${dis} class="btn blue" onclick="window._autoFixarIpNfc()">✨ Fixar IP Seguro Agora</button>
        <button ${dis} class="btn" onclick="window._voltarDhcpNfc()">🔄 Voltar p/ DHCP</button>
      </div>
    </div>

    <div class="card" style="margin-top:12px;background:var(--sub);padding:13px 14px">
      <div class="t13 b" style="margin-bottom:6px">📶 Trocar Wi-Fi do Sítio no ESP32</div>
      <div class="field" style="margin-top:6px">
        <label>Nome do Wi-Fi do Sítio (SSID)</label>
        <input ${dis} id="nfc-ssid" type="text" value="${esc(tel.wifi_ssid || '')}" placeholder="Ex: WiFi_Fazenda" />
      </div>
      <div class="field">
        <label>Senha do Wi-Fi</label>
        <input ${dis} id="nfc-pass" type="password" placeholder="Digite para configurar/alterar" />
      </div>
      <button ${dis} class="btn primary full" style="margin-top:10px" onclick="window._salvarRedeLocalNfc(false)">
        💾 Conectar Wi-Fi (IP Automático / DHCP)
      </button>

      <details style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--line)">
        <summary class="t12 b ink2" style="cursor:pointer">⚙️ Avançado: Definir IP Fixo Manualmente</summary>
        <p class="t12 ink2" style="margin:6px 0">Se um IP manual ficar fora da faixa do roteador, o ESP32 detecta via ARP e volta sozinho para DHCP após ~17s.</p>
        <div class="shifts-grid">
          <div class="field">
            <label>IP Estático Manual</label>
            <input ${dis} id="nfc-ip-fixo" type="text" value="${esc(S.hardware.rede_local.ip_estatico || '')}" placeholder="Vazio = DHCP automático" />
          </div>
          <div class="field">
            <label>Gateway do Roteador</label>
            <input ${dis} id="nfc-gw" type="text" value="${esc(tel.gw || S.hardware.rede_local.gateway || '')}" placeholder="Ex: 192.168.0.1" />
          </div>
        </div>
        <button ${dis} class="btn full" style="margin-top:8px" onclick="window._salvarRedeLocalNfc(true)">
          Salvar Wi-Fi com IP Manual
        </button>
      </details>
    </div>

    <div class="alert good" style="margin-top:10px">
      <span class="ic">🏷️</span>
      <div class="t12">
        <b>Como gravar a Tag NFC em 30 segundos:</b> Baixe o app gratuito <b>NFC Tools</b> (iPhone ou Android) → aba <b>Escrever</b> → <b>Adicionar registro</b> → <b>URL / URI</b> → cole <code>${esc(urlNfcRecomendada)}</code> e encoste na etiqueta NFC!
      </div>
    </div>

    <button class="btn full" style="margin-top:12px" onclick="fecharModal()">Fechar</button>
  `);
}

function abrirModalOta() {
  const espOnline = !!(S.device?.online && (Date.now() - (S.device?.lastSeen || 0) < 35000));
  const tel = S.device?.telemetry || {};
  const verHw = tel.v || S.hardware?.ota?.versao_atual || (typeof APP_VERSION === 'string' ? APP_VERSION : '2.0.4');
  const localBase = typeof obterUrlBaseLocalEsp32 === 'function' ? obterUrlBaseLocalEsp32() : '';

  window._dispararOtaRemoto = function() {
    const url = document.getElementById('ota-remoto-url')?.value.trim() || '';
    const pin = document.getElementById('ota-remoto-pin')?.value.trim() || '';
    if (!url.startsWith('https://') && !url.startsWith('http://')) {
      toast('⚠️ Cole uma URL válida do arquivo firmware.bin (ex: GitHub Releases)!');
      return;
    }
    if (!C.verificarPin(pin, S.security?.pinHash || C.DEFAULT_PIN_HASH)) {
      toast('❌ PIN incorreto! A atualização remota exige confirmação do PIN.');
      return;
    }
    S.hardware.ota.manifest_url = url;
    S.hardware.ota.ultimo_update = hoje();
    audit('app', `🚀 Disparou atualização remota OTA no ESP32 (${url})`, 'config');
    enviarComando({
      acao: 'ota_remoto',
      url,
      auth_hash: C.hashPin(pin),
    });
    fecharModal();
    toast('🚀 Comando OTA enviado! O ESP32 fechará as válvulas, baixará o firmware e reiniciará em ~30s.');
  };

  window._enviarArquivoOtaLocal = async function() {
    const f = document.getElementById('ota-local-bin')?.files?.[0];
    const targetUrl = (document.getElementById('ota-local-ip')?.value.trim() || localBase || '').replace(/\/$/, '');
    if (!f) { toast('⚠️ Selecione o arquivo firmware.bin compilado!'); return; }
    if (!targetUrl) { toast('⚠️ Informe o endereço local do ESP32 (ex: http://192.168.1.150)!'); return; }
    toast('⏳ Enviando firmware.bin diretamente ao ESP32 pela rede local...');
    const fd = new FormData();
    fd.append('update', f);
    try {
      const r = await fetch(targetUrl + '/api/ota', { method: 'POST', body: fd });
      const txt = await r.text();
      toast('✅ ' + txt + ' Aguarde o ESP32 reiniciar.');
      fecharModal();
    } catch (e) {
      toast('ℹ️ Upload finalizado ou bloqueado por HTTPS (use http://' + targetUrl.replace(/^https?:\/\//, '') + '/ direto no navegador).');
    }
  };

  abrirModal(`
    <div class="row between" style="margin-bottom:6px">
      <h3>🚀 Atualização Over-The-Air (OTA)</h3>
      <span class="pill ${espOnline ? 'green' : 'amber'}">ESP32 v${esc(verHw)}</span>
    </div>
    <p class="t13 ink2">
      Atualize o software do ESP32 <b>de outra cidade pela internet</b> ou localmente no sítio, sem precisar abrir o quadro elétrico nem conectar cabo USB.
    </p>

    <div class="alert good" style="margin-top:10px">
      <span class="ic">🛡️</span>
      <div class="t12">
        <b>Segurança Dual-Partition (Anti-Brick):</b> Antes de atualizar, o S.A.B.I.Á. fecha todas as válvulas. O novo firmware é gravado na partição secundária (<code>app1</code>): se a internet do sítio oscilar no meio do download, a versão atual (<code>app0</code>) continua rodando intacta!
      </div>
    </div>

    <!-- Opção 1: OTA Remoto (De Outra Cidade via HTTPS / GitHub Releases) -->
    <div class="card" style="margin-top:12px;background:var(--sub);padding:14px">
      <div class="t13 b">☁️ 1. Atualizar à Distância (Outra Cidade via Nuvem)</div>
      <p class="t12 mute" style="margin-top:3px">
        Basta subir o código no GitHub (a GitHub Action gera o <code>firmware.bin</code> automaticamente) ou hospedar o <code>.bin</code> em qualquer link HTTPS direto e colar abaixo:
      </p>
      <div class="field">
        <label>URL HTTPS do arquivo <code>firmware.bin</code></label>
        <input id="ota-remoto-url" type="url" value="${esc(S.hardware?.ota?.manifest_url || '')}" placeholder="https://raw.githubusercontent.com/.../ota-updates/v2.0.4/firmware-v2.0.4.bin" />
      </div>
      <div class="field">
        <label>Confirme seu PIN de 4 dígitos para autorizar a gravação</label>
        <input id="ota-remoto-pin" type="password" maxlength="4" inputmode="numeric" placeholder="••••" style="max-width:160px;letter-spacing:6px;text-align:center" />
      </div>
      <button class="btn blue full" style="margin-top:10px" onclick="window._dispararOtaRemoto()">
        🚀 Disparar Atualização Remota no ESP32
      </button>
    </div>

    <!-- Opção 2: OTA Local (Presencial via Wi-Fi / Tag NFC sem Internet) -->
    <details class="card" style="margin-top:10px;background:var(--sub);padding:12px 14px">
      <summary class="t13 b">📶 2. Atualizar Presencialmente sem Internet (Upload .bin Local)</summary>
      <div class="field" style="margin-top:10px">
        <label>Endereço Local do ESP32</label>
        <input id="ota-local-ip" type="text" value="${esc(localBase || (tel.ip ? 'http://' + tel.ip : 'http://irriga.local'))}" />
      </div>
      <div class="field">
        <label>Arquivo <code>firmware.bin</code></label>
        <input id="ota-local-bin" type="file" accept=".bin" />
      </div>
      <button class="btn full sm" style="margin-top:10px" onclick="window._enviarArquivoOtaLocal()">
        ⬆️ Enviar .bin pela Rede Local
      </button>
    </details>

    <button class="btn full" style="margin-top:12px" onclick="fecharModal()">Fechar</button>
  `);
}

