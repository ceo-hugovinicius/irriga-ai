#pragma once
#include <Arduino.h>

// ==============================================================================
// 🌱 Irriga.ai Pro-Duo · v2.0.3 — Mapeamento Oficial de Pinos (ESP32 38p V4 / 32U)
// ==============================================================================
// ARQUITETURA FÍSICA DE DEPLOY REAL (S.A.B.I.Á. + L.U.Z.I.A. — ZERO RESISTORES!):
//  • Sem Display OLED físico (migrado para Console Local/Web + Tag NFC).
//  • Sem Protoboard e Sem Divisores Resistivos:
//      - Ultrassônico (JSN-SR04T V3.0 / AJ-SR04M): alimentado em 3.3V (3V3) ->
//        TRIG=GPIO 32 e ECHO=GPIO 33 ligados DIRETAMENTE (sinal nunca passa de 3.3V).
//      - Vazão Hall SF1 (YF-B5 Open-Collector): alimentado em 5V (Vermelho/Preto) ->
//        Fio Amarelo ligado DIRETAMENTE no GPIO 21 com INPUT_PULLUP interno de 3.3V!
//  • 4 Botões Físicos mantidos mapeados para expansão futura, porém DESATIVADOS
//    por software na montagem inicial (imunes a ruído EMI com bornes abertos).
//  • Placa de 8 Relés dividida de forma limpa:
//      - Relés 1 a 4 (Esquerda): Reservados ao S.A.B.I.Á. (Mestre, Z1, Z2, Bomba 12V)
//      - Relés 5 a 8 (Direita):  Livres para rotinas L.U.Z.I.A.
//
// REGRA DE SEGURANÇA ELÉTRICA CRÍTICA:
//  1. Os pinos de botões futuros (13, 14, 26, 27) permanecem em INPUT_PULLUP.
//     JAMAIS configure-os como OUTPUT HIGH!
//  2. O Ultrassônico ligado direto no GPIO 33 DEVE ser alimentado em 3.3V (3V3).
//     Se algum dia mudar a alimentação dele para 5V, usar conversor de nível lógico!
// ==============================================================================

namespace IrrigaPins {

    // --- 1. SENSOR ULTRASSÔNICO À PROVA D'ÁGUA (JSN-SR04T V3.0 / AJ-SR04M em 3.3V) ---
    constexpr uint8_t PIN_ULTRA_TRIG       = 32; // Saída 3.3V (ligação direta no TRIG)
    constexpr uint8_t PIN_ULTRA_ECHO       = 33; // Entrada 3.3V (ligação direta no ECHO com sensor em 3V3!)

    // --- 2. OS 4 BOTÕES FÍSICOS (RESERVADOS P/ FUTURO — INPUT_PULLUP -> GND) ---
    // Por padrão desconectados no primeiro deploy (chave lógica `physicalButtonsEnabled = false`)
    constexpr uint8_t PIN_BTN_PAUSE        = 13; // B1: ⏯️ Pausa 2h / Retoma (segurar 3s = sem prazo)
    constexpr uint8_t PIN_BTN_WATER_NOW    = 14; // B2: 💧 Override "+1h Flex" (30m Z1 + 30m Z2)
    constexpr uint8_t PIN_BTN_WISH_RAIN    = 26; // B3: 🌧️ "Era bom que chovesse" (+25% / +50% 24h)
    constexpr uint8_t PIN_BTN_RAINED_HERE  = 27; // B4: ☔ "Choveu aqui" (5 / 15 / 30 mm)

    // --- 3. SENSOR DE VAZÃO HALL SF1 (DIRETO SEM RESISTOR) E EXPANSÃO ---
    // GPIO 21 tem INPUT_PULLUP interno de 3.3V! Compatível direto com a saída Open-Collector do SF1 (YF-B5).
    constexpr uint8_t PIN_FLOW_SENSOR_SF1  = 21; // Fio Amarelo direto no GPIO 21 (INPUT_PULLUP interno 3.3V!)
    constexpr uint8_t PIN_EXP_SENSOR_0     = 34; // Livre p/ expansão futura (INPUT ONLY)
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

    // --- 6. BOTÃO FÍSICO BOOT DA PLACA ESP32 (RESGATE WI-FI / AP EMERGÊNCIA) ---
    constexpr uint8_t PIN_BTN_BOOT_RESET   = 0;  // GPIO 0 (Active LOW — segurar 5s limpa Wi-Fi/IP e reabre Irriga.ai-Local)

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
