#pragma once
#include <Arduino.h>

// ==============================================================================
// 📱 Irriga.ai Pro-Duo · v2.0.0 — Console Local Presencial & Portal NFC Offline
// ------------------------------------------------------------------------------
// Servido diretamente da memória Flash (PROGMEM) do ESP32 em:
//   • http://irriga.local/
//   • http://<IP-Estático-Local>/
//   • http://192.168.4.1/ (Modo Wi-Fi de Emergência / Setup Inicial)
// Zero dependência de internet ou CDN: substitui fisicamente o visor OLED no
// quadro elétrico via Tag NFC, incluindo calibração, L.U.Z.I.A., Wi-Fi e OTA!
// ==============================================================================

const char LOCAL_CONSOLE_HTML[] PROGMEM = R"rawliteral(<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"/>
<title>Irriga.ai · Console Local (NFC / S.A.B.I.Á. + L.U.Z.I.A.)</title>
<style>
:root{--bg:#F3F6F4;--card:#FFFFFF;--line:#E2E8E4;--sub:#F7F9F7;--ink:#0F1D15;--ink2:#33443A;--mute:#64746B;--green:#0D7A49;--green-bg:#E4F5EC;--blue:#0364A3;--blue-bg:#E3F1FC;--amber:#9E5C00;--amber-bg:#FFF3D8;--red:#B42318;--red-bg:#FDE8E6}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;padding:12px 12px 36px}
.wrap{max-width:760px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:15px;box-shadow:0 2px 10px rgba(15,29,21,.05)}
h1,h2,h3,p{margin:0}
.row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.pill{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:99px;font-size:12px;font-weight:700;background:var(--sub);border:1px solid var(--line)}
.pill.green{background:var(--green-bg);color:var(--green);border-color:transparent}
.pill.blue{background:var(--blue-bg);color:var(--blue);border-color:transparent}
.pill.amber{background:var(--amber-bg);color:var(--amber);border-color:transparent}
.pill.red{background:var(--red-bg);color:var(--red);border-color:transparent}
.lcd{background:#09130E;color:#5DF2A8;border:2px solid #1E3A2B;border-radius:16px;padding:14px;font:13px/1.5 "SF Mono",Consolas,monospace;box-shadow:inset 0 0 18px rgba(0,0,0,.6)}
.lcd-top{display:flex;justify-content:space-between;color:#FDE047;font-weight:700;border-bottom:1px dashed #234734;padding-bottom:6px;margin-bottom:8px;font-size:12.5px}
.lcd-main{font-size:16px;font-weight:800;color:#FFF;margin-bottom:6px}
.lcd-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:12.5px;color:#A7F3D0}
.logs{margin-top:10px;padding-top:8px;border-top:1px dashed #234734;max-height:130px;overflow-y:auto;font-size:11.5px;color:#94A3B8}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.grid4{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}
@media(min-width:600px){.grid4{grid-template-columns:repeat(4,1fr)}}
button{font:inherit;cursor:pointer;border:1px solid var(--line);background:var(--sub);color:var(--ink);padding:10px 12px;border-radius:13px;font-weight:700;transition:transform .1s}
button:active{transform:scale(.97)}
button.primary{background:var(--green);color:#fff;border-color:transparent}
button.blue{background:var(--blue);color:#fff;border-color:transparent}
button.amber{background:var(--amber-bg);color:var(--amber);border-color:#F3D18A}
button.danger{background:var(--red-bg);color:var(--red);border-color:#F5B6AF}
input,select{font:inherit;width:100%;padding:10px 12px;border-radius:12px;border:1px solid var(--line);background:var(--sub);color:var(--ink)}
label{display:block;font-size:12.5px;font-weight:700;color:var(--ink2);margin:8px 0 4px}
.sec{font-size:11.5px;text-transform:uppercase;letter-spacing:.05em;color:var(--mute);font-weight:800;margin-bottom:10px}
.relay-item{padding:10px 12px;border-radius:14px;background:var(--sub);border:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:7px}
.toast{position:fixed;top:12px;left:50%;transform:translateX(-50%);background:#0F1D15;color:#fff;padding:9px 16px;border-radius:99px;font-size:13px;font-weight:700;z-index:99;display:none}
details summary{cursor:pointer;font-weight:800;font-size:14.5px;list-style:none;display:flex;justify-content:space-between;align-items:center}
details summary::-webkit-details-marker{display:none}
</style>
</head>
<body>
<div id="toast" class="toast"></div>
<div class="wrap">
  <div class="row">
    <div>
      <h1 style="font-size:19px">🌱 Irriga.ai · Console Presencial</h1>
      <p style="font-size:12.5px;color:var(--mute)" id="net-sub">Conectado diretamente ao ESP32 via Rede Local / NFC</p>
    </div>
    <span class="pill green" id="conn-pill">🟢 Local Ativo</span>
  </div>

  <!-- Visor Console (Substituto Físico do OLED) -->
  <div class="lcd">
    <div class="lcd-top">
      <span id="lcd-ver">S.A.B.I.Á. v2.0.4</span>
      <span id="lcd-clk">--:--:--</span>
    </div>
    <div class="lcd-main" id="lcd-headline">CARREGANDO TELEMETRIA...</div>
    <div class="lcd-grid">
      <div id="lcd-tank">🪣 Caixa: -- L (--%)</div>
      <div id="lcd-ultra">📏 Ultrassom: -- cm</div>
      <div id="lcd-flow">💧 Vazão: 0.0 L/min</div>
      <div id="lcd-quota">🎯 Cota: 0 / 2000 L</div>
      <div id="lcd-z1">🌱 Z1: 0 L entregues</div>
      <div id="lcd-z2">🌿 Z2: 0 L entregues</div>
    </div>
    <div class="logs" id="lcd-logs">[SABIÁ] Aguardando pacotes locais...</div>
  </div>

  <!-- Os 4 Botões Digitais Rápidos do Quadro -->
  <div class="card">
    <div class="sec">🎛️ Controles Rápidos de Bancada / Quadro</div>
    <div class="grid4">
      <button onclick="cmd({acao:'toggle_pausa'})" id="btn-pausa">⏯️ Pausa 2h</button>
      <button class="blue" onclick="cmd({acao:'regar_agora'})">💧 +1h Flex</button>
      <button onclick="cmd({acao:'boost_toggle'})">🌧️ Boost +25%</button>
      <button onclick="cmd({acao:'chuva_local',mm:15})">☔ Choveu 15mm</button>
    </div>
    <div class="grid2" style="margin-top:8px">
      <button class="danger" onclick="cmd({acao:'parar_rega'})">🛑 Fechar Válvulas</button>
      <button onclick="cmd({acao:'testar_som',evento:'sabia'})">🔊 Testar Som Suave</button>
    </div>
  </div>

  <!-- L.U.Z.I.A. & Mapa Físico dos 8 Relés -->
  <div class="card">
    <div class="sec">✨ L.U.Z.I.A. & Estado Físico dos Relés (1 a 8)</div>
    <div id="relays-box">Carregando relés...</div>
  </div>

  <!-- Assistente 1: Calibração do Sensor de Vazão (Tê Manual + Balde/Garrafa) -->
  <details class="card">
    <summary><span>🚰 Assistente: Calibrar Sensor de Vazão (SF1)</span><span>▾</span></summary>
    <p style="font-size:13px;color:var(--mute);margin-top:8px">
      1. Posicione um balde ou garrafa PET no registro manual (Tê) logo após o sensor.<br/>
      2. Toque em <b>Iniciar Contagem</b> e abra o registro manual até encher o recipiente.<br/>
      3. Feche o registro manual e informe quantos litros reais encheram (sem precisar de cronômetro!).
    </p>
    <label><input type="checkbox" id="cal-open-master" checked style="width:auto;margin-right:6px"/> Abrir Válvula Mestre (Relé 1) durante a aferição (mantém Zonas 1 e 2 fechadas)</label>
    <div class="lcd" style="margin:10px 0;padding:10px">
      <div id="cal-flow-status">Status: Parado (Fator atual: <b id="cal-ppl-cur">450.0</b> pulsos/L)</div>
      <div style="font-size:16px;color:#FFF;margin-top:4px">Pulsos lidos: <b id="cal-pulses">0</b> · Estimado: <b id="cal-est-l">0.00 L</b> (<span id="cal-sec">0</span>s)</div>
      <div id="cal-pin-diag" style="font-size:12px;color:#A7F3D0;margin-top:4px">Diagnóstico GPIO 21: -- · Pulsos totais (boot): 0</div>
    </div>
    <div class="grid2">
      <button class="blue" onclick="iniciarCalVazao()">▶️ 1. Iniciar Contagem</button>
      <button class="danger" onclick="cmd({acao:'calibrar_vazao_cancelar'})">✕ Cancelar</button>
    </div>
    <label>2. Quantos litros reais saíram no recipiente?</label>
    <div class="grid4" style="margin-bottom:8px">
      <button onclick="document.getElementById('cal-litros').value='2'">PET 2 L</button>
      <button onclick="document.getElementById('cal-litros').value='5'">Galão 5 L</button>
      <button onclick="document.getElementById('cal-litros').value='10'">Balde 10 L</button>
      <button onclick="document.getElementById('cal-litros').value='20'">Balde 20 L</button>
    </div>
    <div class="row">
      <input type="number" id="cal-litros" step="0.1" min="0.5" value="5" style="flex:1"/>
      <button class="primary" onclick="salvarCalVazao()">✅ Salvar Calibração</button>
    </div>
    <details style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--line)">
      <summary style="font-size:13px;color:var(--blue)">🔬 Teste Opcional de Prova Real (Disparar Volume Exato)</summary>
      <p style="font-size:12px;color:var(--mute);margin:6px 0">Com o registro manual do Tê aberto sobre um recipiente vazio, o ESP32 abre a Válvula Mestre (Relé 1) e fecha sozinho ao completar os litros:</p>
      <div id="test-flow-lbl" style="font-family:monospace;font-size:12.5px;margin-bottom:6px">Status prova real: Pronto</div>
      <div class="row">
        <input type="number" id="test-flow-l" step="0.5" min="0.5" max="50" value="2" style="flex:1"/>
        <button class="blue" onclick="cmd({acao:'teste_vazao_disparar',litros_alvo:parseFloat(document.getElementById('test-flow-l').value||'2')})">▶️ Disparar</button>
        <button class="danger" onclick="cmd({acao:'teste_vazao_cancelar'})">🛑</button>
      </div>
    </details>
  </details>

  <!-- Assistente 2: Calibração Passiva do Sensor Ultrassônico da Caixa -->
  <details class="card">
    <summary><span>🪣 Assistente: Calibrar Nível Ultrassônico da Caixa</span><span>▾</span></summary>
    <p style="font-size:13px;color:var(--mute);margin-top:8px">
      Com o <b>Aprendizado Passivo de Fundo</b> ligado, sempre que a caixa baixar até um novo nível estável mais fundo, o sistema salva sozinho o fundo real. Depois que a caixa secar uma vez, <b>desligue/trave</b> para que abrir a tampa nunca desconfigure!
    </p>
    <div class="relay-item" style="margin-top:10px">
      <div>
        <div style="font-weight:800" id="ul-learn-lbl">🎯 Aprendizado Passivo do Fundo: Travado</div>
        <div style="font-size:12px;color:var(--mute)" id="ul-vals-lbl">Distância agora: -- cm · Cheia (100%): 25 cm · Fundo (0%): 170 cm</div>
      </div>
      <button id="btn-ul-toggle" class="amber" onclick="alternarUltraLearn()">Ativar</button>
    </div>
    <div class="grid2" style="margin-top:8px">
      <button class="primary" onclick="cmd({acao:'ultrassonico_marcar_cheia'})">🪣 A Caixa Está 100% Cheia Agora</button>
      <button onclick="cmd({acao:'ultrassonico_marcar_vazia'})">🏜️ A Caixa Está Vazia Agora</button>
    </div>
  </details>

  <!-- Rede Wi-Fi, IP Automático Seguro para Tag NFC & Atualização OTA Local -->
  <details class="card">
    <summary><span>📶 Wi-Fi, IP Seguro p/ Tag NFC & Atualização OTA (.bin)</span><span>▾</span></summary>
    <div style="margin-top:10px;padding:10px;border-radius:12px;background:var(--blue-bg);color:var(--blue);font-size:13px">
      📲 <b>Endereço para gravar na Tag NFC:</b> <code id="nfc-url-hint">http://irriga.local</code>
      <button style="padding:4px 8px;font-size:11.5px;margin-left:6px" onclick="copiarNfc()">Copiar</button>
      <div id="wf-mode-lbl" style="font-size:11.5px;margin-top:4px;opacity:.9">Modo IP atual: DHCP Automático</div>
    </div>
    <label>Nome do Wi-Fi do Sítio (SSID)</label>
    <input id="wf-ssid" placeholder="Ex: WiFi-Fazenda"/>
    <label>Senha do Wi-Fi</label>
    <input id="wf-pass" type="password" placeholder="Senha do roteador"/>
    <button class="primary" style="width:100%;margin-top:10px" onclick="salvarWifi()">💾 Conectar Wi-Fi (IP Automático / DHCP)</button>

    <div style="margin-top:12px;padding:10px;border-radius:12px;background:var(--sub);border:1px solid var(--line)">
      <div style="font-size:12.5px;font-weight:800;margin-bottom:4px">✨ IP Fixo Automático (Sem Risco de Erro ou Conflito)</div>
      <p style="font-size:12px;color:var(--mute);margin-bottom:8px">Depois de conectado ao Wi-Fi, o próprio ESP32 descobre a faixa do seu roteador, testa via ARP um IP livre fora da faixa DHCP e fixa automaticamente para sua Tag NFC.</p>
      <div class="grid2">
        <button class="blue" onclick="autoFixarIp()">✨ Fixar IP Seguro Agora</button>
        <button onclick="cmd({acao:'usar_dhcp'})">🔄 Voltar p/ DHCP</button>
      </div>
    </div>

    <details style="margin-top:10px;padding-top:8px;border-top:1px dashed var(--line)">
      <summary style="font-size:12.5px;color:var(--mute)">⚙️ Avançado: Definir IP Fixo Manualmente</summary>
      <p style="font-size:11.5px;color:var(--mute);margin:6px 0">Só preencha se você souber a faixa exata do roteador. Se errar, o ESP32 reverte sozinho para DHCP após ~17s (ou segure o botão <b>BOOT</b> na placa por 5s).</p>
      <div class="grid2">
        <div>
          <label>IP Fixo Local</label>
          <input id="wf-ip" placeholder="Vazio = DHCP automático"/>
        </div>
        <div>
          <label>Gateway (IP do Roteador)</label>
          <input id="wf-gw" placeholder="Ex: 192.168.0.1"/>
        </div>
      </div>
      <button class="amber" style="width:100%;margin-top:8px" onclick="salvarWifi(true)">Salvar Wi-Fi com IP Manual</button>
    </details>

    <hr style="border:0;border-top:1px solid var(--line);margin:16px 0"/>
    <div class="sec">🚀 Atualização de Firmware Local (Arquivo .bin sem Internet)</div>
    <input type="file" id="ota-file" accept=".bin"/>
    <button class="blue" style="width:100%;margin-top:8px" onclick="enviarOtaLocal()" id="btn-ota">⬆️ Enviar Firmware (.bin) p/ ESP32</button>
  </details>
</div>

<script>
let lastSt = {};
function msg(t){const e=document.getElementById('toast');e.textContent=t;e.style.display='block';setTimeout(()=>e.style.display='none',3000);}

async function syncTimeOnce(){
  try{await fetch('/api/cmd',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'sync_time',epoch_s:Math.floor(Date.now()/1000)})});}catch(e){}
}

async function cmd(body){
  body.epoch_s = Math.floor(Date.now()/1000);
  try{
    const r = await fetch('/api/cmd',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const j = await r.json();
    if(j.msg) msg(j.msg); else msg(j.ok ? '✅ Comando executado!' : '⚠️ Falha no comando');
    atualizar();
  }catch(e){msg('❌ Sem resposta do ESP32');}
}

function iniciarCalVazao(){
  const abrir = document.getElementById('cal-open-master').checked;
  cmd({acao:'calibrar_vazao_iniciar', abrir_mestre: abrir});
}

function salvarCalVazao(){
  const l = parseFloat(document.getElementById('cal-litros').value || '0');
  if(!l || l <= 0){msg('Informe os litros reais!');return;}
  cmd({acao:'calibrar_vazao_salvar', litros_reais: l});
}

function alternarUltraLearn(){
  const novo = !(lastSt.ultra_learn === true);
  cmd({acao:'ultrassonico_config', learn: novo});
}

function copiarNfc(){
  const u = document.getElementById('nfc-url-hint').textContent;
  if(navigator.clipboard) navigator.clipboard.writeText(u);
  msg('📋 Copiado: ' + u);
}

async function salvarWifi(usarManual){
  const ssid = document.getElementById('wf-ssid').value.trim();
  const pass = document.getElementById('wf-pass').value;
  const ip = usarManual ? document.getElementById('wf-ip').value.trim() : '';
  const gw = usarManual ? document.getElementById('wf-gw').value.trim() : '';
  if(!ssid){msg('Digite o nome do Wi-Fi!');return;}
  msg('📡 Salvando rede e conectando...');
  await cmd({acao:'config_wifi', ssid, pass, static_ip: ip, gateway: gw});
}

async function autoFixarIp(){
  msg('🔍 Escaneando rede via ARP para achar IP livre...');
  try{
    const r = await fetch('/api/cmd',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'auto_fixar_ip',epoch_s:Math.floor(Date.now()/1000)})});
    const j = await r.json();
    msg(j.msg || 'IP fixo configurado!');
    if(j.new_ip){
      setTimeout(()=>{ msg('🔄 Redirecionando para http://' + j.new_ip + '/'); location.href = 'http://' + j.new_ip + '/'; }, 3500);
    } else {
      atualizar();
    }
  }catch(e){msg('❌ Sem resposta do ESP32');}
}

async function enviarOtaLocal(){
  const f = document.getElementById('ota-file').files[0];
  if(!f){msg('Selecione o arquivo firmware.bin!');return;}
  const btn = document.getElementById('btn-ota');
  btn.disabled = true; btn.textContent = '⏳ Gravando firmware... Aguarde!';
  const fd = new FormData(); fd.append('update', f);
  try{
    const r = await fetch('/api/ota', {method:'POST', body: fd});
    const txt = await r.text();
    msg('✅ ' + txt + ' Reiniciando...');
    setTimeout(()=>location.reload(), 6000);
  }catch(e){
    msg('⚠️ Upload concluído ou conexão reiniciada. Aguarde 5s...');
    setTimeout(()=>location.reload(), 6000);
  }
}

async function atualizar(){
  try{
    const r = await fetch('/api/status');
    const s = await r.json();
    lastSt = s;
    document.getElementById('conn-pill').textContent = '🟢 Local (' + (s.ip || 'AP') + ')';
    document.getElementById('conn-pill').className = 'pill green';
    document.getElementById('net-sub').textContent = (s.wifi_ssid ? 'Wi-Fi: ' + s.wifi_ssid + ' (' + s.rssi + ' dBm)' : 'Modo Ponto de Acesso Direto') + ' · http://' + (s.mdns || 'irriga') + '.local';
    document.getElementById('nfc-url-hint').textContent = s.ip && s.ip !== '0.0.0.0' ? ('http://' + s.ip) : ('http://' + (s.mdns || 'irriga') + '.local');
    const wfMode = document.getElementById('wf-mode-lbl');
    if(wfMode) wfMode.textContent = (s.ip_mode === 'static' ? 'Modo IP atual: Fixo (' + (s.static_ip || s.ip) + ')' : 'Modo IP atual: DHCP Automático (' + (s.ip || '--') + ')') + (s.gw ? (' · Roteador: ' + s.gw) : '');
    const ssidEl = document.getElementById('wf-ssid');
    if(ssidEl && !ssidEl.value && (s.wifi_ssid || s.wifi_saved_ssid)) ssidEl.value = s.wifi_ssid || s.wifi_saved_ssid;
    document.getElementById('lcd-ver').textContent = 'S.A.B.I.Á. v' + (s.v || '2.0.0') + (s.ultra_learn ? ' [CAL.FUNDO ON]' : '');
    document.getElementById('lcd-clk').textContent = s.clock || '--:--:--';

    let head = '✅ PILOTO AUTOMÁTICO EM PRONTIDÃO';
    if(s.test_flow_active) head = '🔬 PROVA REAL DE VAZÃO EM ANDAMENTO...';
    else if(s.cal_flow_active) head = '🚰 CALIBRANDO SENSOR DE VAZÃO...';
    else if(s.cattle_hold) head = '🐄 RESERVA DO GADO (' + Math.round(s.reserve_L||300) + 'L) PROTEGIDA';
    else if(s.alert && s.alert !== 'OK') head = '🚨 ' + s.alert;
    else if(s.paused) head = '⏸️ SISTEMA EM PAUSA';
    else if(s.active_zone > 0) head = '💧 REGANDO ZONA ' + s.active_zone + ' (Faltam ' + Math.round(s.active_rem_L||0) + ' L)';
    document.getElementById('lcd-headline').textContent = head;

    const capT = Math.max(100, s.tank_cap_L || 1000);
    const pctT = Math.round((100*(s.tank_L||0))/capT);
    document.getElementById('lcd-tank').textContent = '🪣 Caixa: ' + Math.round(s.tank_L||0) + '/' + Math.round(capT) + 'L (' + pctT + '%)';
    document.getElementById('lcd-ultra').textContent = '📏 Ultrassom: ' + (s.ultra_ok ? Number(s.ultra_cm||0).toFixed(1) + ' cm' : 'Sem eco (fallback)') + (s.ultra_lid ? ' ⚠️TAMPA' : '');
    document.getElementById('lcd-flow').textContent = '💧 Vazão: ' + Number(s.flow_lpm||0).toFixed(2) + ' L/m' + (s.ext_flow ? ' [EXT]' : '');
    document.getElementById('lcd-quota').textContent = '🎯 Cota: ' + Math.round(s.tot_deliv_L||0) + ' / ' + Math.round(s.quota_L||2000) + ' L';
    document.getElementById('lcd-z1').textContent = '🌱 Z1: ' + Math.round(s.z1_deliv_L||0) + ' L (Fila ' + Math.round(s.queue_z1_L||0) + 'L)';
    document.getElementById('lcd-z2').textContent = '🌿 Z2: ' + Math.round(s.z2_deliv_L||0) + ' L (Fila ' + Math.round(s.queue_z2_L||0) + 'L)';
    document.getElementById('btn-pausa').textContent = s.paused ? '▶️ Retomar Auto' : '⏸️ Pausar 2h';

    if(Array.isArray(s.logs) && s.logs.length){
      document.getElementById('lcd-logs').innerHTML = s.logs.map(l => '<div>' + String(l||'').replace(/</g,'&lt;') + '</div>').join('');
    }

    const pplVal = Number(s.sf1_ppl||450);
    document.getElementById('cal-pulses').textContent = s.cal_flow_pulses || 0;
    document.getElementById('cal-est-l').textContent = ((s.cal_flow_pulses||0)/Math.max(1, pplVal)).toFixed(2) + ' L';
    document.getElementById('cal-sec').textContent = Number(s.cal_flow_sec||0).toFixed(1);
    document.getElementById('cal-flow-status').innerHTML = s.cal_flow_active
      ? '<span style="color:#FDE047">🟢 CONTANDO PULSOS AO VIVO — Abra o registro manual!</span>'
      : 'Status: Parado (Fator salvo: <b id="cal-ppl-cur">' + pplVal.toFixed(1) + '</b> pulsos/L)';
    const pinDiagEl = document.getElementById('cal-pin-diag');
    if(pinDiagEl){
      const pinTxt = typeof s.sf1_pin_high === 'boolean'
        ? (s.sf1_pin_high ? '🟢 HIGH (~3,3V livre)' : '🔴 LOW (0V / puxado p/ GND)')
        : '--';
      pinDiagEl.textContent = 'GPIO 21 agora: ' + pinTxt + ' · Total desde boot: ' + (s.sf1_total_pulses || 0) + ' pulsos';
    }

    const tfEl = document.getElementById('test-flow-lbl');
    if(tfEl){
      const entL = ((s.test_flow_pulses||0)/Math.max(1, pplVal)).toFixed(2);
      tfEl.textContent = s.test_flow_active
        ? ('💧 Despejando: ' + entL + ' L / ' + Number(s.test_flow_target_L||0).toFixed(2) + ' L (' + (s.test_flow_pulses||0) + ' pulsos)')
        : (s.test_flow_done ? ('✅ Concluído! Fechou em ' + entL + ' L exatos.') : 'Status prova real: Pronto');
    }

    document.getElementById('ul-learn-lbl').textContent = s.ultra_learn
      ? '🎯 Aprendizado Passivo do Fundo: LIGADO (Aferindo)'
      : '🔒 Aprendizado Passivo do Fundo: TRAVADO (Protegido)';
    document.getElementById('btn-ul-toggle').textContent = s.ultra_learn ? '🔒 Travar Agora' : '🎯 Ativar Aferição';
    document.getElementById('ul-vals-lbl').textContent = 'Agora: ' + (s.ultra_ok ? Number(s.ultra_cm||0).toFixed(1)+' cm' : '--') + ' · Cheia (100%): ' + Number(s.ultra_top_cm||25).toFixed(1) + ' cm · Fundo (0%): ' + Number(s.ultra_bot_cm||170).toFixed(1) + ' cm';

    if(Array.isArray(s.relays)){
      const papeis = ['Válvula Mestre (SABIÁ)','Zona 1 (SABIÁ)','Zona 2 (SABIÁ)','Bomba 12V Reserva (SABIÁ)'];
      document.getElementById('relays-box').innerHTML = s.relays.map((on, idx) => {
        const num = idx + 1;
        if(num <= 4){
          return '<div class="relay-item"><div><b>Relé ' + num + ' (IN' + num + ')</b> · <span style="font-size:12.5px;color:var(--mute)">' + papeis[idx] + '</span></div><span class="pill ' + (on?'blue':'') + '">' + (on?'💧 ABERTO':'FECHADO') + '</span></div>';
        }
        const lz = (s.luzia_reles||[]).find(x => x.rele === num) || {};
        const nome = lz.apelido ? ('Relé ' + num + ' · ' + lz.apelido) : ('Relé ' + num + ' (IN' + num + ' · Livre L.U.Z.I.A.)');
        const modo = lz.modo || 'auto';
        return '<div class="relay-item"><div><b>' + nome.replace(/</g,'&lt;') + '</b><div style="font-size:11.5px;color:var(--mute)">Modo: ' + modo.toUpperCase() + ' · Estado: ' + (on?'🟢 LIGADO':'⚪ DESLIGADO') + '</div></div>'
          + '<div style="display:flex;gap:4px">'
          + '<button style="padding:6px 9px;font-size:12px" class="' + (modo==='auto'?'primary':'') + '" onclick="cmd({acao:\'luzia_modo\',rele:' + num + ',modo:\'auto\'})">Auto</button>'
          + '<button style="padding:6px 9px;font-size:12px" class="' + (modo==='manual_on'?'blue':'') + '" onclick="cmd({acao:\'luzia_modo\',rele:' + num + ',modo:\'manual_on\'})">Ligar</button>'
          + '<button style="padding:6px 9px;font-size:12px" class="' + (modo==='manual_off'?'danger':'') + '" onclick="cmd({acao:\'luzia_modo\',rele:' + num + ',modo:\'manual_off\'})">Desl.</button>'
          + '</div></div>';
      }).join('');
    }
  }catch(e){
    document.getElementById('conn-pill').textContent = '🟠 Reconectando...';
    document.getElementById('conn-pill').className = 'pill amber';
  }
}
syncTimeOnce();
atualizar();
setInterval(atualizar, 1500);
</script>
</body>
</html>)rawliteral";
