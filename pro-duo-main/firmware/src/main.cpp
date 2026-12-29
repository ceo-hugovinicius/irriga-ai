// ==============================================================================
// 🌱 Irriga.ai Pro-Duo · v2.0.0 — Firmware Oficial de Campo (S.A.B.I.Á. + L.U.Z.I.A.)
// ------------------------------------------------------------------------------
//  • S.A.B.I.Á. (Relés 1 a 4):
//      - Relé 1 (GPIO 4):  Válvula Mestre Geral 12V (configurável ON/OFF)
//      - Relé 2 (GPIO 16): Válvula Zona 1 (Oeste 128 m²)
//      - Relé 3 (GPIO 17): Válvula Zona 2 (Leste 158 m²)
//      - Relé 4 (GPIO 18): Bomba Hidráulica 12V (Reservada p/ pressão futura)
//      - 2 Turnos autônomos por NTP/RTC (04:00 e 16:00/16:30), fila anti-colisão
//        no filtro 120 Mesh e contabilização de cota ESTRITAMENTE quando as
//        válvulas do S.A.B.I.Á. estão abertas (ignora válvulas PVC manuais e LUZIA).
//  • L.U.Z.I.A. (Relés 5 a 8 — GPIOs 19, 23, 25, 5):
//      - Lógica Unificada de Zelo, Interação e Automação (lâmpadas, cocho, etc.)
//      - Agendas puras por dias/horários (com suporte a virada de meia-noite) e
//        datas específicas, persistidas em NVS e independentes de clima/cota.
//  • Sensores & Calibração Assistida:
//      - Vazão Hall SF1 (GPIO 21 — INPUT_PULLUP interno 3.3V, zero resistores):
//        Assistente de Balde/Garrafa via Tê manual sem cronômetro + trava real de cano seco e rompimento.
//      - Ultrassônico à Prova d'Água JSN-SR04T / AJ-SR04M (TRIG=32, ECHO=33):
//        Mediana de 5 pulsos, filtro anti-tampa aberta e Modo Passivo Liga/Desliga
//        de Aprendizado do Fundo da Caixa.
//  • Buzzer Ativo 5V Suave (GPIO 2):
//      - Modulação PWM 24 kHz com rampa de volume + micro-chirps "Canto do Sabiá"
//        e Modo Silencioso Noturno (21h–06h).
//  • Console Local NFC + OTA Remoto & Local:
//      - Servidor HTTP embarcado (http://irriga.local, IP Estático e AP Emergência)
//        substituindo o visor OLED físico via Tag NFC mesmo sem internet.
//      - OTA Remoto via HTTPS Pull (outra cidade) + OTA Local via upload .bin.
// ==============================================================================

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <HTTPUpdate.h>
#include <Update.h>
#include <PubSubClient.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <time.h>
#include <sys/time.h>
#include <esp_task_wdt.h>
#include <esp_ota_ops.h>
#include <lwip/etharp.h>
#include <lwip/netif.h>
#include <lwip/tcpip.h>
#include <lwip/priv/tcpip_priv.h>

#include "pinout_pro_duo.h"
#include "local_console_html.h"

using namespace IrrigaPins;

#define FIRMWARE_VERSION "2.0.4"

// Em simulação Wokwi pura, defina -DWOKWI_SIM_FLOW=1 se quiser simular pulsos sem sensor físico.
// Em produção no campo, NUNCA simula vazão quando pulses == 0 para garantir a trava de cano seco!
#ifndef WOKWI_SIM_FLOW
#define WOKWI_SIM_FLOW 0
#endif

// --- Constantes Físicas e Hidráulicas ---
constexpr float EFICIENCIA_GOTEJO        = 0.88f;
constexpr float DEFAULT_SF1_PPL          = 450.0f;
constexpr float MIN_FLOW_DRY_PIPE_LPM    = 0.35f;
constexpr float MAX_FLOW_BURST_LPM       = 16.0f;
constexpr uint32_t MAX_VALVE_MS          = 180UL * 60UL * 1000UL;
constexpr uint8_t CONSOLE_LOG_CAP        = 22;

const float CLIMA_SERIDO_ET0[12] = { 5.8f, 5.4f, 5.0f, 4.6f, 4.2f, 3.9f, 4.2f, 5.0f, 5.9f, 6.4f, 6.5f, 6.2f };

// ==============================================================================
// 1. ESTRUTURAS DE ESTADO (S.A.B.I.Á. + L.U.Z.I.A. + HARDWARE)
// ==============================================================================
struct ZoneModel {
    uint8_t id;
    uint8_t relayPin;
    bool enabled;
    float area_m2;
    float fw;
    float flow_lpm;
    float flow_baseline_lpm;
    float hose_L;
    uint16_t dap;
    uint16_t days[4];
    float kc[3];
    float zr[2];
    float p;
    float cover;
    float ky[5];
    uint8_t late_days;
    float late_rep;
    bool mulch;
    int8_t fine_pct;
    float Dr_mm;
    float planned_L;
    float planned_morning_L;
    float planned_evening_L;
    float delivered_today_L;
};

ZoneModel zones[2] = {
    { 1, PIN_RELAY_2_ZONE_1, false, 128.0f, 0.35f, 2.8f, 2.8f, 12.2f, 1, {20,25,25,10}, {0.50f,1.05f,0.85f}, {0.15f,0.60f}, 0.45f, 0.80f, {0.2f,0.4f,1.15f,0.75f,0.2f}, 0, 1.0f, false, 0, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f },
    { 2, PIN_RELAY_3_ZONE_2, false, 158.0f, 0.35f, 3.2f, 3.2f, 14.9f, 1, {20,25,33,10}, {0.45f,1.00f,0.70f}, {0.15f,0.80f}, 0.40f, 0.75f, {0.4f,0.6f,1.10f,0.80f,0.3f}, 10, 0.45f, false, 0, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f }
};

struct LuziaRoutine {
    bool active;
    bool isSpecificDate;     // false = recorrente semanal/diária, true = janela de data específica
    uint8_t daysMask;        // bit 0 = Dom .. bit 6 = Sáb (0x7F = todos os dias)
    uint16_t openMin;        // minutos desde 00:00
    uint16_t closeMin;       // minutos desde 00:00
    uint32_t dateOpenYmd;    // YYYYMMDD (p/ tipo data específica ou dataInicio)
    uint32_t dateCloseYmd;   // YYYYMMDD (p/ tipo data específica ou dataFim)
};

constexpr uint8_t MAX_LUZIA_ROUTINES = 8;

struct LuziaChannel {
    uint8_t relayNum;        // 5, 6, 7, 8
    uint8_t pin;             // GPIOs 19, 23, 25, 5
    String nickname;
    uint8_t mode;            // 0 = auto, 1 = manual_on, 2 = manual_off
    bool currentOn;
    uint8_t routineCount;
    LuziaRoutine routines[MAX_LUZIA_ROUTINES];
};

LuziaChannel luziaChannels[4] = {
    { 5, PIN_RELAY_5_LUZIA_1, "", 0, false, 0, {} },
    { 6, PIN_RELAY_6_LUZIA_2, "", 0, false, 0, {} },
    { 7, PIN_RELAY_7_LUZIA_3, "", 0, false, 0, {} },
    { 8, PIN_RELAY_8_LUZIA_4, "", 0, false, 0, {} }
};
bool luziaMasterEnabled = true;

// --- Estado Global Hidráulico e Configurável ---
float soil_taw_mm_m          = 100.0f;
float daily_quota_L          = 2000.0f;
float tank_capacity_L        = 1000.0f;
float tank_reserve_L         = 300.0f;  // Reserva mínima do gado (intocável pela automação!)
float tank_reserve_pct       = 30.0f;
float fallback_tank_L        = 850.0f;
float filter_health_pct      = 98.0f;
bool cattleReserveHold       = false;
float today_et0_mm           = 5.8f;
float today_tmax_c           = 33.5f;
float today_rain_mm          = 0.0f;
uint8_t today_rain_prob      = 10;
uint16_t dawn_start_min      = 240; // 04:00
uint16_t evening_start_min   = 960; // 16:00

bool useMasterValve          = true;  // Relé 1 (GPIO 4)
bool usePressurePump12v      = false; // Relé 4 (GPIO 18) — reservado p/ bomba futura
bool physicalButtonsEnabled  = false; // Botões físicos desconectados no primeiro deploy
bool simFlowBenchMode        = (WOKWI_SIM_FLOW != 0);

bool isPaused                = false;
bool pauseIndefinite         = false;
uint32_t pauseUntilMs        = 0;
uint8_t boostPct             = 0;
uint32_t boostUntilMs        = 0;

int8_t activeZoneIdx         = -1;    // -1 = nenhuma, 0 = Z1, 1 = Z2
bool activeIsManual          = false;
float activeTargetLiters     = 0.0f;
float activeStartLiters      = 0.0f;
uint32_t activeStartMs       = 0;
float queueLiters[2]         = { 0.0f, 0.0f };
bool queueIsManual[2]        = { false, false };

float autoDeliveredTodayL    = 0.0f;
float manualDeliveredTodayL  = 0.0f;
float externalUnmeteredL     = 0.0f;
bool externalFlowDetected    = false;

// Controle de execução única diária dos turnos automáticos
uint32_t lastRolloverYmd     = 0;
uint32_t lastMorningTurnYmd  = 0;
uint32_t lastEveningTurnYmd  = 0;

// --- Sensor de Vazão Hall SF1 & Assistente de Calibração ---
volatile uint32_t sf1Pulses           = 0;
volatile uint32_t sf1TotalPulsesBoot  = 0;
float sf1PulsesPerLiter      = DEFAULT_SF1_PPL;
float currentFlowLpm         = 0.0f;
uint32_t lastFlowCalcMs      = 0;
uint32_t dryPipeStartMs      = 0;
uint32_t burstStartMs        = 0;
bool hydraulicLockAlert      = false;
String lastAlertMsg          = "OK";

bool flowCalibActive         = false;
bool flowCalibOpenedMaster   = false;
uint32_t flowCalibPulses     = 0;
uint32_t flowCalibFirstMs    = 0;
uint32_t flowCalibLastMs     = 0;

// Teste Opcional de Prova Real de Vazão (corte exato por interrupção de hardware na Válvula Mestre)
volatile bool flowTestActive         = false;
volatile bool flowTestDoneFlag       = false;
bool flowTestCompletedUi             = false;
volatile uint32_t flowTestPulses     = 0;
volatile uint32_t flowTestTargetPls  = 0;
float flowTestTargetLiters           = 0.0f;
uint32_t flowTestLastActivityMs      = 0;

void IRAM_ATTR onSf1Pulse() {
    sf1Pulses++;
    sf1TotalPulsesBoot++;
    if (flowTestActive) {
        uint32_t p = flowTestPulses + 1;
        flowTestPulses = p;
        if (p >= flowTestTargetPls) {
            digitalWrite(PIN_RELAY_1_MASTER, RELAY_OFF);
            flowTestActive = false;
            flowTestDoneFlag = true;
        }
    }
}

// --- Sensor Ultrassônico à Prova d'Água (JSN-SR04T / AJ-SR04M) ---
bool ultraEnabled            = true;
bool ultraLearnBottom        = false; // Modo passivo liga/desliga de aferição do fundo!
float ultraTopFullCm         = 24.0f; // Distância sensor -> água 100% cheia (>=22cm zona morta)
float ultraBottomEmptyCm     = 95.0f; // Distância sensor -> fundo seco 0% (caixa 1.000 L padrão)
float ultraLastValidCm       = -1.0f;
bool ultraHasValidEcho       = false;
bool ultraLidOpenAnomaly     = false;
uint32_t lastUltraReadMs     = 0;
float ultraStableWindow[6]   = { 0 };
uint8_t ultraStableCount     = 0;

// --- Buzzer Ativo 5V Suave (PWM 24 kHz + Micro-Chirps) ---
// 0 = Ativo Suave (PWM 24 kHz + Canto do Sabiá), 1 = Passivo Melódico, 2 = Mudo
uint8_t buzzerMode           = 0;
uint8_t buzzerVolumePct      = 35;
bool buzzerNightMute         = true;
constexpr uint8_t BUZZER_PWM_CH = 4;

// --- Segurança, Rede Local NFC, MQTT e Telegram ---
String storedPinHash         = "c067fb43df275f02bd913cc4dc54fe6ed807cab486577ae4c7e0bd4f18bbce9b";
String wifiSsid              = "";
String wifiPass              = "";
String staticIpStr           = "";
String staticGwStr           = "";
String staticMaskStr         = "255.255.255.0";
String mdnsHost              = "irriga";
bool emergencyApEnabled      = true;
bool softApActive            = false;
uint32_t wifiDisconnectedMs  = 0;
uint32_t wifiConnectedAtMs   = 0;
uint32_t pendingWifiReconnMs = 0;
bool staticIpGwVerified      = false;
uint8_t staticIpGwFails      = 0;
uint32_t lastGwCheckMs       = 0;
uint32_t bootBtnDownMs       = 0;
bool bootBtnHandled          = false;
String serialCmdBuf          = "";

String tgToken               = "";
String tgChatId              = "";
uint32_t lastTgAlertMs       = 0;

WebServer server(80);
DNSServer dnsServer;
Preferences prefs;

const char* MQTT_SERVER       = "broker.hivemq.com";
const int   MQTT_PORT         = 1883;
const char* MQTT_TOPIC_CMD    = "irriga-ai/ceo-hugovinicius/cmd";
const char* MQTT_TOPIC_STATUS = "irriga-ai/ceo-hugovinicius/status";
const char* MQTT_TOPIC_PLAN   = "irriga-ai/ceo-hugovinicius/plan";

WiFiClient espMqttClient;
PubSubClient mqttClient(espMqttClient);
uint32_t lastMqttReconnectMs = 0;
uint32_t lastMqttStatusPubMs = 0;
uint32_t lastWifiAttemptMs   = 0;

// --- Buffer Circular de Logs do Console Presencial/Web ---
String consoleLogs[CONSOLE_LOG_CAP];
uint8_t consoleLogHead       = 0;
uint8_t consoleLogCount      = 0;

// --- Protótipos ---
void logConsole(const String& tag, const String& msg);
void fecharTodasValvulas();
void abrirZonaFila(uint8_t idx, float litrosAlvo, bool ehManual);
void despacharFilaSeOcioso();
void recalcularPlanoDoDia();
void publicarStatusMqtt();
void atualizarLuzia();
bool relogioValido(struct tm& ti);
bool ipRespondeArp(IPAddress ip, uint16_t waitMs = 300);
bool escolherIpFixoSeguroAuto(IPAddress& outIp, IPAddress& outGw, IPAddress& outMask);
void resetarWifiParaApEmergencia(const char* origem);
void reverterParaDhcpAutomatico(const char* motivo);

