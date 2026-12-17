#pragma once
#include <Arduino.h>

// ==============================================================================
// 🌱 Irriga.ai Pro-Duo · v2.0.1 — Mapeamento Oficial de Pinos (ESP32 38p V4 / 32U)
// ==============================================================================
// ARQUITETURA FÍSICA DE DEPLOY REAL (S.A.B.I.Á. + L.U.Z.I.A.):
//  • Sem Display OLED físico (migrado para Console Local/Web + Tag NFC).
//  • Nível da Caixa 1.000 L (Reserva Gado 300 L) via Sensor Ultrassônico (JSN-SR04T / AJ-SR04M).
//  • 4 Botões Físicos mantidos mapeados para expansão futura, porém DESATIVADOS
//    por software na montagem inicial (imunes a ruído EMI com bornes abertos).
//  • Placa de 8 Relés dividida de forma limpa:
//      - Relés 1 a 4 (Esquerda): Reservados ao S.A.B.I.Á. (Mestre, Z1, Z2, Bomba 12V)
//      - Relés 5 a 8 (Direita):  Livres para rotinas L.U.Z.I.A.
//
// REGRA DE SEGURANÇA ELÉTRICA CRÍTICA:
//  1. Os pinos de botões futuros (13, 14, 26, 27) permanecem em INPUT_PULLUP.
//     JAMAIS configure-os como OUTPUT HIGH!
//  2. Os sinais 5V do Sensor de Vazão Hall (SF1 -> GPIO 34) e do pino ECHO do
//     Ultrassônico (ECHO -> GPIO 33) DEVEM passar por divisor resistivo 5V -> 3.3V:
//     [Sinal 5V] ──[ 10 kΩ ]──┬──> [GPIO do ESP32]
//                             └──[ 20 kΩ (2x 10kΩ em série) ]──> [GND]
// ==============================================================================

namespace IrrigaPins {

    // --- 1. SENSOR ULTRASSÔNICO À PROVA D'ÁGUA (JSN-SR04T / AJ-SR04M) ---
    constexpr uint8_t PIN_ULTRA_TRIG       = 32; // Saída 3.3V (aceita direto pelo TRIG do JSN-SR04T)
    constexpr uint8_t PIN_ULTRA_ECHO       = 33; // Entrada 3.3V (USAR DIVISOR RESISTIVO 10k/20k NO ECHO 5V!)

    // --- 2. OS 4 BOTÕES FÍSICOS (RESERVADOS P/ FUTURO — INPUT_PULLUP -> GND) ---
    // Por padrão desconectados no primeiro deploy (chave lógica `physicalButtonsEnabled = false`)
    constexpr uint8_t PIN_BTN_PAUSE        = 13; // B1: ⏯️ Pausa 2h / Retoma (segurar 3s = sem prazo)
    constexpr uint8_t PIN_BTN_WATER_NOW    = 14; // B2: 💧 Override "+1h Flex" (30m Z1 + 30m Z2)
    constexpr uint8_t PIN_BTN_WISH_RAIN    = 26; // B3: 🌧️ "Era bom que chovesse" (+25% / +50% 24h)
    constexpr uint8_t PIN_BTN_RAINED_HERE  = 27; // B4: ☔ "Choveu aqui" (5 / 15 / 30 mm)

    // --- 3. SENSOR DE VAZÃO HALL SF1 E ENTRADAS ANALÓGICAS DE EXPANSÃO ---
    constexpr uint8_t PIN_FLOW_SENSOR_SF1  = 34; // Entrada pura (USAR DIVISOR 10k/20k SE ALIMENTADO EM 5V + PULLUP)
    constexpr uint8_t PIN_EXP_SENSOR_1     = 35; // Livre p/ expansão futura (INPUT ONLY)
    constexpr uint8_t PIN_EXP_SENSOR_2     = 36; // Livre p/ pressão / bateria (INPUT ONLY)
    constexpr uint8_t PIN_EXP_SENSOR_3     = 39; // Livre p/ sensor solo futuro (INPUT ONLY)

    // --- 4. PLACA DE 8 RELÉS (Isolamento Óptico JD-VCC — Active LOW) ---
    // Bloco S.A.B.I.Á. (Relés 1 a 4):
    constexpr uint8_t PIN_RELAY_1_MASTER   = 4;  // Relé 1 (IN1): Válvula Mestre Geral 12V
    constexpr uint8_t PIN_RELAY_2_ZONE_1   = 16; // Relé 2 (IN2): Válvula Zona 1 (Oeste 128 m²)
    constexpr uint8_t PIN_RELAY_3_ZONE_2   = 17; // Relé 3 (IN3): Válvula Zona 2 (Leste 158 m²)
    constexpr uint8_t PIN_RELAY_4_PUMP_12V = 18; // Relé 4 (IN4): Bomba Hidráulica 12V (Reserva de Pressão)

    // Bloco L.U.Z.I.A. — Lógica Unificada de Zelo, Interação e Automação (Relés 5 a 8):
    constexpr uint8_t PIN_RELAY_5_LUZIA_1  = 19; // Relé 5 (IN5): Canal Auxiliar L.U.Z.I.A. (ex: Lâmpada Externa)
    constexpr uint8_t PIN_RELAY_6_LUZIA_2  = 23; // Relé 6 (IN6): Canal Auxiliar L.U.Z.I.A. (ex: Cocho do Gado)
    constexpr uint8_t PIN_RELAY_7_LUZIA_3  = 25; // Relé 7 (IN7): Canal Auxiliar L.U.Z.I.A. (ex: Laranjeiras / Capim)
    constexpr uint8_t PIN_RELAY_8_LUZIA_4  = 5;  // Relé 8 (IN8): Canal Auxiliar L.U.Z.I.A. (ex: Refletor / Acessório)

    // --- 5. ALERTA SONORO SUAVE (Buzzer Ativo 5V c/ Envelope PWM 24 kHz) ---
    constexpr uint8_t PIN_BUZZER           = 2;  // GPIO 2 (Active HIGH / Modulado por PWM Suave)

    constexpr uint8_t RELAY_ON             = LOW;
    constexpr uint8_t RELAY_OFF            = HIGH;

    constexpr uint8_t ALL_RELAY_PINS[8] = {
        PIN_RELAY_1_MASTER,
        PIN_RELAY_2_ZONE_1,
        PIN_RELAY_3_ZONE_2,
        PIN_RELAY_4_PUMP_12V,
        PIN_RELAY_5_LUZIA_1,
        PIN_RELAY_6_LUZIA_2,
        PIN_RELAY_7_LUZIA_3,
        PIN_RELAY_8_LUZIA_4
    };

    constexpr uint8_t LUZIA_RELAY_PINS[4] = {
        PIN_RELAY_5_LUZIA_1,
        PIN_RELAY_6_LUZIA_2,
        PIN_RELAY_7_LUZIA_3,
        PIN_RELAY_8_LUZIA_4
    };
}
