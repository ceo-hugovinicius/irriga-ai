# 🌱 Irriga.ai — Automação Agronômica Inteligente para o Semiárido

Repositório oficial de produção do ecossistema **Irriga.ai (`v2.0.0`)** — projetado para operação real em **São Vicente do Seridó – PB**, unindo o motor agronômico **S.A.B.I.Á.** (*Sistema Autônomo de Balanço hídrico e Irrigação Assistida*) e o módulo auxiliar de fazenda **L.U.Z.I.A.** (*Lógica Unificada de Zelo, Interação e Automação*).

---

## 📂 Estrutura Limpa de Entrega

| Diretório / Arquivo | Status | Descrição |
|---|---|---|
| **[`pro-duo-main/`](./pro-duo-main/)** | 🟢 **Produção (`v2.0.0 — S.A.B.I.Á. + L.U.Z.I.A.`)** | Web-App PWA Offline-First, Console Presencial Inferior + Servidor Local p/ Tag NFC, Firmware ESP32 Dual-OTA (remoto/local), Assistentes de Calibração (Vazão SF1 e Ultrassônico Passivo), Buzzer Suave PWM e Robô do Telegram. |
| **[`pro-duo-main/docs/GUIA_MONTAGEM_NFC_OTA_CALIBRACAO.md`](./pro-duo-main/docs/GUIA_MONTAGEM_NFC_OTA_CALIBRACAO.md)** | 🛠️ **Manual de Campo** | Mapa físico dos Relés 1 a 8, divisores resistivos `10kΩ/20kΩ`, gravação da Tag NFC com IP fixo, calibração dos sensores e atualização remota OTA de outra cidade. |
| **[`pro-duo-main/DEPLOY_CHECKPOINT_LOG.md`](./pro-duo-main/DEPLOY_CHECKPOINT_LOG.md)** | 📋 **Auditoria & Checkpoints** | Relatório completo de auditoria de código/segurança e registro de entrega dos checkpoints `CP-0` a `CP-8`. |
| **[`legacy/`](./legacy/)** | 🏛️ **Arquivo Histórico (Descarte Posterior)** | Versões legadas, especificações futuras (`pro-max/`), rascunhos, mapas, listas de compras e mídias organizadas para remoção posterior. Consulte [`legacy/CATALOGO_VERSOES.md`](./legacy/CATALOGO_VERSOES.md). |

---

## 🚀 Acesso Rápido

- **Aplicativo Principal (PWA):** [`pro-duo-main/web-app/index.html`](./pro-duo-main/web-app/index.html)
- **Bancada de Engenharia e Testes (Dev-GUI):** [`pro-duo-main/web-app/dev-gui.html`](./pro-duo-main/web-app/dev-gui.html)
- **Simulador de Safra de 260 Dias:** `node pro-duo-main/sim/simular_safra.js`
- **Firmware ESP32 (PlatformIO / OTA):** [`pro-duo-main/firmware/src/main.cpp`](./pro-duo-main/firmware/src/main.cpp)