// ==============================================================================
// 2. RELÓGIO NTP / EPOCH E CONSOLE LOGS
// ==============================================================================
static inline float clampf(float v, float a, float b) { return v < a ? a : (v > b ? b : v); }
static inline float lerpf(float a, float b, float t) { return a + (b - a) * clampf(t, 0.0f, 1.0f); }
static inline float chuvaEfetiva(float mm) { return mm > 2.0f ? 0.8f * (mm - 2.0f) : 0.0f; }

bool relogioValido(struct tm& ti) {
    time_t nowSec = time(nullptr);
    if (nowSec < 1700000000L) return false;
    localtime_r(&nowSec, &ti);
    return (ti.tm_year + 1900) >= 2024;
}

uint32_t tmParaYmd(const struct tm& ti) {
    return uint32_t(ti.tm_year + 1900) * 10000UL + uint32_t(ti.tm_mon + 1) * 100UL + uint32_t(ti.tm_mday);
}

String stringHorarioAtual() {
    struct tm ti;
    if (relogioValido(ti)) {
        char buf[16];
        snprintf(buf, sizeof(buf), "%02d:%02d:%02d", ti.tm_hour, ti.tm_min, ti.tm_sec);
        return String(buf);
    }
    uint32_t s = millis() / 1000UL;
    char buf[16];
    snprintf(buf, sizeof(buf), "+%02lu:%02lu:%02lu", (unsigned long)((s / 3600) % 100), (unsigned long)((s / 60) % 60), (unsigned long)(s % 60));
    return String(buf);
}

void sincronizarEpochExterno(long epochSec) {
    if (epochSec < 1700000000L) return;
    time_t cur = time(nullptr);
    // Atualiza o relógio interno se ainda não houver NTP ou se diferir em mais de 90s
    if (cur < 1700000000L || labs((long)cur - epochSec) > 90L) {
        struct timeval tv = { .tv_sec = (time_t)epochSec, .tv_usec = 0 };
        settimeofday(&tv, nullptr);
        logConsole("RTC", "Relogio sincronizado (" + stringHorarioAtual() + ")");
    }
}

void logConsole(const String& tag, const String& msg) {
    String line = "[" + stringHorarioAtual() + "] [" + tag + "] " + msg;
    Serial.println(line);
    consoleLogs[consoleLogHead] = line;
    consoleLogHead = (consoleLogHead + 1) % CONSOLE_LOG_CAP;
    if (consoleLogCount < CONSOLE_LOG_CAP) consoleLogCount++;
}

// ==============================================================================
// 3. MOTOR SONORO SUAVE ("CANTO DO SABIÁ" — BUZZER ATIVO 5V PWM 24 kHz)
// ==============================================================================
enum SoundEvent : uint8_t {
    SND_BOOT = 0,
    SND_CLICK,
    SND_WATER_START,
    SND_PAUSE,
    SND_CALIB_OK,
    SND_ALERT_URGENT
};

void buzzerAttachCarrier(uint32_t freqHz) {
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
    ledcAttach(PIN_BUZZER, freqHz, 8);
    ledcWrite(PIN_BUZZER, 0);
#else
    ledcSetup(BUZZER_PWM_CH, freqHz, 8);
    ledcAttachPin(PIN_BUZZER, BUZZER_PWM_CH);
    ledcWrite(BUZZER_PWM_CH, 0);
#endif
}

void buzzerSetDuty(uint8_t duty) {
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
    ledcWrite(PIN_BUZZER, duty);
#else
    ledcWrite(BUZZER_PWM_CH, duty);
#endif
}

void buzzerPlayTonePassivo(uint16_t freqHz, uint16_t durMs) {
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
    ledcWriteTone(PIN_BUZZER, freqHz);
    delay(durMs);
    ledcWriteTone(PIN_BUZZER, 0);
    ledcWrite(PIN_BUZZER, 0);
#else
    ledcWriteTone(BUZZER_PWM_CH, freqHz);
    delay(durMs);
    ledcWriteTone(BUZZER_PWM_CH, 0);
    ledcWrite(BUZZER_PWM_CH, 0);
#endif
}

// Pulso suave com envelope PWM 24 kHz para Buzzer Ativo 5V (sem ataque seco assustador)
void chirpAtivoSuave(uint16_t durMs, uint8_t volPct) {
    uint8_t peak = (uint8_t)clampf((float(volPct) / 100.0f) * 215.0f, 18.0f, 235.0f);
    // Ataque suave (3 ms)
    buzzerSetDuty(peak / 3);
    delay(2);
    buzzerSetDuty((peak * 2) / 3);
    delay(2);
    // Sustentação curta controlada
    buzzerSetDuty(peak);
    if (durMs > 8) delay(durMs - 8);
    // Decaimento suave (4 ms)
    buzzerSetDuty(peak / 2);
    delay(2);
    buzzerSetDuty(peak / 4);
    delay(2);
    buzzerSetDuty(0);
}

bool horarioSilencioNoturno() {
    if (!buzzerNightMute) return false;
    struct tm ti;
    if (!relogioValido(ti)) return false;
    return (ti.tm_hour >= 21 || ti.tm_hour < 6);
}

void tocarSom(SoundEvent ev, bool forcarMesmoNoite = false) {
    if (buzzerMode == 2) return; // Mudo
    if (!forcarMesmoNoite && ev != SND_ALERT_URGENT && horarioSilencioNoturno()) return;

    uint8_t v = (uint8_t)clampf(buzzerVolumePct, 10, 100);

    if (buzzerMode == 0) {
        // Modo Padrão: Buzzer Ativo 5V com PWM 24 kHz + Micro-Chirps "Canto do Sabiá"
        buzzerAttachCarrier(24000);
        switch (ev) {
            case SND_BOOT:
                chirpAtivoSuave(14, max<uint8_t>(15, v - 10)); delay(45);
                chirpAtivoSuave(18, v);                        delay(45);
                chirpAtivoSuave(30, min<uint8_t>(90, v + 10));
                break;
            case SND_CLICK:
                chirpAtivoSuave(12, v);
                break;
            case SND_WATER_START:
                chirpAtivoSuave(15, v); delay(55);
                chirpAtivoSuave(24, min<uint8_t>(85, v + 8));
                break;
            case SND_PAUSE:
                chirpAtivoSuave(26, v); delay(65);
                chirpAtivoSuave(14, max<uint8_t>(15, v - 12));
                break;
            case SND_CALIB_OK:
                chirpAtivoSuave(13, v); delay(35);
                chirpAtivoSuave(13, v); delay(35);
                chirpAtivoSuave(34, min<uint8_t>(90, v + 12));
                break;
            case SND_ALERT_URGENT:
                for (int i = 0; i < 3; i++) {
                    chirpAtivoSuave(85, min<uint8_t>(95, v + 35));
                    if (i < 2) delay(75);
                }
                break;
        }
        buzzerSetDuty(0);
    } else if (buzzerMode == 1) {
        // Modo Alternativo: Buzzer Passivo Melódico (notas musicais quentes 523–784 Hz)
        switch (ev) {
            case SND_BOOT:
                buzzerPlayTonePassivo(523, 65); delay(25);
                buzzerPlayTonePassivo(659, 65); delay(25);
                buzzerPlayTonePassivo(784, 95);
                break;
            case SND_CLICK:
                buzzerPlayTonePassivo(659, 35);
                break;
            case SND_WATER_START:
                buzzerPlayTonePassivo(587, 55); delay(25);
                buzzerPlayTonePassivo(784, 80);
                break;
            case SND_PAUSE:
                buzzerPlayTonePassivo(659, 60); delay(30);
                buzzerPlayTonePassivo(523, 80);
                break;
            case SND_CALIB_OK:
                buzzerPlayTonePassivo(523, 50); delay(20);
                buzzerPlayTonePassivo(659, 50); delay(20);
                buzzerPlayTonePassivo(784, 50); delay(20);
                buzzerPlayTonePassivo(1047, 100);
                break;
            case SND_ALERT_URGENT:
                for (int i = 0; i < 3; i++) {
                    buzzerPlayTonePassivo(880, 120); delay(60);
                }
                break;
        }
        buzzerAttachCarrier(24000);
    }
}

// ==============================================================================
// 4. SENSOR ULTRASSÔNICO À PROVA D'ÁGUA + CALIBRAÇÃO PASSIVA DO FUNDO
// ==============================================================================
float medirPulsoUltrassonicoCm() {
    digitalWrite(PIN_ULTRA_TRIG, LOW);
    delayMicroseconds(4);
    digitalWrite(PIN_ULTRA_TRIG, HIGH);
    delayMicroseconds(15); // JSN-SR04T recomenda pulso >= 10-15 us
    digitalWrite(PIN_ULTRA_TRIG, LOW);

    unsigned long dur = pulseIn(PIN_ULTRA_ECHO, HIGH, 26000UL); // timeout ~4.4m
    if (dur < 900UL || dur > 25000UL) return -1.0f; // <15cm (zona morta) ou sem eco
    return (float(dur) * 0.0343f) * 0.5f;
}

void atualizarUltrassonicoCaixa() {
    if (!ultraEnabled) return;
    uint32_t now = millis();
    if (lastUltraReadMs != 0 && (now - lastUltraReadMs < 3000UL)) return;
    lastUltraReadMs = now;

    // Coleta até 5 amostras rápidas e extrai a mediana válida (elimina reflexos espúrios na parede da caixa)
    float vals[5];
    uint8_t n = 0;
    for (int i = 0; i < 5; i++) {
        float cm = medirPulsoUltrassonicoCm();
        if (cm >= 16.0f && cm <= 420.0f) {
            vals[n++] = cm;
        }
        if (i < 4) delay(12);
    }

    if (n < 2) {
        // Eco perdido (sensor ainda desconectado na bancada ou tampa levantada apontando p/ o céu)
        if (ultraHasValidEcho) {
            ultraLidOpenAnomaly = true;
        }
        return;
    }

    // Ordena para obter a mediana
    for (uint8_t i = 0; i < n; i++) {
        for (uint8_t j = i + 1; j < n; j++) {
            if (vals[j] < vals[i]) { float t = vals[i]; vals[i] = vals[j]; vals[j] = t; }
        }
    }
    float medCm = vals[n / 2];

    // Filtro Anti-Tampa Aberta: salto brusco > 22 cm em 3 segundos ou leitura além do fundo + margem
    if (!ultraLearnBottom && ultraHasValidEcho && ultraLastValidCm > 0.0f) {
        if (medCm > ultraBottomEmptyCm + 20.0f || fabsf(medCm - ultraLastValidCm) > 22.0f) {
            if (!ultraLidOpenAnomaly) {
                ultraLidOpenAnomaly = true;
                logConsole("CAIXA", "Salto brusco no ultrassom (" + String(medCm, 1) + "cm) ignorado (possivel tampa aberta)");
            }
            return;
        }
    }

    ultraLidOpenAnomaly = false;
    ultraHasValidEcho = true;
    // Suavização exponencial leve para leitura firme
    ultraLastValidCm = (ultraLastValidCm < 0.0f) ? medCm : (0.70f * ultraLastValidCm + 0.30f * medCm);

    // Modo Passivo de Aprendizado do Fundo da Caixa (quando ligado pelo usuário):
    // Exige 6 leituras medianas consecutivas estáveis (±2.0 cm entre si) antes de gravar novo fundo!
    if (ultraLearnBottom) {
        ultraStableWindow[ultraStableCount % 6] = medCm;
        if (ultraStableCount < 6) ultraStableCount++;
        if (ultraStableCount >= 6) {
            float mn = ultraStableWindow[0], mx = ultraStableWindow[0], sum = 0.0f;
            for (int k = 0; k < 6; k++) {
                mn = min(mn, ultraStableWindow[k]);
                mx = max(mx, ultraStableWindow[k]);
                sum += ultraStableWindow[k];
            }
            float avg = sum / 6.0f;
            if ((mx - mn) <= 2.2f && avg >= 35.0f && avg <= 330.0f) {
                if (avg > ultraBottomEmptyCm + 0.8f) {
                    ultraBottomEmptyCm = avg;
                    prefs.putFloat("ul_bot", ultraBottomEmptyCm);
                    logConsole("CALIB", "Novo fundo real da caixa aprendido e salvo: " + String(ultraBottomEmptyCm, 1) + " cm");
                }
            }
        }
    } else {
        ultraStableCount = 0;
    }
}

float lerCaixaLitros() {
    if (!ultraEnabled || !ultraHasValidEcho || ultraLastValidCm < 0.0f) {
        return fallback_tank_L;
    }
    float topo = max(18.0f, ultraTopFullCm);
    float fundo = max(topo + 15.0f, ultraBottomEmptyCm);
    float alturaUtil = fundo - topo;
    float lamina = clampf(fundo - ultraLastValidCm, 0.0f, alturaUtil);
    return (lamina / alturaUtil) * tank_capacity_L;
}

// ==============================================================================
// 5. TELEGRAM DE EMERGÊNCIA DIRETO DO ESP32
// ==============================================================================
void enviarTelegramEmergencia(const String& motivo) {
    if (tgToken.length() < 10 || tgChatId.length() < 3 || WiFi.status() != WL_CONNECTED) return;
    uint32_t now = millis();
    if (lastTgAlertMs != 0 && (now - lastTgAlertMs < 900000UL)) return;
    lastTgAlertMs = now;

    WiFiClientSecure client;
    client.setInsecure();
    HTTPClient https;
    String url = "https://api.telegram.org/bot" + tgToken + "/sendMessage";
    if (https.begin(client, url)) {
        https.addHeader("Content-Type", "application/json");
        JsonDocument doc;
        doc["chat_id"] = tgChatId;
        doc["text"] = "🚨 *ALERTA URGENTE DO SABIÁ (ESP32)* 🚨\n" + motivo + "\n\n🛡️ *As válvulas do S.A.B.I.Á. foram fechadas imediatamente por segurança.*";
        doc["parse_mode"] = "Markdown";
        String payload;
        serializeJson(doc, payload);
        https.POST(payload);
        https.end();
        logConsole("TELEGRAM", "Alerta de emergencia enviado ao grupo");
    }
}

