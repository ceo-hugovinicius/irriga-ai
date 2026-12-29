---
description: Diretrizes permanentes de build OTA e hardware físico do projeto Irriga.ai Pro-Duo
---

# Diretrizes do Projeto — Irriga.ai Pro-Duo

## 1. Arquivamento Automático de Firmware OTA (`pro-duo-main/ota-updates/`)
- Sempre que modificar o firmware em `pro-duo-main/firmware/`:
  1. Atualize `#define FIRMWARE_VERSION` em `pro-duo-main/firmware/src/main.cpp` (ex.: `2.0.3` → `2.0.4`).
  2. Compile com `pio run -d c:\irriga-ai\pro-duo-main\firmware`.
  3. O hook `post:scripts/archive_ota_firmware.py` (em `platformio.ini`) copia automaticamente o binário compilado para `pro-duo-main/ota-updates/v<VERSAO>/firmware-v<VERSAO>.bin`, gera `build-info.json` (tamanho + SHA-256) e atualiza `pro-duo-main/ota-updates/latest.json`.
  4. Confirme que o arquivo `.bin` da nova versão foi gerado em `pro-duo-main/ota-updates/v<VERSAO>/` e informe o link direto ao usuário para que ele possa atualizar o ESP32 via OTA (local ou remoto) sem precisar de cabo USB.
- Caso o PlatformIO pule o relink porque `firmware.bin` já existia em cache e a pasta `v<VERSAO>/` ainda não exista, garanta que o `.bin` seja copiado/gerado na pasta correta da versão.

## 2. Restrições de Hardware de Campo (ESP32-WROOM-32U 38 pinos)
- **Zero Protoboard e Zero Divisores Resistivos:** toda a montagem usa ligação direta nos bornes de parafuso da placa verde de expansão do ESP32:
  - Sensor Ultrassônico (`JSN-SR04T V3.0` / `AJ-SR04M`): alimentado em `3V3`, ligado direto em `TRIG = GPIO 32` e `ECHO = GPIO 33`.
  - Sensor de Vazão Hall `SF1` (`YF-B5` Open-Collector): alimentado em `5V` (Vermelho/Preto), fio Amarelo ligado direto em **`GPIO 21` (`INPUT_PULLUP` interno de `3,3V`)**.
  - Não reintroduzir protoboard ou divisores resistivos em guias ou código sem solicitação explícita.
  - Diodos flyback `1N4007` (1 por válvula solenoide 12V) continuam obrigatórios diretamente nos bornes/fios.
