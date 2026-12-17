# 🚀 Irriga.ai Pro-Duo · Plano de Checkpoints & Auditoria de Deploy Real (`v2.0-Deploy`)

> **Propósito:** Sistema anti-limite de uso com etapas atômicas e autocontidas. Ao concluir cada checkpoint, este arquivo é atualizado imediatamente com `[x]` e resumo técnico do que foi salvo, permitindo retomada exata sem retrabalho.

---

## 🔍 Checkpoint 0 (`[x] CONCLUÍDO`): Auditoria Geral do Projeto (Bugs Críticos, Segurança e Arquitetura)

Durante a varredura linha a linha de `firmware/src/main.cpp`, `core/irriga-core.js`, `core/yaml-lite.js`, `core/notificacoes-sabia.js`, `web-app/app.js`, `web-app/sheets.js` e `bot/bot-telegram.js`, foram identificados os seguintes problemas reais que impactariam o deploy físico:

### 🚨 A. Bugs Críticos e Falhas Funcionais no Firmware (`main.cpp`)
1. **Simulação de Vazão Mascarando Cano Seco (`main.cpp:439`):**
   - Quando uma válvula abre e `pulses == 0` no `GPIO 34`, o firmware atual **finge** que está passando água (`litrosNoSegundo = flow_lpm / 60 * dtSec`). No campo real, isso **inutilizaria a Trava de Cano Seco / Falta d'Água** e descontaria litros fantasmas mesmo com registro fechado!
   - **Correção:** Isolar vazão simulada estritamente atrás de flag explícita de bancada/Wokwi (`simFlowEnabled = false` por padrão em produção).
2. **Ausência de Relógio NTP/RTC e Execução Automática dos Turnos (`04:00` e `16:00`):**
   - `main.cpp` calculava `planned_L`, mas **não possuía `configTime` (NTP), não disparava os turnos das `04:00` e `16:00`, não zerava `delivered_today_L` à meia-noite e não incrementava `+1 DAP`**.
   - **Correção:** Implementar relógio completo (`configTime` NTP `America/Fortaleza` UTC-3 + fallback de relógio interno sincronizável pelo navegador via HTTP/MQTT caso inicie sem internet), disparo autônomo dos 2 turnos do S.A.B.I.Á., virada de meia-noite e agendador autônomo do **L.U.Z.I.A.**
3. **Wi-Fi Hardcoded em `"Wokwi-GUEST"` (`main.cpp:643,780`):**
   - Impedia conexão em qualquer roteador real na fazenda.
   - **Correção:** Credenciais Wi-Fi + IP Estático opcional persistidos em `Preferences` (NVS) + Portal Captive AP (`Irriga.ai-Setup`) + mDNS (`http://irriga.local`) + WebApp/Console Local servido direto pelo ESP32.
4. **Pacote `/api/plan` via MQTT Ignorado (`main.cpp:762`):**
   - Ao receber `MQTT_TOPIC_PLAN`, o ESP32 lia apenas `quota_L` e ignorava zonas, culturas, fita, clima e janelas.
   - **Correção:** Parser unificado `aplicarPlanoJson()` tanto para HTTP `POST /api/plan` quanto para MQTT `MQTT_TOPIC_PLAN`, persistindo na NVS para sobreviver a quedas de energia.
5. **Sensor Ultrassônico Ausente & Polling Desnecessário de OLED I2C:**
   - Código ainda lia 4 boias magnéticas (`GPIOs 32, 33, 12, 15`) e escrevia no barramento I2C (`GPIO 21, 22`) a cada `500 ms` para o OLED descartado.
   - **Correção:** Remover polling I2C do OLED físico, implementar driver do Sensor Ultrassônico à prova d'água (`JSN-SR04T` / `AJ-SR04M`) com filtro de mediana, proteção anti-tampa aberta e calibração passiva de fundo liga/desliga, mantendo `GPIOs 13, 14, 26, 27` (botões físicos) desativados por chave lógica segura (`physicalButtonsEnabled = false` até futura soldagem).