// ==============================================================================
// 6. MOTOR AGRONÔMICO FAO-56 E CONTROLE HIDRÁULICO (S.A.B.I.Á. RELÉS 1–4)
// ==============================================================================
void calcularZonaFao56(ZoneModel &z, float &outTaw, float &outRaw, float &outEtc, float &outKy, float &outRep) {
    uint16_t Li = max<uint16_t>(1, z.days[0]), Ld = max<uint16_t>(1, z.days[1]);
    uint16_t Lm = max<uint16_t>(1, z.days[2]), Ll = max<uint16_t>(1, z.days[3]);
    uint16_t ciclo = Li + Ld + Lm + Ll;
    uint16_t d = (uint16_t)clampf(z.dap, 1, ciclo);
    float kc = z.kc[0];
    uint8_t fase = 0;
    if (d <= Li) { kc = z.kc[0]; fase = 0; }
    else if (d <= Li + Ld) { kc = lerpf(z.kc[0], z.kc[1], float(d - Li) / float(Ld)); fase = 1; }
    else if (d <= Li + Ld + Lm) { kc = z.kc[1]; fase = (d - Li - Ld) <= uint16_t(Lm * 0.45f) ? 2 : 3; }
    else { kc = lerpf(z.kc[1], z.kc[2], float(d - Li - Ld - Lm) / float(Ll)); fase = 4; }

    float cob = lerpf(0.12f, z.cover, float(d - 1) / float(Li + Ld + Lm * 0.3f));
    float kr = clampf(0.15f + cob, 0.22f, 1.0f);
    float fPalhada = z.mulch ? (fase <= 1 ? 0.85f : 0.92f) : 1.0f;
    float zr = lerpf(z.zr[0], z.zr[1], float(d - 1) / float(Li + Ld));

    outTaw = soil_taw_mm_m * zr * z.fw;
    outRaw = z.p * outTaw;
    outEtc = today_et0_mm * kc * kr * fPalhada * (1.0f + float(z.fine_pct) / 100.0f);
    outKy  = z.ky[fase];
    bool retaFinal = (z.late_days > 0 && z.dap > (ciclo - z.late_days));
    outRep = retaFinal ? z.late_rep : 1.0f;
}

void recalcularPlanoDoDia() {
    float multBoost = (boostPct > 0 && millis() < boostUntilMs) ? (1.0f + float(boostPct) / 100.0f) : 1.0f;
    float ky[2] = { 0.5f, 0.5f };
    float reqL[2] = { 0.0f, 0.0f };
    float repArr[2] = { 1.0f, 1.0f };

    for (int i = 0; i < 2; i++) {
        ZoneModel &z = zones[i];
        if (!z.enabled) {
            z.planned_L = 0; z.planned_morning_L = 0; z.planned_evening_L = 0;
            continue;
        }
        float taw, raw, etc, kyi, rep;
        calcularZonaFao56(z, taw, raw, etc, kyi, rep);
        ky[i] = kyi;
        repArr[i] = rep;
        float chuvaConf = chuvaEfetiva(today_rain_mm) * (today_rain_prob >= 75 ? 0.30f : 0.0f);
        float liqMm = max(0.0f, etc - chuvaConf) * rep;
        reqL[i] = (liqMm >= 0.15f) ? (liqMm * z.area_m2 / EFICIENCIA_GOTEJO * multBoost) : 0.0f;
    }

    float tankL = lerCaixaLitros();
    float resL  = max(0.0f, tank_reserve_L);
    bool caixaComReposicao = daily_quota_L > max(1.0f, tank_capacity_L - resL);
    float dispL = (tankL <= resL && resL > 0.0f)
        ? 0.0f
        : (caixaComReposicao ? daily_quota_L : max(0.0f, min(daily_quota_L, tankL - resL)));
    float tot   = reqL[0] + reqL[1];

    if (tot <= dispL || tot < 1.0f) {
        zones[0].planned_L = reqL[0];
        zones[1].planned_L = reqL[1];
    } else {
        float piso = min(0.45f, dispL / tot);
        float a0 = reqL[0] * piso, a1 = reqL[1] * piso;
        float resto = max(0.0f, dispL - (a0 + a1));
        if (ky[0] >= ky[1]) {
            float add0 = min(reqL[0] - a0, resto); a0 += add0; resto -= add0;
            a1 += min(reqL[1] - a1, resto);
        } else {
            float add1 = min(reqL[1] - a1, resto); a1 += add1; resto -= add1;
            a0 += min(reqL[0] - a0, resto);
        }
        zones[0].planned_L = a0;
        zones[1].planned_L = a1;
    }

    for (int i = 0; i < 2; i++) {
        if (repArr[i] <= 0.35f) {
            zones[i].planned_morning_L = zones[i].planned_L;
            zones[i].planned_evening_L = 0.0f;
        } else {
            zones[i].planned_morning_L = zones[i].planned_L * 0.60f;
            zones[i].planned_evening_L = zones[i].planned_L * 0.40f;
        }
    }
}

// Fecha exclusivamente as válvulas e bomba do S.A.B.I.Á. (Relés 1 a 4), sem interferir no L.U.Z.I.A. (Relés 5 a 8)
void fecharTodasValvulas() {
    if (usePressurePump12v && digitalRead(PIN_RELAY_4_PUMP_12V) == RELAY_ON) {
        digitalWrite(PIN_RELAY_4_PUMP_12V, RELAY_OFF);
        delay(120); // Despressuriza suavemente antes de fechar as solenoides (anti-golpe de aríete)
    } else {
        digitalWrite(PIN_RELAY_4_PUMP_12V, RELAY_OFF);
    }
    digitalWrite(PIN_RELAY_2_ZONE_1, RELAY_OFF);
    digitalWrite(PIN_RELAY_3_ZONE_2, RELAY_OFF);
    digitalWrite(PIN_RELAY_1_MASTER, RELAY_OFF);
    activeZoneIdx = -1;
    activeIsManual = false;
    dryPipeStartMs = 0;
    burstStartMs = 0;
}

void abrirZonaFila(uint8_t idx, float litrosAlvo, bool ehManual) {
    if (idx > 1 || litrosAlvo < 1.5f || hydraulicLockAlert || flowCalibActive || flowTestActive) return;
    // Regra de Ouro da Reserva do Gado (300 L): automação NUNCA abre se a caixa estiver no limite da reserva!
    // Se for intervenção manual humana (ehManual == true), permite operar normalmente.
    if (!ehManual && tank_reserve_L > 0.0f && lerCaixaLitros() <= (tank_reserve_L + 10.0f)) {
        queueLiters[idx] += litrosAlvo;
        queueIsManual[idx] = false;
        cattleReserveHold = true;
        return;
    }
    if (!ehManual) cattleReserveHold = false;
    // Fecha primeiro a outra zona (anti-colisão estrita no filtro único 120 Mesh)
    digitalWrite(PIN_RELAY_2_ZONE_1, idx == 0 ? RELAY_ON : RELAY_OFF);
    digitalWrite(PIN_RELAY_3_ZONE_2, idx == 1 ? RELAY_ON : RELAY_OFF);
    digitalWrite(PIN_RELAY_1_MASTER, useMasterValve ? RELAY_ON : RELAY_OFF);
    if (usePressurePump12v) {
        delay(120); // Garante solenoide aberta antes da bomba 12V partir
        digitalWrite(PIN_RELAY_4_PUMP_12V, RELAY_ON);
    } else {
        digitalWrite(PIN_RELAY_4_PUMP_12V, RELAY_OFF);
    }

    activeZoneIdx      = idx;
    activeIsManual     = ehManual;
    activeTargetLiters = litrosAlvo;
    activeStartLiters  = zones[idx].delivered_today_L;
    activeStartMs      = millis();
    dryPipeStartMs     = 0;
    burstStartMs       = 0;

    tocarSom(SND_WATER_START);
    logConsole("SABIA", String("Abriu Zona ") + String(idx + 1) + " (" + String(litrosAlvo, 0) + " L" + (ehManual ? " override" : " turno auto") + ")");
}

void despacharFilaSeOcioso() {
    if (isPaused || hydraulicLockAlert || flowCalibActive || flowTestActive || activeZoneIdx >= 0) return;
    float nivelAtual = lerCaixaLitros();
    // Se a caixa estiver na reserva do gado (<= 300 L + histerese de 25 L p/ retomada), só despacha se for comando MANUAL do usuário!
    bool bloqueiaAutoPorReserva = (tank_reserve_L > 0.0f) && (cattleReserveHold ? (nivelAtual < tank_reserve_L + 25.0f) : (nivelAtual <= tank_reserve_L));
    if (!bloqueiaAutoPorReserva) cattleReserveHold = false;

    for (uint8_t i = 0; i < 2; i++) {
        if (queueLiters[i] >= 1.5f) {
            bool m = queueIsManual[i];
            if (!m && bloqueiaAutoPorReserva) {
                cattleReserveHold = true;
                continue;
            }
            float l = queueLiters[i];
            queueLiters[i] = 0.0f;
            queueIsManual[i] = false;
            abrirZonaFila(i, l, m);
            return;
        }
    }
}

void pausarSistema(uint32_t horas) {
    uint32_t now = millis();
    isPaused = true;
    pauseIndefinite = (horas == 0);
    pauseUntilMs = horas > 0 ? (now + horas * 3600UL * 1000UL) : 0;

    if (activeZoneIdx >= 0 && activeZoneIdx <= 1) {
        float entregue = zones[activeZoneIdx].delivered_today_L - activeStartLiters;
        float restante = max(0.0f, activeTargetLiters - entregue);
        if (restante >= 1.5f) {
            queueLiters[activeZoneIdx] += restante;
            queueIsManual[activeZoneIdx] = activeIsManual;
        }
    }
    fecharTodasValvulas();
    logConsole("SABIA", horas > 0 ? ("Pausado por " + String(horas) + "h") : "Pausado sem prazo");
}

void enfileirarOverrideFlex1Hora() {
    for (int i = 0; i < 2; i++) {
        ZoneModel &z = zones[i];
        float addLitros = 30.0f * max(0.5f, z.flow_lpm);
        if (activeZoneIdx == i) {
            activeTargetLiters += addLitros;
            activeIsManual = true;
        } else {
            queueLiters[i] += addLitros;
            queueIsManual[i] = true;
        }
    }
    isPaused = false;
    pauseIndefinite = false;
    logConsole("SABIA", "Override +1h Flex acionado (30m Z1 + 30m Z2)");
    despacharFilaSeOcioso();
}

// Agendador Autônomo dos 2 Turnos Diários (04:00 e 16:00/16:30) + Virada de Meia-Noite
void verificarTurnosAutonomosSabia() {
    struct tm ti;
    if (!relogioValido(ti)) return;
    uint32_t ymd = tmParaYmd(ti);
    uint16_t minDia = uint16_t(ti.tm_hour) * 60U + uint16_t(ti.tm_min);

    if (lastRolloverYmd == 0) {
        lastRolloverYmd = ymd;
        prefs.putUInt("last_ymd", lastRolloverYmd);
    } else if (ymd > lastRolloverYmd) {
        // Virada de meia-noite! Zera contadores diários e avança +1 DAP nas culturas ativas
        lastRolloverYmd = ymd;
        prefs.putUInt("last_ymd", lastRolloverYmd);
        zones[0].delivered_today_L = 0.0f;
        zones[1].delivered_today_L = 0.0f;
        autoDeliveredTodayL = 0.0f;
        manualDeliveredTodayL = 0.0f;
        externalUnmeteredL = 0.0f;
        for (int i = 0; i < 2; i++) {
            if (zones[i].enabled) zones[i].dap++;
        }
        recalcularPlanoDoDia();
        logConsole("SABIA", "Meia-noite: contadores zerados e +1 DAP aplicado");
    }

    // Turno 1: Manhã Cedo (janela 04:00..05:45)
    if (lastMorningTurnYmd != ymd && minDia >= dawn_start_min && minDia <= (dawn_start_min + 105)) {
        lastMorningTurnYmd = ymd;
        prefs.putUInt("turn_m_ymd", ymd);
        recalcularPlanoDoDia();
        bool enfileirou = false;
        for (int i = 0; i < 2; i++) {
            if (zones[i].enabled && zones[i].planned_morning_L >= 2.0f) {
                queueLiters[i] += zones[i].planned_morning_L;
                enfileirou = true;
            }
        }
        if (enfileirou) {
            logConsole("SABIA", "1o Turno Automatico (Manha) iniciado");
            despacharFilaSeOcioso();
        }
    }

    // Turno 2: Fim da Tarde (16:00 normal ou 16:30 se tmax >= 32.5 C)
    uint16_t tardeAlvo = (today_tmax_c >= 32.5f) ? max<uint16_t>(evening_start_min, 990) : evening_start_min;
    if (lastEveningTurnYmd != ymd && minDia >= tardeAlvo && minDia <= (tardeAlvo + 105)) {
        lastEveningTurnYmd = ymd;
        prefs.putUInt("turn_t_ymd", ymd);
        recalcularPlanoDoDia();
        bool enfileirou = false;
        for (int i = 0; i < 2; i++) {
            if (zones[i].enabled && zones[i].planned_evening_L >= 2.0f) {
                queueLiters[i] += zones[i].planned_evening_L;
                enfileirou = true;
            }
        }
        if (enfileirou) {
            logConsole("SABIA", "2o Turno Automatico (Tarde) iniciado");
            despacharFilaSeOcioso();
        }
    }
}

// ==============================================================================
// 7. MOTOR AUTÔNOMO L.U.Z.I.A. (RELÉS 5, 6, 7, 8 — ZERO IMPACTO NA COTA)
// ==============================================================================
bool rotinaLuziaEstaAtiva(const LuziaRoutine& r, const struct tm& ti, bool temRelogio) {
    if (!r.active || !temRelogio) return false;
    uint32_t ymdHoje = tmParaYmd(ti);
    uint16_t minAgora = uint16_t(ti.tm_hour) * 60U + uint16_t(ti.tm_min);

    if (r.isSpecificDate) {
        uint64_t stampAgora = uint64_t(ymdHoje) * 1440ULL + uint64_t(minAgora);
        uint64_t stampIni   = uint64_t(r.dateOpenYmd) * 1440ULL + uint64_t(r.openMin);
        uint64_t stampFim   = uint64_t(r.dateCloseYmd) * 1440ULL + uint64_t(r.closeMin);
        return (stampAgora >= stampIni && stampAgora < stampFim);
    }

    if (r.openMin == r.closeMin) return false;
    auto dentroLimites = [&](uint32_t ymdCheck) -> bool {
        if (r.dateOpenYmd > 0 && ymdCheck < r.dateOpenYmd) return false;
        if (r.dateCloseYmd > 0 && ymdCheck > r.dateCloseYmd) return false;
        return true;
    };

    uint8_t dowHoje = uint8_t(ti.tm_wday); // 0 = Dom .. 6 = Sáb
    if (r.openMin < r.closeMin) {
        return ((r.daysMask & (1 << dowHoje)) != 0) && dentroLimites(ymdHoje) && (minAgora >= r.openMin && minAgora < r.closeMin);
    } else {
        // Janela noturna atravessando meia-noite (ex: Lâmpada Externa 18:00 -> 05:30)
        if (minAgora >= r.openMin) {
            return ((r.daysMask & (1 << dowHoje)) != 0) && dentroLimites(ymdHoje);
        }
        if (minAgora < r.closeMin) {
            time_t ontemSec = time(nullptr) - 86400L;
            struct tm tiOntem;
            localtime_r(&ontemSec, &tiOntem);
            uint8_t dowOntem = uint8_t(tiOntem.tm_wday);
            uint32_t ymdOntem = tmParaYmd(tiOntem);
            return ((r.daysMask & (1 << dowOntem)) != 0) && dentroLimites(ymdOntem);
        }
        return false;
    }
}

