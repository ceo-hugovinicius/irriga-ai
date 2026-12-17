# 🌱 Irriga.ai Pro-Duo · `v2.0.0 (S.A.B.I.Á. + L.U.Z.I.A.)`

> **S.A.B.I.Á.:** Sistema Autônomo de Balanço hídrico e Irrigação Assistida *(Relés 1 a 4 — Irrigação + Reserva Bomba 12V)*  
> **L.U.Z.I.A.:** Lógica Unificada de Zelo, Interação e Automação *(Relés 5 a 8 — Iluminação, Cocho e Rotinas por Data/Hora)*  
> **Hardware Real de Campo:** `ESP32-WROOM-32D / 32U` · `Sensor Hall SF1` · `Ultrassônico à Prova d'Água` · `Buzzer Ativo 5V PWM`  
> **Localização:** São Vicente do Seridó – PB

---

## ✨ Destaques da Versão de Deploy Real (`v2.0.0`)

1. **🖥️ Console Presencial Inferior + Tag NFC Offline (Sem Tela OLED Física):**
   - Toda a leitura presencial migrou para o **Console Inferior** na interface web e para o **Servidor Local Embarcado na Flash do ESP32** (`http://<IP-Fixo>/`, `http://irriga.local/` e fallback `http://192.168.4.1/`), abrindo instantaneamente via Tag NFC mesmo sem internet.
2. **✨ Sistema L.U.Z.I.A. (Relés 5 a 8 no Rodapé):**
   - Apelidos personalizados (`Lâmpada Externa`, `Cocho do Gado`, `Laranjeiras`, `Pés de Capim`), identificação explícita do borne (`Relé 5 · IN5 · GPIO 19`), agendas recorrentes (com virada de meia-noite) e datas específicas — rodando de forma 100% autônoma no ESP32 e sem consumir um único litro da cota de irrigação.
   - `Relé 4 (IN4 · GPIO 18)` reservado para futura **Bomba Hidráulica Pressurizadora 12V** com partida/parada suave anti-golpe de aríete.
3. **🎯 Assistentes Guiados de Calibração (Zero Cálculos Manuais):**
   - **Vazão `SF1` (Tê Manual + Balde/Garrafa):** Contagem automática de pulsos e tempo pelo próprio ESP32 sem precisar de cronômetro.
   - **Ultrassônico da Caixa `5.000 L`:** Modo **Aprendizado Passivo do Fundo** (liga/desliga) com trava de segurança e **Filtro Anti-Tampa Aberta**.
4. **🐦 Avisos Sonoros Suaves ("Canto do Sabiá" em PWM 24 kHz):**
   - Modulação PWM de alta frequência com envelope suave para **Buzzer Ativo 5V**, eliminando bipes estridentes e respeitando **Silêncio Noturno automático (`21:00–06:00`)**.
5. **🚀 Atualização Over-The-Air (OTA Remota de Outra Cidade & Local):**
   - Particionamento Dual-OTA anti-brick (`min_spiffs.csv`), pipeline GitHub Actions geradora de `firmware.bin`, download HTTPS remoto autenticado por hash SHA-256 e upload local `.bin`.
6. **🛡️ Blindagem Criptográfica & Isolamento Estrito da Cota:**
   - Zero senhas ou tokens em texto claro no código, `localStorage` ou MQTT público (PIN em SHA-256 com salt + cofre local para Telegram).
   - A cota diária só contabiliza litros medidos enquanto as válvulas próprias do S.A.B.I.Á. (`Zona 1` ou `Zona 2`) estão abertas, ignorando registros manuais em PVC e relés do L.U.Z.I.A.

---

## 📖 Documentação Essencial

- **[`docs/GUIA_MONTAGEM_NFC_OTA_CALIBRACAO.md`](./docs/GUIA_MONTAGEM_NFC_OTA_CALIBRACAO.md):** Guia passo a passo de montagem elétrica, divisores resistivos, Tag NFC, calibração e OTA.
- **[`docs/GUIA_DIODO_FLYBACK_E_RELES.pdf`](./docs/GUIA_DIODO_FLYBACK_E_RELES.pdf):** Guia ilustrado de instalação dos diodos `1N4007` e isolamento óptico `JD-VCC`.
- **[`docs/ESPEC_MOTOR.md`](./docs/ESPEC_MOTOR.md):** Fórmulas FAO-56 e especificação matemática do motor agronômico.
- **[`DEPLOY_CHECKPOINT_LOG.md`](./DEPLOY_CHECKPOINT_LOG.md):** Relatório de auditoria e log de checkpoints da entrega `v2.0.0`.