### 🔐 B. Brechas Críticas de Segurança (`app.js`, `sheets.js`, `main.cpp`)
1. **Vazamento do Token do Bot do Telegram em Broker MQTT Público (`app.js:161`):**
   - `salvarConfigCloud()` publicava `site: S.site` com `retained: true` no broker público `broker.hivemq.com`. Como `S.site.telegram_token` ficava dentro de `S.site`, o token secreto do bot ficava exposto publicamente na nuvem!
   - **Correção:** Jamais incluir `telegram_token` em tópicos públicos retidos; armazenar apenas localmente (`localStorage` separado) e enviar ao ESP32 de forma autenticada/direta sem `retain`.
2. **Exposição do PIN `'1209'` em Texto Puro + Reset de Brute-Force no Reload (`app.js:164, 1904` e `sheets.js:104, 149`):**
   - O PIN trafegava em texto aberto no MQTT, o botão de bloqueio exibia `Usar PIN Mestre (1209)` limpando tentativas, dar `F5` apagava `irriga_pin_lockout_ts`, e destravar com um PIN novo sobrescrevia o PIN de volta para `'1209'`.
   - **Correção:** Hash criptográfico SHA-256 com Salt (WebCrypto + fallback Pure JS para HTTP local sem HTTPS via NFC), remoção de `'1209'` em texto claro, persistência real do lockout anti-brute-force e token/assinatura de comando MQTT para impedir que terceiros no HiveMQ abram válvulas.

### 💧 C. Verificação da Cota Diária vs. Válvulas Manuais PVC & Dupla Contagem (`app.js` + `main.cpp`)
1. **Contabilização Estrita da Cota:**
   - No firmware (`main.cpp`), `delivered_today_L` só soma pulsos quando `activeZoneIdx >= 0` (válvulas próprias do S.A.B.I.Á. abertas). Porém, quando `activeZoneIdx < 0`, o código forçava `currentFlowLpm = 0.0f`, escondendo vazamentos ou aberturas manuais no console.
   - **Melhoria:** Medir `currentFlowLpm` sempre (exibindo no Console Web `"Fluxo externo/manual (fora da cota)"` se houver fluxo com solenoides fechadas), mas **jamais somar na cota diária** quando as válvulas do S.A.B.I.Á. estiverem fechadas ou quando apenas relés do **L.U.Z.I.A.** estiverem ativos.
2. **Bug de Dupla Contagem na Interface (`app.js:1418`):**
   - `gastoTotalDiaL = liberadoAutoL + manualExtraL`, onde `manualExtraL` retornava `telemetry.tot_deliv_L` (que já inclui toda a água entregue no dia pelo ESP32!), somando duas vezes no anel de cota.
   - **Correção:** Separar no ESP32 e na telemetria `auto_deliv_L` (turnos automáticos) e `manual_deliv_L` (overrides), evitando dupla contagem.
3. **Bugs Menores Corrigidos no Checkup:**
   - `notificacoes-sabia.js`: cálculo de `DAP` estava sem `+ 1` (`daysBetween` off-by-one).
   - `yaml-lite.js`: chave duplicada `emoji` na linha 23 e `state.windows.earliest` indefinido na linha 129.
   - `bot-telegram.js`: lia `estadoPadrao()` estático em vez de sincronizar o estado real retido da fazenda.

---

## 📋 Fila de Checkpoints Atômicos de Execução

- **[x] `CP-0` — Auditoria Completa & Criação do Sistema de Checkpoints (`DEPLOY_CHECKPOINT_LOG.md`)**
- **[x] `CP-1` — Faxina e Organização do Repositório (`legacy/` + estrutura limpa de entrega)**
  - *Status:* Raiz limpa (`index.html`, `README.md`, `.gitignore`, `.nojekyll`, `apple-touch-icon.png`, `.github/`, `pro-duo-main/` e `legacy/`). Todos os PDFs de área, prints de compras, vídeo `.mp4`, `pro-max/`, `SISTEMA WOKWI/`, rascunhos e roadmaps antigos foram organizados em subpastas catalogadas dentro de `legacy/`; `GUIA_DIODO_FLYBACK_E_RELES.pdf` movido para `pro-duo-main/docs/`.