void atualizarLuzia() {
    static uint32_t lastLuziaEvalMs = 0;
    uint32_t now = millis();
    if (now - lastLuziaEvalMs < 1000UL) return;
    lastLuziaEvalMs = now;

    struct tm ti;
    bool okClk = relogioValido(ti);

    for (int i = 0; i < 4; i++) {
        LuziaChannel &ch = luziaChannels[i];
        bool targetOn = false;
        if (luziaMasterEnabled) {
            if (ch.mode == 1) {
                targetOn = true;
            } else if (ch.mode == 2) {
                targetOn = false;
            } else {
                for (uint8_t r = 0; r < ch.routineCount; r++) {
                    if (rotinaLuziaEstaAtiva(ch.routines[r], ti, okClk)) {
                        targetOn = true;
                        break;
                    }
                }
            }
        }
        if (targetOn != ch.currentOn) {
            ch.currentOn = targetOn;
            digitalWrite(ch.pin, targetOn ? RELAY_ON : RELAY_OFF);
            String label = "Rele " + String(ch.relayNum) + (ch.nickname.length() ? (" (" + ch.nickname + ")") : "");
            logConsole("LUZIA", label + (targetOn ? " LIGADO" : " DESLIGADO"));
        }
    }
}

uint16_t parseHhmm(const char* s, uint16_t defVal = 0) {
    if (!s || strlen(s) < 3) return defVal;
    int h = atoi(s);
    const char* p = strchr(s, ':');
    int m = p ? atoi(p + 1) : 0;
    return uint16_t(clampf(h, 0, 23) * 60 + clampf(m, 0, 59));
}

uint32_t parseIsoYmd(const char* s) {
    if (!s || strlen(s) < 10) return 0;
    int y = atoi(s);
    int m = atoi(s + 5);
    int d = atoi(s + 8);
    if (y < 2024 || m < 1 || m > 12 || d < 1 || d > 31) return 0;
    return uint32_t(y) * 10000UL + uint32_t(m) * 100UL + uint32_t(d);
}

void aplicarConfigLuziaJson(JsonVariantConst lzObj, bool salvarNvs = true) {
    if (lzObj.isNull()) return;
    if (lzObj["ativo"].is<bool>()) luziaMasterEnabled = lzObj["ativo"].as<bool>();
    if (lzObj["reles"].is<JsonArrayConst>()) {
        JsonArrayConst arr = lzObj["reles"].as<JsonArrayConst>();
        for (JsonObjectConst ro : arr) {
            int rNum = ro["rele"] | 0;
            if (rNum < 5 || rNum > 8) continue;
            LuziaChannel &ch = luziaChannels[rNum - 5];
            if (ro["apelido"].is<const char*>()) ch.nickname = String(ro["apelido"].as<const char*>()).substring(0, 28);
            String modo = ro["modo"] | "auto";
            ch.mode = (modo == "manual_on") ? 1 : (modo == "manual_off" ? 2 : 0);

            if (ro["rotinas"].is<JsonArrayConst>()) {
                JsonArrayConst rts = ro["rotinas"].as<JsonArrayConst>();
                ch.routineCount = 0;
                for (JsonObjectConst rt : rts) {
                    if (ch.routineCount >= MAX_LUZIA_ROUTINES) break;
                    LuziaRoutine &dst = ch.routines[ch.routineCount++];
                    dst.active = rt["ativa"] | true;
                    String tipo = rt["tipo"] | "diaria";
                    dst.isSpecificDate = (tipo == "data");
                    dst.openMin  = parseHhmm(rt["abre"] | "18:00", 1080);
                    dst.closeMin = parseHhmm(rt["fecha"] | "06:00", 360);
                    if (dst.isSpecificDate) {
                        dst.dateOpenYmd  = parseIsoYmd(rt["dataAbre"] | "");
                        dst.dateCloseYmd = parseIsoYmd(rt["dataFecha"] | "");
                        if (dst.dateCloseYmd == 0) dst.dateCloseYmd = dst.dateOpenYmd;
                        dst.daysMask = 0x7F;
                    } else {
                        dst.dateOpenYmd  = parseIsoYmd(rt["dataInicio"] | "");
                        dst.dateCloseYmd = parseIsoYmd(rt["dataFim"] | "");
                        uint8_t mask = 0;
                        if (rt["dias"].is<JsonArrayConst>()) {
                            for (JsonVariantConst dv : rt["dias"].as<JsonArrayConst>()) {
                                int d = dv.as<int>();
                                if (d >= 0 && d <= 6) mask |= (1 << d);
                            }
                        }
                        dst.daysMask = mask ? mask : 0x7F;
                    }
                }
            }
        }
    }
    if (salvarNvs) {
        String serialized;
        serializeJson(lzObj, serialized);
        if (serialized.length() < 3600) {
            prefs.putString("luzia_json", serialized);
        }
    }
}

// ==============================================================================
// 8. BOTÕES FÍSICOS (DESATIVADOS POR PADRÃO + FILTRO ANTI-RUÍDO EMI 80 ms)
// ==============================================================================
struct BtnTracker {
    uint8_t pin;
    bool stableLevel;
    bool rawLast;
    uint32_t rawChangeMs;
    uint32_t downMs;
    bool longHandled;
};
BtnTracker btns[4] = {
    { PIN_BTN_PAUSE,       HIGH, HIGH, 0, 0, false },
    { PIN_BTN_WATER_NOW,   HIGH, HIGH, 0, 0, false },
    { PIN_BTN_WISH_RAIN,   HIGH, HIGH, 0, 0, false },
    { PIN_BTN_RAINED_HERE, HIGH, HIGH, 0, 0, false }
};
uint8_t rainClicksCount = 0;
uint32_t lastRainClickMs = 0;

void processarBotoesFisicos() {
    // Segurança para montagem sem botões soldados: ignora completamente picos EMI nos bornes abertos!
    if (!physicalButtonsEnabled) return;

    uint32_t now = millis();
    for (int i = 0; i < 4; i++) {
        bool raw = digitalRead(btns[i].pin);
        if (raw != btns[i].rawLast) {
            btns[i].rawLast = raw;
            btns[i].rawChangeMs = now;
        }
        // Exige 80 ms contínuos no mesmo nível lógico para rejeitar interferência das bobinas dos relés
        if ((now - btns[i].rawChangeMs) < 80UL) continue;

        if (raw != btns[i].stableLevel) {
            bool prev = btns[i].stableLevel;
            btns[i].stableLevel = raw;

            if (raw == LOW && prev == HIGH) {
                btns[i].downMs = now;
                btns[i].longHandled = false;
            } else if (raw == HIGH && prev == LOW) {
                if (!btns[i].longHandled) {
                    tocarSom(SND_CLICK, true);
                    if (i == 0) {
                        if (isPaused) { isPaused = false; pauseIndefinite = false; despacharFilaSeOcioso(); }
                        else { pausarSistema(2); }
                        publicarStatusMqtt();
                    } else if (i == 1) {
                        enfileirarOverrideFlex1Hora();
                        publicarStatusMqtt();
                    } else if (i == 2) {
                        boostPct = (boostPct == 0) ? 25 : (boostPct == 25 ? 50 : 0);
                        boostUntilMs = boostPct > 0 ? (now + 24UL * 3600UL * 1000UL) : 0;
                        recalcularPlanoDoDia();
                        publicarStatusMqtt();
                    } else if (i == 3) {
                        rainClicksCount = (now - lastRainClickMs < 4000UL) ? min<uint8_t>(3, rainClicksCount + 1) : 1;
                        lastRainClickMs = now;
                        float addMm = (rainClicksCount == 1) ? 5.0f : (rainClicksCount == 2 ? 10.0f : 15.0f);
                        today_rain_mm += addMm;
                        fecharTodasValvulas();
                        recalcularPlanoDoDia();
                        publicarStatusMqtt();
                    }
                }
            }
        } else if (raw == LOW && !btns[i].longHandled && i == 0 && (now - btns[i].downMs >= 3000UL)) {
            pausarSistema(0);
            btns[i].longHandled = true;
            tocarSom(SND_PAUSE, true);
            publicarStatusMqtt();
        }
    }
}

// ==============================================================================
// 9. MEDIÇÃO DE VAZÃO SF1, ASSISTENTE DE CALIBRAÇÃO E ISOLAMENTO ESTRITO DA COTA
// ==============================================================================
void atualizarSensorVazaoETravas() {
    uint32_t now = millis();
    if (now - lastFlowCalcMs < 1000UL) return;

    noInterrupts();
    uint32_t pulses = sf1Pulses;
    sf1Pulses = 0;
    interrupts();

    float dtSec = float(now - lastFlowCalcMs) / 1000.0f;
    lastFlowCalcMs = now;

    // 0. Modo Opcional de Prova Real de Vazão (corte automático na Válvula Mestre por ISR)
    if (flowTestDoneFlag) {
        flowTestDoneFlag = false;
        flowTestCompletedUi = true;
        tocarSom(SND_CALIB_OK, true);
        logConsole("PROVA", "Volume exato de " + String(flowTestTargetLiters, 2) + " L concluido e Valvula Mestre fechada!");
        publicarStatusMqtt();
    }
    if (flowTestActive) {
        if (pulses > 0) flowTestLastActivityMs = now;
        float litrosSeg = float(pulses) / max(10.0f, sf1PulsesPerLiter);
        currentFlowLpm = (litrosSeg / dtSec) * 60.0f;
        // Timeout de segurança: se passar 60s sem girar água (registro manual fechado), encerra e fecha Relé 1
        if (now - flowTestLastActivityMs > 60000UL) {
            flowTestActive = false;
            digitalWrite(PIN_RELAY_1_MASTER, RELAY_OFF);
            tocarSom(SND_PAUSE, true);
            logConsole("PROVA", "Teste encerrado por inatividade (60s sem fluxo no registro manual)");
        }
        return; // Jamais desconta da cota diária!
    }

    // 1. Modo Assistente de Calibração do Sensor de Vazão (Tê Manual + Balde/Garrafa)
    if (flowCalibActive) {
        if (pulses > 0) {
            if (flowCalibFirstMs == 0) flowCalibFirstMs = now;
            flowCalibLastMs = now;
            flowCalibPulses += pulses;
        }
        float litrosSeg = float(pulses) / max(10.0f, sf1PulsesPerLiter);
        currentFlowLpm = (litrosSeg / dtSec) * 60.0f;
        externalFlowDetected = false;
        return; // Jamais contabiliza na cota diária durante a calibração!
    }

    // 2. Conversão real de pulsos em litros (sem simulação fantasma em produção!)
    float litrosNoSegundo = float(pulses) / max(10.0f, sf1PulsesPerLiter);
    if (simFlowBenchMode && activeZoneIdx >= 0 && pulses == 0) {
        litrosNoSegundo = (zones[activeZoneIdx].flow_lpm / 60.0f) * dtSec;
    }
    currentFlowLpm = (litrosNoSegundo / dtSec) * 60.0f;

    // 3. Contabilização ESTRITA da Cota Diária:
    //    Só soma litros na cota quando uma das válvulas próprias do S.A.B.I.Á. (Zona 1 ou Zona 2) está aberta!
    if (activeZoneIdx >= 0) {
        externalFlowDetected = false;
        ZoneModel &z = zones[activeZoneIdx];
        z.delivered_today_L += litrosNoSegundo;
        if (activeIsManual) manualDeliveredTodayL += litrosNoSegundo;
        else                autoDeliveredTodayL   += litrosNoSegundo;

        z.Dr_mm = max(0.0f, z.Dr_mm - (litrosNoSegundo * EFICIENCIA_GOTEJO / max(1.0f, z.area_m2)));

        // Trava 0 (Exclusiva para Automação): Reserva Mínima do Gado (ex: 300 L em caixa de 1.000 L)
        // Se for intervenção manual humana (activeIsManual == true), NÃO trava pela reserva de 300 L!
        if (!activeIsManual && tank_reserve_L > 0.0f && lerCaixaLitros() <= tank_reserve_L) {
            float entregueAteAgora = z.delivered_today_L - activeStartLiters;
            float faltaL = max(0.0f, activeTargetLiters - entregueAteAgora);
            if (faltaL >= 1.5f) {
                queueLiters[activeZoneIdx] += faltaL;
                queueIsManual[activeZoneIdx] = false;
            }
            cattleReserveHold = true;
            fecharTodasValvulas();
            logConsole("CAIXA", "Reserva do gado (" + String(tank_reserve_L, 0) + " L) atingida: segurando rega automatica ate reposicao");
            publicarStatusMqtt();
            return;
        }

        // Autocalibração da vazão da zona após 3 minutos estáveis
        uint32_t elapsedMs = now - activeStartMs;
        if (elapsedMs > 180000UL && elapsedMs < 185000UL && currentFlowLpm > 0.6f && currentFlowLpm < 14.5f) {
            z.flow_lpm = 0.7f * z.flow_lpm + 0.3f * currentFlowLpm;
            if (z.flow_baseline_lpm <= 0.1f) z.flow_baseline_lpm = z.flow_lpm;
            filter_health_pct = clampf(100.0f * (z.flow_lpm / z.flow_baseline_lpm), 30.0f, 100.0f);
        }

        // Trava 1: Cano seco (< 0.35 L/min por 60s)
        if (currentFlowLpm < MIN_FLOW_DRY_PIPE_LPM) {
            if (dryPipeStartMs == 0) dryPipeStartMs = now;
            else if (now - dryPipeStartMs > 60000UL) {
                hydraulicLockAlert = true;
                lastAlertMsg = "TRAVA: CANO SECO";
                fecharTodasValvulas();
                tocarSom(SND_ALERT_URGENT, true);
                logConsole("ALERTA", "Trava acionada: Cano Seco (0 L/min por 60s)");
                enviarTelegramEmergencia("⚠️ *Cano Seco / Sem Água:* A válvula abriu mas o sensor SF1 registrou 0 L/min por 60 segundos.");
            }
        } else dryPipeStartMs = 0;

        // Trava 2: Mangueira rompida (> 16 L/min por 10s)
        if (currentFlowLpm > MAX_FLOW_BURST_LPM) {
            if (burstStartMs == 0) burstStartMs = now;
            else if (now - burstStartMs > 10000UL) {
                hydraulicLockAlert = true;
                lastAlertMsg = "TRAVA: VAZAMENTO";
                fecharTodasValvulas();
                tocarSom(SND_ALERT_URGENT, true);
                logConsole("ALERTA", "Trava acionada: Vazao excessiva (>16 L/min)");
                enviarTelegramEmergencia("⚠️ *Possível Rompimento / Vazamento:* Vazão acima de 16 L/min detectada.");
            }
        } else burstStartMs = 0;

        // Trava 3: Timeout máximo de segurança (180 min)
        if (elapsedMs > MAX_VALVE_MS) {
            hydraulicLockAlert = true;
            lastAlertMsg = "TRAVA: TIMEOUT 180m";
            fecharTodasValvulas();
            logConsole("ALERTA", "Timeout de 180 min atingido");
        }

        // Conclusão do volume alvo da zona atual -> avança fila anti-colisão
        if ((z.delivered_today_L - activeStartLiters) >= activeTargetLiters) {
            logConsole("SABIA", "Concluiu Zona " + String(z.id) + " (" + String(activeTargetLiters, 0) + " L entregues)");
            fecharTodasValvulas();
            despacharFilaSeOcioso();
        }
    } else {
        // Válvulas do S.A.B.I.Á. estão FECHADAS:
        // Se passar água pelo sensor (ex: registro PVC manual pós-sensor ou vazamento), mostra no Console mas NÃO desconta da cota!
        if (currentFlowLpm >= 0.35f) {
            if (!externalFlowDetected) {
                externalFlowDetected = true;
                logConsole("FLUXO", "Fluxo manual/externo detectado (" + String(currentFlowLpm, 1) + " L/m) - ignorado na cota");
            }
            externalUnmeteredL += litrosNoSegundo;
        } else {
            externalFlowDetected = false;
        }
        despacharFilaSeOcioso();
    }

    // Retomada automática após pausa temporária
    if (isPaused && !pauseIndefinite && now >= pauseUntilMs) {
        isPaused = false;
        logConsole("SABIA", "Pausa temporaria encerrada -> retomando piloto automatico");
        despacharFilaSeOcioso();
    }
}

