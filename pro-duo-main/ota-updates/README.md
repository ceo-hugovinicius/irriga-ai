# 📦 Arquivo Automático de Builds OTA (`ota-updates`)

Esta pasta armazena automaticamente **todos os arquivos `.bin` compilados** do firmware do ESP32, organizados por versão (`vX.Y.Z/`).

## Como funciona o arquivamento automático
Sempre que o firmware é compilado via PlatformIO (`pio run`), o script [`firmware/scripts/archive_ota_firmware.py`](../firmware/scripts/archive_ota_firmware.py) (registrado em `platformio.ini`) executa automaticamente após o build e salva:
- `v<VERSAO>/firmware-v<VERSAO>.bin` — binário pronto para upload OTA local ou remoto.
- `v<VERSAO>/build-info.json` — versão, data/hora do build, tamanho exato em bytes e hash **SHA-256**.
- `latest.json` — ponteiro rápido para a última versão compilada.

## Como testar a atualização OTA agora (sem cabo USB!)

### Opção 1 — OTA Local (pelo Wi-Fi da casa ou direto na rede `Irriga.ai-Local`)
1. Conecte o celular ou PC na mesma rede Wi-Fi do ESP32 (ou na rede `Irriga.ai-Local`).
2. Abra o Console Local do ESP32 no navegador: `http://irriga.local/`, `http://<IP-do-ESP32>/` ou `http://192.168.4.1/`.
3. Role até **🚀 Atualização OTA Local**, selecione o arquivo `firmware-vX.Y.Z.bin` dentro da pasta da versão desejada e clique em **Enviar**.
4. Aguarde ~20–30 segundos: o ESP32 fecha as válvulas por segurança, grava a partição reserva (`Dual-OTA`), toca o aviso de confirmação e reinicia já na versão nova!

### Opção 2 — OTA Remoto (de outra cidade via HTTPS)
1. Envie o binário ao GitHub (`git push` ou *GitHub Releases*).
2. No App Irriga.ai, abra **⚙️ Ajustes → 🚀 Atualização OTA**, cole a URL HTTPS direta do `.bin`, confirme o PIN e clique em **Disparar Atualização Remota**.