- **[x] `CP-2` — Blindagem de Segurança & Correções do Core (`irriga-core.js`, `yaml-lite.js`, `notificacoes-sabia.js`, SHA-256 PIN, Sanitização Telegram/MQTT, Contabilidade Exata de Cota)**
  - *Status:* Implementado SHA-256 puro em JS (`C.sha256Hex`, `C.hashPin`, `C.verificarPin`, `DEFAULT_PIN_HASH` validado contra `node:crypto`), `C.RELAY_MAP` (Relés 1–4 S.A.B.I.Á. incluindo Relé 4 reservado p/ Bomba 12V + Relés 5–8 L.U.Z.I.A.), avaliador de rotinas `C.avaliarRelesLuzia` (diárias, semanais c/ virada de meia-noite e datas específicas), utilitários de calibração e correções de DAP/YAML.
- **[x] `CP-3` — Firmware ESP32 Parte 1: Hardware Real (`pinout_pro_duo.h`, Ultrassônico c/ Calibração Passiva & Anti-Tampa, Vazão `SF1` c/ Calibração de Balde, Botões Físicos Desconectados Seguros, Buzzer Suave Dual-Mode)**
  - *Status:* `pinout_pro_duo.h` atualizado (Relés 1–4 S.A.B.I.Á. c/ Relé 4 reservado p/ Bomba 12V; Relés 5–8 L.U.Z.I.A.; Ultrassônico TRIG=32/ECHO=33; SF1=34; Botões 13/14/26/27 desativados por padrão com debounce anti-EMI 80ms; Buzzer Ativo 5V no GPIO 2 com modulação PWM 24 kHz suave "Canto do Sabiá" e silêncio noturno 21h–06h; simulação fantasma de vazão removida de produção e watchdog corrigido com `esp_task_wdt_reset()`).
- **[x] `CP-4` — Firmware ESP32 Parte 2: Relógio NTP, Motor S.A.B.I.Á. 2 Turnos, Motor L.U.Z.I.A. (Relés Sobressalentes), Rede Local NFC (`http://irriga.local` + IP Estático + Portal Wi-Fi + WebApp Local) e Atualização Remota OTA (Pull HTTPS & Push Local)**
  - *Status:* `platformio.ini` com `min_spiffs.csv` Dual-OTA (~1.9 MB por slot, libs OLED removidas), `local_console_html.h` servindo console/painel completo offline em `PROGMEM` para Tag NFC, mDNS `http://irriga.local`, IP estático, SoftAP `Irriga.ai-Local` (192.168.4.1), NTP + sync de relógio pelo celular, turnos autônomos 04h/16h, motor autônomo L.U.Z.I.A. em NVS e OTA Remoto HTTPS + OTA Local `.bin`.
- **[x] `CP-5` — Interface Web Parte 1: Console Inferior Presencial (Substituto do OLED + Status NFC/Local) & Sistema L.U.Z.I.A. no Rodapé (Apelidos, Numeração Física Relés 1–8 e Agendas de Datas/Horários)**
  - *Status:* Adicionado layout e lógica em `index.html` e `app.js` para o Console Presencial Inferior expansível (duas telas virtuais OLED + terminal de logs + detecção automática de rede local/NFC), seção L.U.Z.I.A. no rodapé (Relés 5–8), isolamento do token do Telegram em cofre local, migração irreversível para `pinHash` SHA-256 e separação exata de `manual_deliv_L` / `tot_deliv_L` sem dupla contagem.