// ==============================================================================
// 10. ATUALIZAÇÃO OVER-THE-AIR (OTA REMOTO HTTPS PULL — OUTRA CIDADE)
// ==============================================================================
bool executarOtaRemotoHttps(const String& urlFirmware, String& outMsg) {
    if (!urlFirmware.startsWith("http://") && !urlFirmware.startsWith("https://")) {
        outMsg = "URL invalida (use https://.../firmware.bin)";
        return false;
    }
    fecharTodasValvulas();
    logConsole("OTA", "Iniciando download OTA remoto: " + urlFirmware);
    publicarStatusMqtt();

    // Remove loopTask temporariamente do WDT de 10s durante a gravação da Flash (~15 a 45s)
    esp_task_wdt_delete(NULL);

    httpUpdate.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
    httpUpdate.rebootOnUpdate(false);

    t_httpUpdate_return ret;
    if (urlFirmware.startsWith("https://")) {
        WiFiClientSecure secClient;
        secClient.setInsecure();
        ret = httpUpdate.update(secClient, urlFirmware);
    } else {
        WiFiClient plainClient;
        ret = httpUpdate.update(plainClient, urlFirmware);
    }

    if (ret == HTTP_UPDATE_OK) {
        outMsg = "Firmware atualizado com sucesso! Reiniciando ESP32...";
        logConsole("OTA", outMsg);
        tocarSom(SND_CALIB_OK, true);
        publicarStatusMqtt();
        delay(600);
        ESP.restart();
        return true;
    } else {
        outMsg = "Falha OTA (" + String(httpUpdate.getLastError()) + "): " + httpUpdate.getLastErrorString();
        logConsole("OTA", outMsg);
        esp_task_wdt_add(NULL);
        return false;
    }
}

// ==============================================================================
// 11. PARSER UNIFICADO DE PLANOS E COMANDOS (HTTP LOCAL + MQTT NUVEM)
// ==============================================================================
void aplicarPlanoJson(JsonDocument& doc) {
    if (doc["epoch_s"].is<long>()) sincronizarEpochExterno(doc["epoch_s"].as<long>());
    if (doc["soil_taw_mm_m"].is<float>()) soil_taw_mm_m = doc["soil_taw_mm_m"].as<float>();
    if (doc["quota_L"].is<float>())       { daily_quota_L = doc["quota_L"].as<float>(); prefs.putFloat("quota_L", daily_quota_L); }
    if (doc["tank_L"].is<float>())        { tank_capacity_L = max(100.0f, doc["tank_L"].as<float>()); prefs.putFloat("tank_cap", tank_capacity_L); }
    if (doc["reserve_L"].is<float>()) {
        tank_reserve_L = clampf(doc["reserve_L"].as<float>(), 0.0f, tank_capacity_L);
        tank_reserve_pct = (100.0f * tank_reserve_L) / tank_capacity_L;
        prefs.putFloat("tank_resL", tank_reserve_L);
    } else if (doc["reserve_pct"].is<float>()) {
        tank_reserve_pct = doc["reserve_pct"].as<float>();
        tank_reserve_L = tank_capacity_L * (tank_reserve_pct / 100.0f);
        prefs.putFloat("tank_resL", tank_reserve_L);
    }
    if (doc["tank_level_est_L"].is<float>()) fallback_tank_L = doc["tank_level_est_L"].as<float>();
    if (doc["dawn_start"].is<const char*>()) dawn_start_min = parseHhmm(doc["dawn_start"].as<const char*>(), 240);
    if (doc["evening"].is<const char*>())    evening_start_min = parseHhmm(doc["evening"].as<const char*>(), 960);

    if (doc["zones"].is<JsonArray>()) {
        JsonArray zs = doc["zones"].as<JsonArray>();
        for (size_t i = 0; i < zs.size() && i < 2; i++) {
            JsonObject zo = zs[i];
            zones[i].enabled  = zo["on"] | false;
            zones[i].area_m2  = zo["area"] | zones[i].area_m2;
            zones[i].flow_lpm = max(0.3f, zo["flow_lpm"] | zones[i].flow_lpm);
            zones[i].mulch    = zo["mulch"] | false;
            zones[i].fine_pct = zo["fine"] | 0;
            if (zo["dap"].is<int>()) zones[i].dap = max(1, zo["dap"].as<int>());
            if (zo["days"].is<JsonArray>()) {
                JsonArray dArr = zo["days"].as<JsonArray>();
                for (int k = 0; k < 4 && k < (int)dArr.size(); k++) zones[i].days[k] = max(1, dArr[k].as<int>());
            }
            if (zo["kc"].is<JsonArray>()) {
                JsonArray kArr = zo["kc"].as<JsonArray>();
                for (int k = 0; k < 3 && k < (int)kArr.size(); k++) zones[i].kc[k] = kArr[k].as<float>();
            }
            if (zo["late_days"].is<int>()) zones[i].late_days = zo["late_days"].as<int>();
            if (zo["late_rep"].is<float>()) zones[i].late_rep = zo["late_rep"].as<float>();
        }
    }

    if (doc["weather"].is<JsonArray>()) {
        JsonArray w = doc["weather"].as<JsonArray>();
        if (w.size() > 0) {
            today_et0_mm    = w[0][1] | today_et0_mm;
            today_rain_mm   = w[0][2] | 0.0f;
            today_rain_prob = w[0][3] | 0;
            if (w[0].size() >= 5) today_tmax_c = w[0][4] | today_tmax_c;
        }
    }

    if (doc["hardware"].is<JsonObject>()) {
        JsonObject hw = doc["hardware"].as<JsonObject>();
        if (hw["valvula_mestre_ativa"].is<bool>()) {
            useMasterValve = hw["valvula_mestre_ativa"].as<bool>();
            prefs.putBool("hw_master", useMasterValve);
        }
        if (hw["bomba_pressao_12v_ativa"].is<bool>()) {
            usePressurePump12v = hw["bomba_pressao_12v_ativa"].as<bool>();
            prefs.putBool("hw_pump", usePressurePump12v);
        }
        if (hw["botoes_fisicos_ativos"].is<bool>()) {
            physicalButtonsEnabled = hw["botoes_fisicos_ativos"].as<bool>();
            prefs.putBool("hw_btns", physicalButtonsEnabled);
        }
        if (hw["buzzer"].is<JsonObject>()) {
            JsonObject bz = hw["buzzer"].as<JsonObject>();
            String m = bz["modo"] | "ativo_suave";
            buzzerMode = (m == "mudo") ? 2 : (m == "passivo_melodico" ? 1 : 0);
            if (bz["volume_pct"].is<int>()) buzzerVolumePct = (uint8_t)clampf(bz["volume_pct"].as<int>(), 10, 100);
            if (bz["silencio_noturno"].is<bool>()) buzzerNightMute = bz["silencio_noturno"].as<bool>();
            prefs.putUChar("bz_mode", buzzerMode);
            prefs.putUChar("bz_vol", buzzerVolumePct);
            prefs.putBool("bz_night", buzzerNightMute);
        }
    }

    if (doc["luzia"].is<JsonObject>()) {
        aplicarConfigLuziaJson(doc["luzia"]);
    }

    recalcularPlanoDoDia();
}

String executarComandoGeral(JsonDocument& doc) {
    if (doc["epoch_s"].is<long>()) sincronizarEpochExterno(doc["epoch_s"].as<long>());

    if (doc["tg_token"].is<const char*>() && doc["tg_chat"].is<const char*>()) {
        String tk = doc["tg_token"].as<String>();
        String ch = doc["tg_chat"].as<String>();
        if (tk.length() > 8) {
            tgToken = tk; tgChatId = ch;
            prefs.putString("tg_token", tgToken);
            prefs.putString("tg_chat", tgChatId);
            logConsole("TELEGRAM", "Credenciais salvas na memoria NVS");
        }
    }

    if (doc["set_pin_hash"].is<const char*>()) {
        String nh = doc["set_pin_hash"].as<String>();
        String curAuth = doc["auth_hash"] | "";
        if (nh.length() == 64 && (curAuth == storedPinHash || storedPinHash.length() != 64)) {
            storedPinHash = nh;
            prefs.putString("pin_hash", storedPinHash);
            logConsole("SEC", "Hash criptografico do PIN atualizado no ESP32");
        }
    }

    String acao = doc["acao"] | "";
    if (acao == "ping" || acao == "status" || acao == "obter_status" || acao == "sync_time") {
        publicarStatusMqtt();
        return "Sincronizado";
    } else if (acao == "testar_som") {
        String ev = doc["evento"] | "sabia";
        if (ev == "agua") tocarSom(SND_WATER_START, true);
        else if (ev == "calib") tocarSom(SND_CALIB_OK, true);
        else if (ev == "alerta") tocarSom(SND_ALERT_URGENT, true);
        else tocarSom(SND_BOOT, true);
        return "Som reproduzido no quadro!";
    } else if (acao == "teste_telegram") {
        lastTgAlertMs = 0;
        enviarTelegramEmergencia("🔔 *Teste Operacional:* Conexão direta entre o SABIÁ (ESP32) e o Telegram validada!");
        return "Disparo enviado ao Telegram";
    } else if (acao == "toggle_pausa") {
        if (isPaused) {
            isPaused = false; pauseIndefinite = false; hydraulicLockAlert = false;
            despacharFilaSeOcioso();
            tocarSom(SND_CLICK);
            return "Piloto automatico retomado!";
        } else {
            pausarSistema(2);
            tocarSom(SND_PAUSE);
            return "Pausado por 2 horas";
        }
    } else if (acao == "pausar") {
        uint32_t h = doc["horas"] | 0;
        pausarSistema(h);
        tocarSom(SND_PAUSE);
        return "Sistema pausado";
    } else if (acao == "retomar") {
        isPaused = false; pauseIndefinite = false; hydraulicLockAlert = false;
        lastAlertMsg = "OK";
        despacharFilaSeOcioso();
        tocarSom(SND_CLICK);
        return "Piloto automatico retomado";
    } else if (acao == "inverter_fila") {
        float tmp = queueLiters[0]; queueLiters[0] = queueLiters[1]; queueLiters[1] = tmp;
        bool tm = queueIsManual[0]; queueIsManual[0] = queueIsManual[1]; queueIsManual[1] = tm;
        despacharFilaSeOcioso();
        tocarSom(SND_CLICK);
        return "Fila invertida";
    } else if (acao == "regar_agora" || acao == "override_regar_agora") {
        if (doc["zonas"].is<JsonArray>()) {
            JsonArray zs = doc["zonas"].as<JsonArray>();
            isPaused = false; pauseIndefinite = false; hydraulicLockAlert = false;
            uint8_t primeiroZIdx = 255;
            for (JsonObject zo : zs) {
                int id = zo["zona"] | 0;
                float lit = zo["litros"] | 0.0f;
                if (id >= 1 && id <= 2 && lit >= 1.0f) {
                    uint8_t zIdx = id - 1;
                    if (primeiroZIdx == 255) primeiroZIdx = zIdx;
                    if (activeZoneIdx == zIdx) {
                        activeTargetLiters += lit;
                        activeIsManual = true;
                    } else {
                        queueLiters[zIdx] += lit;
                        queueIsManual[zIdx] = true;
                    }
                }
            }
            if (activeZoneIdx < 0 && primeiroZIdx <= 1 && queueLiters[primeiroZIdx] >= 1.5f) {
                float l = queueLiters[primeiroZIdx];
                queueLiters[primeiroZIdx] = 0.0f;
                abrirZonaFila(primeiroZIdx, l, true);
            } else {
                despacharFilaSeOcioso();
            }
        } else {
            enfileirarOverrideFlex1Hora();
        }
        return "Override de rega iniciado!";
    } else if (acao == "parar_rega" || acao == "cancelar_override") {
        queueLiters[0] = 0.0f; queueLiters[1] = 0.0f;
        fecharTodasValvulas();
        tocarSom(SND_PAUSE);
        logConsole("SABIA", "Rega interrompida e valvulas fechadas");
        return "Valvulas fechadas!";
    } else if (acao == "remover_fila") {
        int id = doc["zona"] | 0;
        if (id >= 1 && id <= 2) queueLiters[id - 1] = 0.0f;
        tocarSom(SND_CLICK);
        return "Zona removida da fila";
    } else if (acao == "boost" || acao == "boost_toggle") {
        if (acao == "boost_toggle") boostPct = (boostPct == 0) ? 25 : 0;
        else boostPct = doc["pct"] | 0;
        boostUntilMs = boostPct > 0 ? (millis() + 24UL * 3600UL * 1000UL) : 0;
        recalcularPlanoDoDia();
        tocarSom(SND_CLICK);
        return "Reforco climatico atualizado";
    } else if (acao == "chuva_local") {
        float mm = doc["mm"] | 0.0f;
        for (int i = 0; i < 2; i++) zones[i].Dr_mm = max(0.0f, zones[i].Dr_mm - chuvaEfetiva(mm));
        today_rain_mm += mm;
        fecharTodasValvulas();
        recalcularPlanoDoDia();
        tocarSom(SND_CLICK);
        logConsole("SABIA", "Chuva local registrada: +" + String(mm, 0) + " mm");
        return "Chuva anotada!";
    } else if (acao == "cancelar_chuva") {
        float mm = doc["mm"] | 0.0f;
        today_rain_mm = max(0.0f, today_rain_mm - mm);
        recalcularPlanoDoDia();
        tocarSom(SND_CLICK);
        return "Chuva desfeita";
    }
    // --- Comandos L.U.Z.I.A. ---
    else if (acao == "luzia_modo") {
        int rele = doc["rele"] | 0;
        String modo = doc["modo"] | "auto";
        if (rele >= 5 && rele <= 8) {
            luziaChannels[rele - 5].mode = (modo == "manual_on") ? 1 : (modo == "manual_off" ? 2 : 0);
            atualizarLuzia();
            tocarSom(SND_CLICK);
            return "Rele " + String(rele) + " em modo " + modo;
        }
    } else if (acao == "luzia_sync") {
        aplicarConfigLuziaJson(doc["luzia"]);
        atualizarLuzia();
        return "Rotinas L.U.Z.I.A. sincronizadas!";
    }
    // --- Comandos do Assistente de Calibração de Vazão SF1 ---
    else if (acao == "calibrar_vazao_iniciar") {
        fecharTodasValvulas();
        flowCalibActive = true;
        flowCalibPulses = 0;
        flowCalibFirstMs = 0;
        flowCalibLastMs = 0;
        noInterrupts(); sf1Pulses = 0; interrupts();
        flowCalibOpenedMaster = doc["abrir_mestre"] | true;
        if (flowCalibOpenedMaster && useMasterValve) {
            digitalWrite(PIN_RELAY_1_MASTER, RELAY_ON);
        }
        tocarSom(SND_CLICK, true);
        logConsole("CALIB", "Iniciada afericao do sensor SF1 (abra o registro manual para o balde)");
        return "Contagem iniciada! Abra o registro manual.";
    } else if (acao == "calibrar_vazao_cancelar") {
        flowCalibActive = false;
        if (flowCalibOpenedMaster) digitalWrite(PIN_RELAY_1_MASTER, RELAY_OFF);
        flowCalibOpenedMaster = false;
        tocarSom(SND_PAUSE, true);
        logConsole("CALIB", "Calibracao de vazao cancelada");
        return "Calibracao cancelada.";
    } else if (acao == "calibrar_vazao_salvar") {
        float litrosReais = doc["litros_reais"] | 0.0f;
        if (flowCalibOpenedMaster) digitalWrite(PIN_RELAY_1_MASTER, RELAY_OFF);
        flowCalibOpenedMaster = false;
        flowCalibActive = false;
        if (litrosReais < 0.25f || flowCalibPulses < 15) {
            return "Pulsos insuficientes (<15). Passe pelo menos 1 L pelo sensor!";
        }
        float novoPpl = float(flowCalibPulses) / litrosReais;
        if (novoPpl < 40.0f || novoPpl > 6000.0f) {
            return "Valor fora da faixa fisica (" + String(novoPpl, 1) + " pulsos/L). Confira o volume!";
        }
        sf1PulsesPerLiter = novoPpl;
        prefs.putFloat("sf1_ppl", sf1PulsesPerLiter);
        tocarSom(SND_CALIB_OK, true);
        logConsole("CALIB", "Sensor SF1 calibrado: " + String(sf1PulsesPerLiter, 2) + " pulsos/L (" + String(litrosReais, 2) + " L)");
        return "Calibrado: " + String(sf1PulsesPerLiter, 1) + " pulsos/L!";
    }
    // --- Comandos do Teste Opcional de Prova Real de Vazão ---
    else if (acao == "teste_vazao_disparar") {
        float litAlvo = clampf(doc["litros_alvo"] | 2.0f, 0.25f, 100.0f);
        fecharTodasValvulas();
        flowCalibActive = false;
        flowTestCompletedUi = false;
        flowTestDoneFlag = false;
        flowTestTargetLiters = litAlvo;
        uint32_t plsAlvo = max<uint32_t>(5UL, (uint32_t)lroundf(litAlvo * max(10.0f, sf1PulsesPerLiter)));
        noInterrupts();
        sf1Pulses = 0;
        flowTestPulses = 0;
        flowTestTargetPls = plsAlvo;
        flowTestActive = true;
        interrupts();
        flowTestLastActivityMs = millis();
        digitalWrite(PIN_RELAY_1_MASTER, RELAY_ON);
        tocarSom(SND_WATER_START, true);
        logConsole("PROVA", "Disparando " + String(litAlvo, 2) + " L exatos (" + String(plsAlvo) + " pulsos) na Valvula Mestre");
        return "Disparando " + String(litAlvo, 1) + " L na Valvula Mestre!";
    } else if (acao == "teste_vazao_cancelar") {
        noInterrupts();
        flowTestActive = false;
        flowTestDoneFlag = false;
        interrupts();
        flowTestCompletedUi = false;
        digitalWrite(PIN_RELAY_1_MASTER, RELAY_OFF);
        tocarSom(SND_PAUSE, true);
        logConsole("PROVA", "Teste de prova real cancelado");
        return "Teste interrompido e Valvula Mestre fechada!";
    }
    // --- Comandos do Assistente de Calibração Ultrassônica ---
    else if (acao == "ultrassonico_config") {
        if (doc["learn"].is<bool>()) {
            ultraLearnBottom = doc["learn"].as<bool>();
            ultraStableCount = 0;
            prefs.putBool("ul_learn", ultraLearnBottom);
            logConsole("CALIB", String("Aprendizado passivo do fundo: ") + (ultraLearnBottom ? "ATIVADO" : "TRAVADO"));
        }
        if (doc["top_cm"].is<float>()) {
            ultraTopFullCm = clampf(doc["top_cm"].as<float>(), 18.0f, 150.0f);
            prefs.putFloat("ul_top", ultraTopFullCm);
        }
        if (doc["bot_cm"].is<float>()) {
            ultraBottomEmptyCm = clampf(doc["bot_cm"].as<float>(), ultraTopFullCm + 15.0f, 380.0f);
            prefs.putFloat("ul_bot", ultraBottomEmptyCm);
        }
        tocarSom(SND_CLICK, true);
        return ultraLearnBottom ? "Aprendizado passivo ATIVADO" : "Fundo da caixa TRAVADO com seguranca";
    } else if (acao == "ultrassonico_marcar_cheia") {
        if (!ultraHasValidEcho || ultraLastValidCm < 18.0f) {
            return "Sem leitura ultrassonica valida (>18 cm) no momento!";
        }
        ultraTopFullCm = ultraLastValidCm;
        if (ultraBottomEmptyCm < ultraTopFullCm + 30.0f) {
            ultraBottomEmptyCm = ultraTopFullCm + 140.0f;
            prefs.putFloat("ul_bot", ultraBottomEmptyCm);
        }
        prefs.putFloat("ul_top", ultraTopFullCm);
        tocarSom(SND_CALIB_OK, true);
        logConsole("CALIB", "Topo 100% cheia salvo em " + String(ultraTopFullCm, 1) + " cm");
        return "Nivel 100% cheia marcado em " + String(ultraTopFullCm, 1) + " cm!";
    } else if (acao == "ultrassonico_marcar_vazia") {
        if (!ultraHasValidEcho || ultraLastValidCm < 30.0f) {
            return "Sem leitura valida de fundo no momento!";
        }
        ultraBottomEmptyCm = ultraLastValidCm;
        ultraLearnBottom = false; // Já trava automaticamente para proteger contra abertura de tampa!
        prefs.putFloat("ul_bot", ultraBottomEmptyCm);
        prefs.putBool("ul_learn", false);
        tocarSom(SND_CALIB_OK, true);
        logConsole("CALIB", "Fundo 0% salvo em " + String(ultraBottomEmptyCm, 1) + " cm e calibracao travada!");
        return "Fundo salvo em " + String(ultraBottomEmptyCm, 1) + " cm e travado!";
    }
    // --- Configuração de Wi-Fi & IP Estático Seguro para Tag NFC ---
    else if (acao == "config_wifi") {
        String nSsid = doc["ssid"] | "";
        String nPass = doc["pass"] | "";
        String nIp   = doc["static_ip"] | "";
        String nGw   = doc["gateway"] | "";
        nSsid.trim(); nIp.trim(); nGw.trim();
        if (nSsid.length() == 0) {
            return "Informe o nome do Wi-Fi (SSID)!";
        }
        if (nIp.length() > 0) {
            IPAddress pIp, pGw;
            if (!pIp.fromString(nIp) || pIp[3] < 2 || pIp[3] > 254) {
                return "IP fixo invalido! Deixe vazio para DHCP automatico.";
            }
            if (nGw.length() > 0) {
                if (!pGw.fromString(nGw)) {
                    return "Gateway invalido! Deixe vazio para DHCP automatico.";
                }
            } else {
                pGw = IPAddress(pIp[0], pIp[1], pIp[2], 1);
                nGw = pGw.toString();
            }
            if (pIp == pGw || pIp[0] != pGw[0] || pIp[1] != pGw[1] || pIp[2] != pGw[2]) {
                return "IP fixo e Gateway devem estar na mesma faixa (ex: 192.168.0.220 e 192.168.0.1)!";
            }
            if (WiFi.status() == WL_CONNECTED && WiFi.SSID() == nSsid) {
                IPAddress curGw = WiFi.gatewayIP();
                if (curGw[0] != 0 && (pIp[0] != curGw[0] || pIp[1] != curGw[1] || pIp[2] != curGw[2])) {
                    return "IP " + nIp + " fora da rede atual (roteador " + curGw.toString() + ")! Use DHCP ou Fixar IP Automatico.";
                }
            }
        } else {
            nGw = "";
        }

        wifiSsid = nSsid;
        if (nPass.length() > 0 || doc["clear_pass"] == true) wifiPass = nPass;
        staticIpStr = nIp;
        staticGwStr = nGw;
        staticMaskStr = "255.255.255.0";
        prefs.putString("wf_ssid", wifiSsid);
        prefs.putString("wf_pass", wifiPass);
        prefs.putString("wf_ip", staticIpStr);
        prefs.putString("wf_gw", staticGwStr);
        prefs.putString("wf_mask", staticMaskStr);
        logConsole("WIFI", "Nova rede salva: " + wifiSsid + (staticIpStr.length() ? (" IP fixo " + staticIpStr) : " (DHCP automatico)"));
        pendingWifiReconnMs = millis() + 600UL;
        return "Rede salva! Conectando a " + wifiSsid + (staticIpStr.length() ? (" em " + staticIpStr) : " via DHCP...");
    } else if (acao == "auto_fixar_ip") {
        if (WiFi.status() != WL_CONNECTED) {
            return "Conecte primeiro o ESP32 ao Wi-Fi do roteador (DHCP) antes de fixar o IP!";
        }
        IPAddress outIp, outGw, outMask;
        if (!escolherIpFixoSeguroAuto(outIp, outGw, outMask)) {
            return "Nao foi possivel validar o roteador ou encontrar IP livre. Mantido em DHCP!";
        }
        staticIpStr   = outIp.toString();
        staticGwStr   = outGw.toString();
        staticMaskStr = outMask.toString();
        prefs.putString("wf_ip", staticIpStr);
        prefs.putString("wf_gw", staticGwStr);
        prefs.putString("wf_mask", staticMaskStr);
        tocarSom(SND_CALIB_OK, true);
        logConsole("WIFI", "IP fixo automatico verificado via ARP: " + staticIpStr + " (GW " + staticGwStr + ")");
        pendingWifiReconnMs = millis() + 700UL;
        return "IP fixo seguro " + staticIpStr + " selecionado e livre! Reconectando...";
    } else if (acao == "usar_dhcp") {
        staticIpStr   = "";
        staticGwStr   = "";
        staticMaskStr = "255.255.255.0";
        prefs.putString("wf_ip", "");
        prefs.putString("wf_gw", "");
        prefs.putString("wf_mask", staticMaskStr);
        logConsole("WIFI", "Modo DHCP automatico ativado pelo usuario");
        pendingWifiReconnMs = millis() + 600UL;
        return "DHCP automatico ativado! Reconectando ao roteador...";
    } else if (acao == "reset_wifi") {
        resetarWifiParaApEmergencia("Comando Console");
        return "Wi-Fi resetado! Reabrindo Irriga.ai-Local...";
    }
    // --- Atualização OTA Remota (de Outra Cidade via HTTPS Pull) ---
    else if (acao == "ota_remoto") {
        String auth = doc["auth_hash"] | "";
        if (storedPinHash.length() == 64 && auth != storedPinHash) {
            logConsole("SEC", "Tentativa OTA remoto rejeitada: PIN invalido");
            return "PIN de autorizacao invalido para OTA!";
        }
        String url = doc["url"] | "";
        String otaMsg;
        executarOtaRemotoHttps(url, otaMsg);
        return otaMsg;
    }

    return "OK";
}