- **[x] `CP-6` — Interface Web Parte 2: Assistentes Guiados de Calibração (Vazão c/ Tê Manual & Ultrassônico Passivo Liga/Desliga), Painel OTA Remoto/Local e Seletor de Sons/Botões Físicos**
  - *Status:* `sheets.js` atualizado com autenticação 100% SHA-256 (sem `'1209'` em texto claro e sem bypass de lockout), `abrirModalMapaReles()`, `abrirModalReleLuzia()`, `abrirModalCalibracao()` (abas Vazão e Ultrassônico), `abrirModalNfcRede()`, `abrirModalOta()` e controles de Buzzer Ativo Suave PWM + chaves de hardware em `abrirAjustes()`.
- **[x] `CP-7` — Atualização da Bancada `dev-gui.html`, Service Worker PWA (`sw.js`), Bot Telegram (`bot-telegram.js`) e Guia Rápido de Montagem/NFC/OTA**
  - *Status:* `sw.js` migrado para cache `v2.0.0`, `dev-gui.html` atualizado com Console Presencial, Relés 1–8 e simulador WebAudio do Buzzer Suave, `bot-telegram.js` sincronizando estado real retido via socket MQTT puro, workflow `.github/workflows/build-firmware-ota.yml` criado para build remoto de `firmware.bin`, e manual `docs/GUIA_MONTAGEM_NFC_OTA_CALIBRACAO.md` + `README.md` documentados.
- **[x] `CP-8` — Validação Geral Automatizada (Testes de Sintaxe JS/Node, Simulador 260 Dias, Verificação de Build/Guardrails do Firmware e Revisão Final)**
  - *Status:* 100% aprovado (`node --check` em todos os 9 módulos JS + validação `vm.Script` nos scripts inline de `dev-gui.html` e `local_console_html.h`, auditoria automatizada confirmando zero PIN em texto claro, simulação agronômica de 260 dias executada com sucesso, testes unitários de calibração/ultrassônico/L.U.Z.I.A./YAML/Telegram e verificação estática completa do firmware C++).
- **[x] `CP-9` — Ajustes de Campo Pré-Gravação (`v2.0.1`: Caixa `1.000 L` + Reserva Gado `300 L` + Cota `2.000 L/dia`, Botão `"Regar agora"`, Teste Opcional de Prova Real de Vazão via ISR, Correção de Scroll Modal no iOS Safari/PWA, Gravação USB no ESP32 e Deploy Web)**
  - *Status:* Concluído e gravado em hardware real!
    - **Dimensões & Reserva do Gado (`1.000 L` / `300 L` / `2.000 L/dia`):** Editáveis em **⚙️ Ajustes**, com migração automática `schemaVer: 201`, reposição entre turnos no motor agronômico e corte automático em tempo real nos `300 L` (`cattleReserveHold`), mantendo `"Regar agora"` livre para intervenção humana.
    - **UX & iOS Safari/PWA:** Botões `"Override"` renomeados para `"Regar agora"`, seção recolhível **"🔬 Teste Opcional de Prova Real"** na calibração de vazão (corte exato por ISR `onSf1Pulse` no `Relé 1`), e correção definitiva do scroll-chaining de modais no iPhone (`vincularScrollSeguroIos`, reuso de `.sheet` sem re-animar `transform`, trava de `body.modal-open` e adiamento de re-render durante toque ativo).
    - **Hardware ESP32 Gravado e Validado (`COM5`):** Chip `ESP32-D0WD-V3 (rev v3.1)` (`MAC: 70:4b:ca:16:b1:bc`, ponte `Silicon Labs CP210x`), uso de `17.5% RAM` (`57.384 B`) e `64.1% Flash` (`1.260.106 B` em `min_spiffs.csv` Dual-OTA). Boot serial confirmado a `115200` baud (`[BOOT] S.A.B.I.A. + L.U.Z.I.A. v2.0.1 prontos! Caixa=1000L (Res.Gado=300L) Cota=2000L`) e rede Wi-Fi local `Irriga.ai-Local` (`http://192.168.4.1`) verificada no ar.