// ==============================================================================
// 12. SERIALIZAÇÃO DE STATUS / TELEMETRIA (CONSOLE WEB + MQTT)
// ==============================================================================
void preencherStatusJson(JsonDocument& doc, bool incluirLogsCompletos) {
    doc["v"]              = FIRMWARE_VERSION;
    doc["online"]         = true;
    doc["ts"]             = millis();
    doc["clock"]          = stringHorarioAtual();
    doc["wifi_ssid"]      = WiFi.status() == WL_CONNECTED ? WiFi.SSID() : String("");
    doc["wifi_saved_ssid"]= wifiSsid;
    doc["ip"]             = WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString() : (softApActive ? WiFi.softAPIP().toString() : String("0.0.0.0"));
    doc["gw"]             = WiFi.status() == WL_CONNECTED ? WiFi.gatewayIP().toString() : staticGwStr;
    doc["ip_mode"]        = staticIpStr.length() >= 7 ? "static" : "dhcp";
    doc["static_ip"]      = staticIpStr;
    doc["rssi"]           = WiFi.status() == WL_CONNECTED ? WiFi.RSSI() : 0;
    doc["mdns"]           = mdnsHost;
    doc["ap_active"]      = softApActive;

    doc["tank_L"]         = lerCaixaLitros();
    doc["tank_cap_L"]     = tank_capacity_L;
    doc["reserve_L"]      = tank_reserve_L;
    doc["cattle_hold"]    = cattleReserveHold;
    doc["quota_L"]        = daily_quota_L;
    doc["filter_pct"]     = filter_health_pct;
    doc["flow_lpm"]       = currentFlowLpm;
    doc["ext_flow"]       = externalFlowDetected;
    doc["ext_unmetered_L"]= externalUnmeteredL;
    doc["sf1_ppl"]        = sf1PulsesPerLiter;
    doc["sf1_pin_high"]   = (digitalRead(PIN_FLOW_SENSOR_SF1) == HIGH);
    doc["sf1_total_pulses"] = (uint32_t)sf1TotalPulsesBoot;

    doc["ultra_ok"]       = ultraHasValidEcho;
    doc["ultra_cm"]       = ultraHasValidEcho ? ultraLastValidCm : 0.0f;
    doc["ultra_learn"]    = ultraLearnBottom;
    doc["ultra_lid"]      = ultraLidOpenAnomaly;
    doc["ultra_top_cm"]   = ultraTopFullCm;
    doc["ultra_bot_cm"]   = ultraBottomEmptyCm;

    doc["cal_flow_active"]= flowCalibActive;
    doc["cal_flow_pulses"]= flowCalibPulses;
    float calSec = (flowCalibFirstMs > 0 && flowCalibLastMs >= flowCalibFirstMs)
        ? (float(flowCalibLastMs - flowCalibFirstMs) / 1000.0f) : 0.0f;
    doc["cal_flow_sec"]   = calSec;
    doc["test_flow_active"]   = (bool)flowTestActive;
    doc["test_flow_done"]     = flowTestCompletedUi;
    doc["test_flow_pulses"]   = (uint32_t)flowTestPulses;
    doc["test_flow_target_L"] = flowTestTargetLiters;

    doc["paused"]         = isPaused;
    doc["boost_pct"]      = boostPct;
    doc["active_zone"]    = activeZoneIdx >= 0 ? (activeZoneIdx + 1) : 0;
    doc["active_rem_L"]   = activeZoneIdx >= 0 ? max(0.0f, activeTargetLiters - (zones[activeZoneIdx].delivered_today_L - activeStartLiters)) : 0.0f;
    doc["queue_z1_L"]     = queueLiters[0];
    doc["queue_z2_L"]     = queueLiters[1];
    doc["z1_deliv_L"]     = zones[0].delivered_today_L;
    doc["z2_deliv_L"]     = zones[1].delivered_today_L;
    doc["auto_deliv_L"]   = autoDeliveredTodayL;
    doc["manual_deliv_L"] = manualDeliveredTodayL;
    doc["tot_deliv_L"]    = zones[0].delivered_today_L + zones[1].delivered_today_L;
    doc["alert"]          = lastAlertMsg;

    doc["hw_master"]      = useMasterValve;
    doc["hw_pump"]        = usePressurePump12v;
    doc["hw_btns"]        = physicalButtonsEnabled;
    doc["bz_mode"]        = buzzerMode;
    doc["bz_vol"]         = buzzerVolumePct;

    JsonArray rels = doc["relays"].to<JsonArray>();
    for (uint8_t p : ALL_RELAY_PINS) {
        rels.add(digitalRead(p) == RELAY_ON);
    }

    JsonArray lzArr = doc["luzia_reles"].to<JsonArray>();
    for (int i = 0; i < 4; i++) {
        JsonObject o = lzArr.add<JsonObject>();
        o["rele"] = luziaChannels[i].relayNum;
        o["apelido"] = luziaChannels[i].nickname;
        o["on"] = luziaChannels[i].currentOn;
        o["modo"] = luziaChannels[i].mode == 1 ? "manual_on" : (luziaChannels[i].mode == 2 ? "manual_off" : "auto");
    }

    uint8_t maxLogs = incluirLogsCompletos ? consoleLogCount : min<uint8_t>(consoleLogCount, 6);
    JsonArray lg = doc["logs"].to<JsonArray>();
    for (uint8_t k = 0; k < maxLogs; k++) {
        int idx = (int(consoleLogHead) - 1 - k + CONSOLE_LOG_CAP) % CONSOLE_LOG_CAP;
        lg.add(consoleLogs[idx]);
    }
}

// ==============================================================================
// 13. REDE INTELIGENTE (ARP AUTO-IP, AUTO-HEAL DHCP, BOOT RESET), HTTP & MQTT
// ==============================================================================
struct ArpCallCtx {
    struct tcpip_api_call_data call;
    ip4_addr_t target;
    bool found;
};

static struct netif* obterNetifSta() {
    struct netif* n = netif_list;
    while (n != nullptr) {
        if (n->name[0] == 's' && n->name[1] == 't') return n;
        n = n->next;
    }
    return netif_default;
}

static err_t arpSendLwipCb(struct tcpip_api_call_data* data) {
    ArpCallCtx* ctx = reinterpret_cast<ArpCallCtx*>(data);
    struct netif* n = obterNetifSta();
    if (!n || !netif_is_up(n)) return ERR_IF;
    return etharp_request(n, &ctx->target);
}

static err_t arpFindLwipCb(struct tcpip_api_call_data* data) {
    ArpCallCtx* ctx = reinterpret_cast<ArpCallCtx*>(data);
    struct netif* n = obterNetifSta();
    ctx->found = false;
    if (!n) return ERR_IF;
    struct eth_addr* eth_ret = nullptr;
    const ip4_addr_t* ip_ret = nullptr;
    if (etharp_find_addr(n, &ctx->target, &eth_ret, &ip_ret) >= 0) {
        ctx->found = true;
    }
    return ERR_OK;
}

bool ipRespondeArp(IPAddress ip, uint16_t waitMs) {
    if (WiFi.status() != WL_CONNECTED) return false;
    if (ip[0] == 0 && ip[1] == 0 && ip[2] == 0 && ip[3] == 0) return false;
    ArpCallCtx ctx{};
    IP4_ADDR(&ctx.target, ip[0], ip[1], ip[2], ip[3]);
    ctx.found = false;
    if (tcpip_api_call(arpSendLwipCb, &ctx.call) != ERR_OK) return false;
    uint32_t t0 = millis();
    while (millis() - t0 < waitMs) {
        delay(25);
        esp_task_wdt_reset();
        tcpip_api_call(arpFindLwipCb, &ctx.call);
        if (ctx.found) return true;
    }
    return false;
}

bool escolherIpFixoSeguroAuto(IPAddress& outIp, IPAddress& outGw, IPAddress& outMask) {
    if (WiFi.status() != WL_CONNECTED) return false;
    IPAddress curIp = WiFi.localIP();
    IPAddress gw    = WiFi.gatewayIP();
    IPAddress mask  = WiFi.subnetMask();
    if (gw[0] == 0) return false;
    if (!ipRespondeArp(gw, 500)) return false;

    uint8_t startOffset = (uint8_t)(ESP.getEfuseMac() % 25ULL);
    for (uint8_t i = 0; i < 30; i++) {
        uint8_t host = 220 + ((startOffset + i) % 30); // Faixa alta segura (.220 a .249)
        IPAddress cand(gw[0], gw[1], gw[2], host);
        if (cand == gw) continue;
        if (cand == curIp) {
            outIp = cand; outGw = gw; outMask = mask;
            return true;
        }
        // Dupla sonda ARP para ter certeza de que nenhum outro dispositivo usa esse IP
        if (!ipRespondeArp(cand, 260) && !ipRespondeArp(cand, 220)) {
            outIp = cand; outGw = gw; outMask = mask;
            return true;
        }
    }
    return false;
}

void iniciarSoftApEmergencia() {
    if (softApActive) return;
    WiFi.mode(WIFI_AP_STA);
    WiFi.softAP("Irriga.ai-Local"); // IP padrão 192.168.4.1
    dnsServer.start(53, "*", WiFi.softAPIP());
    softApActive = true;
    logConsole("WIFI", "Ponto de Acesso local ativo: Irriga.ai-Local (http://192.168.4.1)");
}

void conectarWifiEstacao() {
    String targetSsid = wifiSsid.length() > 0 ? wifiSsid : String("Wokwi-GUEST");
    String targetPass = wifiSsid.length() > 0 ? wifiPass : String("");

    if (staticIpStr.length() >= 7) {
        IPAddress ip, gw, mask;
        if (ip.fromString(staticIpStr)) {
            if (!gw.fromString(staticGwStr)) gw = IPAddress(ip[0], ip[1], ip[2], 1);
            if (!mask.fromString(staticMaskStr)) mask = IPAddress(255, 255, 255, 0);
            IPAddress dns1(8, 8, 8, 8), dns2(1, 1, 1, 1);
            WiFi.config(ip, gw, mask, dns1, dns2);
        } else {
            WiFi.config(INADDR_NONE, INADDR_NONE, INADDR_NONE);
        }
    } else {
        // Garante retorno real a DHCP (sem manter IP estatico antigo em RAM)
        WiFi.config(INADDR_NONE, INADDR_NONE, INADDR_NONE);
    }

    WiFi.begin(targetSsid.c_str(), targetPass.c_str());
    lastWifiAttemptMs = millis();
}

void reverterParaDhcpAutomatico(const char* motivo) {
    logConsole("REDE", String("Auto-recuperacao DHCP: ") + motivo);
    staticIpStr   = "";
    staticGwStr   = "";
    staticMaskStr = "255.255.255.0";
    prefs.putString("wf_ip", "");
    prefs.putString("wf_gw", "");
    prefs.putString("wf_mask", staticMaskStr);
    staticIpGwVerified = true;
    staticIpGwFails    = 0;
    wifiConnectedAtMs  = 0;
    WiFi.disconnect(false);
    delay(150);
    conectarWifiEstacao();
}

void resetarWifiParaApEmergencia(const char* origem) {
    wifiSsid      = "";
    wifiPass      = "";
    staticIpStr   = "";
    staticGwStr   = "";
    staticMaskStr = "255.255.255.0";
    prefs.putString("wf_ssid", "");
    prefs.putString("wf_pass", "");
    prefs.putString("wf_ip", "");
    prefs.putString("wf_gw", "");
    prefs.putString("wf_mask", staticMaskStr);
    logConsole("WIFI", String("Reset de Wi-Fi (") + origem + ")! Reabrindo Irriga.ai-Local...");
    tocarSom(SND_CALIB_OK, true);
    WiFi.disconnect(false, true);
    delay(300);
    ESP.restart();
}

void processarBotaoBootResetWifi() {
    bool low = (digitalRead(PIN_BTN_BOOT_RESET) == LOW);
    uint32_t now = millis();
    if (low) {
        if (bootBtnDownMs == 0) {
            bootBtnDownMs = now;
            bootBtnHandled = false;
        } else if (!bootBtnHandled && (now - bootBtnDownMs >= 5000UL)) {
            bootBtnHandled = true;
            resetarWifiParaApEmergencia("Botao BOOT 5s");
        }
    } else {
        bootBtnDownMs = 0;
        bootBtnHandled = false;
    }
}

void processarComandosSeriais() {
    while (Serial.available()) {
        char c = (char)Serial.read();
        if (c == '\r') continue;
        if (c == '\n') {
            serialCmdBuf.trim();
            serialCmdBuf.toUpperCase();
            if (serialCmdBuf == "STATUS") {
                Serial.println("--- STATUS REDE S.A.B.I.A. v" FIRMWARE_VERSION " ---");
                Serial.println("SSID salvo: " + (wifiSsid.length() ? wifiSsid : String("(vazio)")));
                Serial.println("Wi-Fi STA:  " + String(WiFi.status() == WL_CONNECTED ? "CONECTADO" : "DESCONECTADO"));
                Serial.println("IP atual:   " + WiFi.localIP().toString() + " | GW: " + WiFi.gatewayIP().toString());
                Serial.println("Modo IP:    " + String(staticIpStr.length() >= 7 ? ("FIXO " + staticIpStr) : "DHCP"));
                Serial.println("SoftAP:     " + String(softApActive ? "ATIVO (Irriga.ai-Local)" : "DESLIGADO"));
                Serial.println("MQTT:       " + String(mqttClient.connected() ? "CONECTADO" : "DESCONECTADO"));
            } else if (serialCmdBuf == "WIFI_DHCP") {
                reverterParaDhcpAutomatico("Comando Serial WIFI_DHCP");
            } else if (serialCmdBuf == "WIFI_RESET") {
                resetarWifiParaApEmergencia("Comando Serial WIFI_RESET");
            } else if (serialCmdBuf == "WIFI_AP") {
                iniciarSoftApEmergencia();
            } else if (serialCmdBuf == "REBOOT") {
                Serial.println("[SYS] Reiniciando ESP32...");
                delay(150);
                ESP.restart();
            }
            serialCmdBuf = "";
        } else if (serialCmdBuf.length() < 48) {
            serialCmdBuf += c;
        }
    }
}

void configurarRotasHttp() {
    server.enableCORS(true);

    // Interface Completa do Console Local Presencial (Tag NFC — Zero Internet)
    server.on("/", HTTP_GET, []() {
        server.send_P(200, "text/html; charset=utf-8", LOCAL_CONSOLE_HTML);
    });

    // Redirecionamento automático de Captive Portal (iOS / Android) quando no AP local
    server.onNotFound([]() {
        if (softApActive) {
            server.sendHeader("Location", "http://192.168.4.1/", true);
            server.send(302, "text/plain", "");
        } else {
            server.send(404, "application/json", "{\"ok\":false,\"err\":\"not_found\"}");
        }
    });

    server.on("/api/status", HTTP_GET, []() {
        JsonDocument doc;
        preencherStatusJson(doc, true);
        String out;
        serializeJson(doc, out);
        server.send(200, "application/json", out);
    });

    server.on("/api/plan", HTTP_POST, []() {
        JsonDocument doc;
        if (deserializeJson(doc, server.arg("plain"))) {
            server.send(400, "application/json", "{\"ok\":false}");
            return;
        }
        aplicarPlanoJson(doc);
        publicarStatusMqtt();
        server.send(200, "application/json", "{\"ok\":true}");
    });

    server.on("/api/cmd", HTTP_POST, []() {
        JsonDocument doc;
        if (deserializeJson(doc, server.arg("plain"))) {
            server.send(400, "application/json", "{\"ok\":false}");
            return;
        }
        String respMsg = executarComandoGeral(doc);
        publicarStatusMqtt();
        JsonDocument res;
        res["ok"] = true;
        res["msg"] = respMsg;
        if (staticIpStr.length() >= 7) res["new_ip"] = staticIpStr;
        String out;
        serializeJson(res, out);
        server.send(200, "application/json", out);
    });

    // Endpoint de Upload Local de Firmware OTA (.bin direto pelo celular/PC sem internet)
    server.on("/api/ota", HTTP_POST,
        []() {
            bool ok = !Update.hasError();
            server.send(ok ? 200 : 500, "text/plain", ok ? "Firmware gravado com sucesso!" : "Falha na gravacao OTA");
            if (ok) {
                tocarSom(SND_CALIB_OK, true);
                delay(600);
                ESP.restart();
            } else {
                esp_task_wdt_add(NULL);
            }
        },
        []() {
            HTTPUpload& upload = server.upload();
            if (upload.status == UPLOAD_FILE_START) {
                fecharTodasValvulas();
                esp_task_wdt_delete(NULL);
                logConsole("OTA", "Upload local iniciado: " + upload.filename);
                Update.begin(UPDATE_SIZE_UNKNOWN);
            } else if (upload.status == UPLOAD_FILE_WRITE) {
                Update.write(upload.buf, upload.currentSize);
            } else if (upload.status == UPLOAD_FILE_END) {
                if (Update.end(true)) {
                    logConsole("OTA", "Upload local concluido (" + String(upload.totalSize) + " bytes)");
                } else {
                    logConsole("OTA", "Erro Update.end()");
                }
            }
        }
    );

    server.begin();
}

void publicarStatusMqtt() {
    if (!mqttClient.connected()) return;
    JsonDocument doc;
    preencherStatusJson(doc, false);
    String out;
    serializeJson(doc, out);
    mqttClient.publish(MQTT_TOPIC_STATUS, out.c_str(), false);
}

void onMqttMessage(char* topic, byte* payload, unsigned int length) {
    String body;
    body.reserve(length + 1);
    for (unsigned int i = 0; i < length; i++) body += (char)payload[i];

    JsonDocument doc;
    if (deserializeJson(doc, body)) return;

    if (String(topic) == MQTT_TOPIC_CMD) {
        executarComandoGeral(doc);
        publicarStatusMqtt();
    } else if (String(topic) == MQTT_TOPIC_PLAN) {
        aplicarPlanoJson(doc);
        publicarStatusMqtt();
    }
}

void gerenciarRedeEMqtt() {
    uint32_t now = millis();
    static bool mdnsStarted = false;
    static bool ntpStarted = false;

    if (softApActive) {
        dnsServer.processNextRequest();
    }

    if (pendingWifiReconnMs > 0 && now >= pendingWifiReconnMs) {
        pendingWifiReconnMs = 0;
        mdnsStarted        = false;
        wifiConnectedAtMs  = 0;
        staticIpGwVerified = (staticIpStr.length() < 7);
        staticIpGwFails    = 0;
        lastGwCheckMs      = 0;
        wifiDisconnectedMs = now;
        WiFi.disconnect(false);
        delay(120);
        conectarWifiEstacao();
        return;
    }

    if (WiFi.status() != WL_CONNECTED) {
        mdnsStarted = false;
        wifiConnectedAtMs = 0;
        staticIpGwVerified = false;
        staticIpGwFails = 0;
        if (wifiDisconnectedMs == 0) wifiDisconnectedMs = now;
        // Se passar 25s sem achar o roteador (ou se ainda não há Wi-Fi salvo), liga o AP local de emergência
        if (emergencyApEnabled && !softApActive && (wifiSsid.length() == 0 || (now - wifiDisconnectedMs > 25000UL))) {
            iniciarSoftApEmergencia();
        }
        // Evita varreduras constantes de STA que derrubam clientes conectados no AP local Irriga.ai-Local
        if (wifiSsid.length() > 0) {
            if (!softApActive) {
                if (lastWifiAttemptMs == 0 || (now - lastWifiAttemptMs > 12000UL)) {
                    conectarWifiEstacao();
                }
            } else if (WiFi.softAPgetStationNum() == 0 && (now - lastWifiAttemptMs > 60000UL)) {
                conectarWifiEstacao();
            }
        }
        return;
    }

    wifiDisconnectedMs = 0;
    if (wifiConnectedAtMs == 0) {
        wifiConnectedAtMs = now;
        staticIpGwFails = 0;
        lastGwCheckMs = 0;
        staticIpGwVerified = (staticIpStr.length() < 7);
    }

    // Guarda Anti-Travamento de IP Estático: confirma via ARP local (sem precisar de internet!)
    // que o gateway configurado responde. Se falhar 4x (~17s), reverte sozinho para DHCP!
    if (staticIpStr.length() >= 7 && !staticIpGwVerified) {
        bool horaDeTestar = (lastGwCheckMs == 0)
            ? (now - wifiConnectedAtMs >= 1500UL)
            : (now - lastGwCheckMs >= 5000UL);
        if (horaDeTestar) {
            lastGwCheckMs = now;
            IPAddress gw = WiFi.gatewayIP();
            if (ipRespondeArp(gw, 450)) {
                staticIpGwVerified = true;
                staticIpGwFails = 0;
                logConsole("REDE", "Gateway " + gw.toString() + " validado via ARP (IP fixo OK)");
            } else {
                staticIpGwFails++;
                logConsole("REDE", "Aviso: gateway " + gw.toString() + " sem resposta ARP (" + String(staticIpGwFails) + "/4)");
                if (staticIpGwFails >= 4) {
                    String motivo = "IP fixo " + staticIpStr + " incompativel com o roteador (gateway " + gw.toString() + " inalcancavel)";
                    reverterParaDhcpAutomatico(motivo.c_str());
                    return;
                }
            }
        }
    }

    if (!mdnsStarted) {
        if (MDNS.begin(mdnsHost.c_str())) {
            MDNS.addService("http", "tcp", 80);
            mdnsStarted = true;
            String modo = staticIpStr.length() >= 7 ? "FIXO" : "DHCP";
            logConsole("REDE", "Wi-Fi conectado (" + modo + ")! IP: " + WiFi.localIP().toString() + " | GW: " + WiFi.gatewayIP().toString() + " | http://" + mdnsHost + ".local");
        }
    }
    if (!ntpStarted && staticIpGwVerified) {
        configTime(-3 * 3600, 0, "a.st1.ntp.br", "pool.ntp.org", "time.nist.gov");
        ntpStarted = true;
    }

    // Se o Wi-Fi principal estabilizou e ninguém está conectado no AP de emergência, desliga o SoftAP
    if (softApActive && staticIpGwVerified && (now - wifiConnectedAtMs > 15000UL) && WiFi.softAPgetStationNum() == 0) {
        dnsServer.stop();
        WiFi.softAPdisconnect(true);
        WiFi.mode(WIFI_STA);
        softApActive = false;
        logConsole("WIFI", "AP local desligado (Wi-Fi principal estavel)");
    }

    if (!staticIpGwVerified) return;

    if (!mqttClient.connected()) {
        if (lastMqttReconnectMs == 0 || (now - lastMqttReconnectMs > 5000UL)) {
            lastMqttReconnectMs = now;
            static String uniqueClientId = "";
            if (uniqueClientId.length() == 0) {
                uniqueClientId = "SABIA-" + String((uint32_t)ESP.getEfuseMac(), HEX) + "-" + String(random(1000, 9999), HEX);
            }
            const char* willMsg = "{\"v\":\"" FIRMWARE_VERSION "\",\"online\":false,\"active_zone\":0,\"queue_z1_L\":0,\"queue_z2_L\":0,\"alert\":\"SABIÁ OFFLINE\"}";
            if (mqttClient.connect(uniqueClientId.c_str(), MQTT_TOPIC_STATUS, 1, true, willMsg)) {
                mqttClient.subscribe(MQTT_TOPIC_CMD);
                mqttClient.subscribe(MQTT_TOPIC_PLAN);
                logConsole("MQTT", "Conectado a nuvem HiveMQ (" + uniqueClientId + ")");
                publicarStatusMqtt();
            }
        }
    } else {
        mqttClient.loop();
        uint32_t mqttPubIntervalMs = (flowCalibActive || flowTestActive) ? 1500UL : 8000UL;
        if (now - lastMqttStatusPubMs > mqttPubIntervalMs) {
            lastMqttStatusPubMs = now;
            publicarStatusMqtt();
        }
    }
}

// ==============================================================================
// 14. SETUP & LOOP PRINCIPAL
// ==============================================================================
void setup() {
    Serial.begin(115200);

    // 1. Segurança Elétrica: Todos os 8 Relés iniciam garantidamente DESLIGADOS (HIGH)
    for (uint8_t pin : ALL_RELAY_PINS) {
        digitalWrite(pin, RELAY_OFF);
        pinMode(pin, OUTPUT);
        digitalWrite(pin, RELAY_OFF);
    }

    // 2. Buzzer Ativo 5V em PWM silencioso
    pinMode(PIN_BUZZER, OUTPUT);
    digitalWrite(PIN_BUZZER, LOW);
    buzzerAttachCarrier(24000);

    // 3. Botões Físicos (mantidos em INPUT_PULLUP seguro) + Botão BOOT da placa (Reset Wi-Fi 5s)
    pinMode(PIN_BTN_PAUSE,       INPUT_PULLUP);
    pinMode(PIN_BTN_WATER_NOW,   INPUT_PULLUP);
    pinMode(PIN_BTN_WISH_RAIN,   INPUT_PULLUP);
    pinMode(PIN_BTN_RAINED_HERE, INPUT_PULLUP);
    pinMode(PIN_BTN_BOOT_RESET,  INPUT_PULLUP);

    // 4. Sensor Ultrassônico à Prova d'Água (TRIG=32, ECHO=33 em 3.3V) e Vazão Hall SF1 (GPIO 21 INPUT_PULLUP)
    pinMode(PIN_ULTRA_TRIG, OUTPUT);
    digitalWrite(PIN_ULTRA_TRIG, LOW);
    pinMode(PIN_ULTRA_ECHO, INPUT);

    pinMode(PIN_FLOW_SENSOR_SF1, INPUT_PULLUP);
    attachInterrupt(digitalPinToInterrupt(PIN_FLOW_SENSOR_SF1), onSf1Pulse, FALLING);

    // 5. Memória Flash Não-Volátil (NVS Preferences)
    prefs.begin("sabia", false);
    tgToken                = prefs.getString("tg_token", "");
    tgChatId               = prefs.getString("tg_chat", "");
    storedPinHash          = prefs.getString("pin_hash", storedPinHash);
    wifiSsid               = prefs.getString("wf_ssid", "");
    wifiPass               = prefs.getString("wf_pass", "");
    staticIpStr            = prefs.getString("wf_ip", "");
    staticGwStr            = prefs.getString("wf_gw", "");
    staticMaskStr          = prefs.getString("wf_mask", "255.255.255.0");
    sf1PulsesPerLiter      = prefs.getFloat("sf1_ppl", DEFAULT_SF1_PPL);
    daily_quota_L          = prefs.getFloat("quota_L", 2000.0f);
    tank_capacity_L        = prefs.getFloat("tank_cap", 1000.0f);
    tank_reserve_L         = prefs.getFloat("tank_resL", 300.0f);
    tank_reserve_pct       = (100.0f * tank_reserve_L) / max(100.0f, tank_capacity_L);
    fallback_tank_L        = min(tank_capacity_L, max(tank_reserve_L + 100.0f, tank_capacity_L * 0.85f));
    ultraLearnBottom       = prefs.getBool("ul_learn", false);
    ultraTopFullCm         = prefs.getFloat("ul_top", 24.0f);
    ultraBottomEmptyCm     = prefs.getFloat("ul_bot", 95.0f);
    useMasterValve         = prefs.getBool("hw_master", true);
    usePressurePump12v     = prefs.getBool("hw_pump", false);
    physicalButtonsEnabled = prefs.getBool("hw_btns", false);
    buzzerMode             = prefs.getUChar("bz_mode", 0);
    buzzerVolumePct        = prefs.getUChar("bz_vol", 35);
    buzzerNightMute        = prefs.getBool("bz_night", true);
    lastRolloverYmd        = prefs.getUInt("last_ymd", 0);
    lastMorningTurnYmd     = prefs.getUInt("turn_m_ymd", 0);
    lastEveningTurnYmd     = prefs.getUInt("turn_t_ymd", 0);

    String savedLuzia = prefs.getString("luzia_json", "");
    if (savedLuzia.length() > 5) {
        JsonDocument lzDoc;
        if (!deserializeJson(lzDoc, savedLuzia)) {
            aplicarConfigLuziaJson(lzDoc.as<JsonVariantConst>(), false);
        }
    }

    // 6. Rede Wi-Fi, Portal NFC Local e MQTT
    WiFi.mode(WIFI_STA);
    conectarWifiEstacao();
    uint32_t t0 = millis();
    while (WiFi.status() != WL_CONNECTED && (millis() - t0 < 5000UL)) {
        delay(150);
    }
    if (WiFi.status() != WL_CONNECTED && wifiSsid.length() == 0 && emergencyApEnabled) {
        iniciarSoftApEmergencia();
    }

    configurarRotasHttp();
    mqttClient.setServer(MQTT_SERVER, MQTT_PORT);
    mqttClient.setCallback(onMqttMessage);
    mqttClient.setBufferSize(4096);

    recalcularPlanoDoDia();
    atualizarUltrassonicoCaixa();

    // 7. Marca partição OTA atual como íntegra (cancela rollback automático caso venha de OTA)
    esp_ota_mark_app_valid_cancel_rollback();

    // 8. Watchdog de Hardware (15 s) com reset explícito no loop()
#if (defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3) || (defined(ESP_IDF_VERSION_MAJOR) && ESP_IDF_VERSION_MAJOR >= 5)
    esp_task_wdt_config_t wdt_config = {
        .timeout_ms = 15000,
        .idle_core_mask = (1 << portNUM_PROCESSORS) - 1,
        .trigger_panic = true
    };
    esp_task_wdt_reconfigure(&wdt_config);
    esp_task_wdt_add(NULL);
#else
    esp_task_wdt_init(15, true);
    esp_task_wdt_add(NULL);
#endif

    logConsole("BOOT", "S.A.B.I.A. + L.U.Z.I.A. v" FIRMWARE_VERSION " prontos! Caixa=" + String(tank_capacity_L, 0) + "L (Res.Gado=" + String(tank_reserve_L, 0) + "L) Cota=" + String(daily_quota_L, 0) + "L");
    tocarSom(SND_BOOT, true);
}

void loop() {
    esp_task_wdt_reset();
    server.handleClient();
    gerenciarRedeEMqtt();
    processarBotaoBootResetWifi();
    processarComandosSeriais();
    processarBotoesFisicos();
    atualizarUltrassonicoCaixa();
    atualizarSensorVazaoETravas();
    verificarTurnosAutonomosSabia();
    atualizarLuzia();
    delay(2);
}
