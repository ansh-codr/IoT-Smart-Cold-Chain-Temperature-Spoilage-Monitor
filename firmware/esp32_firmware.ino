/**
 * ESP32 Cold Chain Monitor — Production HTTPS Firmware (Vercel + Firestore)
 *
 * GLA University | B.Tech CSE Final Year Project
 * Smart Cold Chain Temperature & Spoilage Monitor
 *
 * Hardware:
 *   DS18B20  -> GPIO 14  (1-Wire, 4.7kΩ pull-up to 3.3V)
 *   DHT22    -> GPIO 27  (Single-wire)
 *   MQ-135   -> GPIO 34  (Analog ADC, 12-bit, 0-4095)
 *   Buzzer   -> GPIO 25  (Active Buzzer: Red -> GPIO 25, Black -> GND)
 *
 * Libraries required (install via Arduino Library Manager):
 *   - OneWire              (by Paul Stoffregen)
 *   - DallasTemperature    (by Miles Burton)
 *   - DHT sensor library   (by Adafruit)
 *   - Adafruit Unified Sensor (dependency of DHT)
 *   - ArduinoJson          (by Benoit Blanchon, v6 or v7)
 *   - NTPClient            (by Fabrice Weinberg)
 *
 * Board: ESP32 Dev Module (Espressif Systems)
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <DHT.h>
#include <time.h>
#include <Preferences.h>

// ─── Pin Configuration ────────────────────────────────────────────────────────
#define DS18B20_PIN    14
#define DHT_PIN        27
#define DHT_TYPE       DHT22
#define MQ135_PIN      34
#define BUZZER_PIN     25

// ─── Network & Production HTTPS Configuration ─────────────────────────────────
const char* WIFI_SSID  = "Ansh Yadav";
const char* WIFI_PASS  = "8532850782";

// EDITABLE PRODUCTION URL: Replace YOUR-VERCEL-DOMAIN with your deployed Vercel domain
const char* SERVER_URL = "https://coldchain-iq.vercel.app/api/readings";
// Set this locally to match the server-side ESP32_DEVICE_KEY; never commit a real key.
const char* DEVICE_KEY = "49f76f9bc8147b8625fa3aec88aeb6c9df5033fc405f0272";
const char* DEVICE_ID  = "node-03";

// GTS Root R1 CA Certificate (Google Trust Services / Vercel Edge TLS)
// Certificate validation is enforced — never use setInsecure() in production.
const char* ROOT_CA_CERT = \
"-----BEGIN CERTIFICATE-----\n" \
"MIIFYjCCBEqgAwIBAgIQd70NbNs2+RrqIQ/E8FjTDTANBgkqhkiG9w0BAQsFADBX\n" \
"MQswCQYDVQQGEwJCRTEZMBcGA1UEChMQR2xvYmFsU2lnbiBudi1zYTEQMA4GA1UE\n" \
"CxMHUm9vdCBDQTEbMBkGA1UEAxMSR2xvYmFsU2lnbiBSb290IENBMB4XDTIwMDYx\n" \
"OTAwMDA0MloXDTI4MDEyODAwMDA0MlowRzELMAkGA1UEBhMCVVMxIjAgBgNVBAoT\n" \
"GUdvb2dsZSBUcnVzdCBTZXJ2aWNlcyBMTEMxFDASBgNVBAMTC0dUUyBSb290IFIx\n" \
"MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEAthECix7joXebO9y/lD63\n" \
"ladAPKH9gvl9MgaCcfb2jH/76Nu8ai6Xl6OMS/kr9rH5zoQdsfnFl97vufKj6bwS\n" \
"iV6nqlKr+CMny6SxnGPb15l+8Ape62im9MZaRw1NEDPjTrETo8gYbEvs/AmQ351k\n" \
"KSUjB6G00j0uYODP0gmHu81I8E3CwnqIiru6z1kZ1q+PsAewnjHxgsHA3y6mbWwZ\n" \
"DrXYfiYaRQM9sHmklCitD38m5agI/pboPGiUU+6DOogrFZYJsuB6jC511pzrp1Zk\n" \
"j5ZPaK49l8KEj8C8QMALXL32h7M1bKwYUH+E4EzNktMg6TO8UpmvMrUpsyUqtEj5\n" \
"cuHKZPfmghCN6J3Cioj6OGaK/GP5Afl4/Xtcd/p2h/rs37EOeZVXtL0m79YB0esW\n" \
"CruOC7XFxYpVq9Os6pFLKcwZpDIlTirxZUTQAs6qzkm06p98g7BAe+dDq6dso499\n" \
"iYH6TKX/1Y7DzkvgtdizjkXPdsDtQCv9Uw+wp9U7DbGKogPeMa3Md+pvez7W35Ei\n" \
"Eua++tgy/BBjFFFy3l3WFpO9KWgz7zpm7AeKJt8T11dleCfeXkkUAKIAf5qoIbap\n" \
"sZWwpbkNFhHax2xIPEDgfg1azVY80ZcFuctL7TlLnMQ/0lUTbiSw1nH69MG6zO0b\n" \
"9f6BQdgAmD06yK56mDcYBZUCAwEAAaOCATgwggE0MA4GA1UdDwEB/wQEAwIBhjAP\n" \
"BgNVHRMBAf8EBTADAQH/MB0GA1UdDgQWBBTkrysmcRorSCeFL1JmLO/wiRNxPjAf\n" \
"BgNVHSMEGDAWgBRge2YaRQ2XyolQL30EzTSo//z9SzBgBggrBgEFBQcBAQRUMFIw\n" \
"JQYIKwYBBQUHMAGGGWh0dHA6Ly9vY3NwLnBraS5nb29nL2dzcjEwKQYIKwYBBQUH\n" \
"MAKGHWh0dHA6Ly9wa2kuZ29vZy9nc3IxL2dzcjEuY3J0MDIGA1UdHwQrMCkwJ6Al\n" \
"oCOGIWh0dHA6Ly9jcmwucGtpLmdvb2cvZ3NyMS9nc3IxLmNybDA7BgNVHSAENDAy\n" \
"MAgGBmeBDAECATAIBgZngQwBAgIwDQYLKwYBBAHWeQIFAwIwDQYLKwYBBAHWeQIF\n" \
"AwMwDQYJKoZIhvcNAQELBQADggEBADSkHrEoo9C0dhemMXoh6dFSPsjbdBZBiLg9\n" \
"NR3t5P+T4Vxfq7vqfM/b5A3Ri1fyJm9bvhdGaJQ3b2t6yMAYN/olUazsaL+yyEn9\n" \
"WprKASOshIArAoyZl+tJaox118fessmXn1hIVw41oeQa1v1vg4Fv74zPl6/AhSrw\n" \
"9U5pCZEt4Wi4wStz6dTZ/CLANx8LZh1J7QJVj2fhMtfTJr9w4z30Z209fOU0iOMy\n" \
"+qduBmpvvYuR7hZL6Dupszfnw0Skfths18dG9ZKb59UhvmaSGZRVbNQpsg3BZlvi\n" \
"d0lIKO2d1xozclOzgjXPYovJJIultzkMu34qQb9Sz/yilrbCgj8=\n" \
"-----END CERTIFICATE-----\n";

// ─── Timing Configuration ────────────────────────────────────────────────────
const unsigned long READING_INTERVAL_MS  = 5000;
const unsigned long NTP_SYNC_INTERVAL_MS = 3600000UL;

// ─── Offline Ring Buffer ──────────────────────────────────────────────────────
#define BUFFER_SIZE 50

struct Reading {
  unsigned long ts;
  float temp_c;
  float ds18b20_temp_c;
  float dht22_temp_c;
  float humidity;
  int   voc_raw;
  int   seq;
};

Reading ringBuffer[BUFFER_SIZE];
int bufHead  = 0;
int bufCount = 0;

// ─── Library Objects ─────────────────────────────────────────────────────────
OneWire           oneWire(DS18B20_PIN);
DallasTemperature ds18b20(&oneWire);
DHT               dht(DHT_PIN, DHT_TYPE);
Preferences       prefs;
WiFiClientSecure  secureClient;

// ─── State ───────────────────────────────────────────────────────────────────
int           seqCounter    = 0;
bool          ntpSynced     = false;
bool          buzzerActive  = false;
unsigned long lastNtpSyncMs = 0;

// ─────────────────────────────────────────────────────────────────────────────
// SETUP
// ─────────────────────────────────────────────────────────────────────────────
void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println("\n[ESP32] ColdChain IQ Production HTTPS Node — Booting...");

  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);

  prefs.begin("coldchain", false);
  seqCounter = prefs.getInt("seq", 0);
  Serial.printf("[ESP32] Resumed from seq=%d\n", seqCounter);

  ds18b20.begin();
  dht.begin();
  Serial.println("[ESP32] Sensors initialized (DS18B20, DHT22, MQ-135, Buzzer)");

  secureClient.setCACert(ROOT_CA_CERT);

  connectWiFi();
  syncNTP();
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN LOOP
// ─────────────────────────────────────────────────────────────────────────────
void loop() {
  static unsigned long lastReadMs = 0;
  unsigned long nowMs = millis();

  digitalWrite(BUZZER_PIN, buzzerActive ? HIGH : LOW);

  if ((!ntpSynced && (nowMs - lastNtpSyncMs > 30000UL)) ||
      (ntpSynced && (nowMs - lastNtpSyncMs > NTP_SYNC_INTERVAL_MS))) {
    lastNtpSyncMs = nowMs;
    syncNTP();
  }

  if (nowMs - lastReadMs >= READING_INTERVAL_MS) {
    lastReadMs = nowMs;
    readAndSend();
  }
}

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;

  Serial.printf("[WiFi] Connecting to SSID: %s\n", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 20) {
    delay(500);
    Serial.print(".");
    attempts++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("\n[WiFi] Connected! IP: %s  RSSI: %d dBm\n",
                  WiFi.localIP().toString().c_str(), WiFi.RSSI());
  } else {
    Serial.println("\n[WiFi] Failed — will retry on next cycle");
  }
}

void syncNTP() {
  if (WiFi.status() != WL_CONNECTED) return;
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  struct tm timeinfo;
  if (getLocalTime(&timeinfo, 5000)) {
    ntpSynced = true;
    lastNtpSyncMs = millis();
    Serial.printf("[NTP] Synced UTC Unix: %lu\n", (unsigned long)time(nullptr));
  }
}

bool readSensors(float &tempC, float &dsTempC, float &dhtTempC, float &humidity, int &vocRaw) {
  ds18b20.requestTemperatures();
  dsTempC = ds18b20.getTempCByIndex(0);
  dhtTempC = dht.readTemperature();
  humidity = dht.readHumidity();
  vocRaw = analogRead(MQ135_PIN);

  bool dsValid = (dsTempC != DEVICE_DISCONNECTED_C && dsTempC >= -40.0 && dsTempC <= 85.0);
  bool dhtValid = (!isnan(dhtTempC) && dhtTempC >= -40.0 && dhtTempC <= 85.0);

  if (dsValid) {
    tempC = dsTempC;
  } else if (dhtValid) {
    tempC = dhtTempC;
    dsTempC = NAN;
  } else {
    Serial.println("[Sensor] ERROR: No valid temperature reading");
    return false;
  }

  if (isnan(humidity) || humidity < 0.0 || humidity > 100.0) {
    Serial.println("[Sensor] ERROR: Invalid humidity reading");
    return false;
  }

  return true;
}

void readAndSend() {
  float tempC = 0.0, dsTempC = NAN, dhtTempC = NAN, humidity = 0.0;
  int vocRaw = 0;

  if (!readSensors(tempC, dsTempC, dhtTempC, humidity, vocRaw)) {
    return;
  }

  time_t nowSec = time(nullptr);
  unsigned long ts = (ntpSynced && nowSec > 1700000000)
    ? (unsigned long)nowSec
    : (1700000000UL + (millis() / 1000UL));

  seqCounter++;
  prefs.putInt("seq", seqCounter);

  Serial.printf("[Sensor] seq=%d  T=%.2f°C  RH=%.1f%%  VOC=%d  ts=%lu\n",
                seqCounter, tempC, humidity, vocRaw, ts);

  if (WiFi.status() == WL_CONNECTED) {
    if (bufCount > 0) {
      flushBuffer();
    }
    bool sent = sendReading(ts, tempC, dsTempC, dhtTempC, humidity, vocRaw, seqCounter, false);
    if (!sent) {
      bufferReading(ts, tempC, dsTempC, dhtTempC, humidity, vocRaw, seqCounter);
    }
  } else {
    Serial.println("[ESP32] WiFi offline — buffering reading");
    bufferReading(ts, tempC, dsTempC, dhtTempC, humidity, vocRaw, seqCounter);
    connectWiFi();
  }
}

bool sendReading(unsigned long ts, float tempC, float dsTempC, float dhtTempC,
                 float humidity, int vocRaw, int seq, bool buffered) {
  unsigned long t0 = millis();
  WiFiClientSecure client;
  client.setCACert(ROOT_CA_CERT);
  client.setTimeout(15);

  HTTPClient http;
  http.useHTTP10(true);
  http.setReuse(false);
  http.setTimeout(15000);
  if (!http.begin(client, SERVER_URL)) {
    Serial.println("[HTTPS] Failed to initialize client");
    return false;
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", DEVICE_KEY);
  http.addHeader("Connection", "close");

  StaticJsonDocument<384> doc;
  doc["device_id"] = DEVICE_ID;
  doc["seq"]       = seq;
  doc["ts"]        = (unsigned long)ts;
  doc["temp_c"]    = round(tempC * 100.0) / 100.0;
  if (!isnan(dsTempC))  doc["ds18b20_temp_c"] = round(dsTempC * 100.0) / 100.0;
  if (!isnan(dhtTempC)) doc["dht22_temp_c"]   = round(dhtTempC * 100.0) / 100.0;
  doc["humidity"]  = round(humidity * 10.0) / 10.0;
  doc["voc_raw"]   = vocRaw;
  doc["buffered"]  = buffered;

  String body;
  serializeJson(doc, body);

  int httpCode = http.POST(body);
  String response = (httpCode > 0) ? http.getString() : "";
  http.end();
  client.stop();

  if (httpCode == 200 || httpCode == 201) {
    StaticJsonDocument<256> respDoc;
    if (deserializeJson(respDoc, response) == DeserializationError::Ok) {
      if (respDoc.containsKey("buzzer_active")) {
        buzzerActive = respDoc["buzzer_active"].as<bool>();
      } else if (respDoc.containsKey("buzzer")) {
        buzzerActive = respDoc["buzzer"].as<bool>();
      }
    }
    Serial.printf("[HTTPS] POST OK (%d) seq=%d buzzer=%s (%lums)\n",
                  httpCode, seq, buzzerActive ? "ON" : "OFF", millis() - t0);
    return true;
  }

  Serial.printf("[HTTPS] POST FAIL (%d: %s) (%lums): %s\n",
                httpCode, http.errorToString(httpCode).c_str(), millis() - t0, response.c_str());
  return false;
}

int sendBatch(Reading* readings, int count) {
  unsigned long t0 = millis();
  WiFiClientSecure client;
  client.setCACert(ROOT_CA_CERT);
  client.setTimeout(20);

  HTTPClient http;
  http.useHTTP10(true);
  http.setReuse(false);
  http.setTimeout(20000);
  if (!http.begin(client, SERVER_URL)) {
    return 0;
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", DEVICE_KEY);
  http.addHeader("Connection", "close");

  DynamicJsonDocument doc(384 * count + 64);
  JsonArray arr = doc.to<JsonArray>();

  for (int i = 0; i < count; i++) {
    JsonObject obj = arr.createNestedObject();
    obj["device_id"] = DEVICE_ID;
    obj["seq"]       = readings[i].seq;
    obj["ts"]        = readings[i].ts;
    obj["temp_c"]    = round(readings[i].temp_c * 100.0) / 100.0;
    if (!isnan(readings[i].ds18b20_temp_c)) obj["ds18b20_temp_c"] = round(readings[i].ds18b20_temp_c * 100.0) / 100.0;
    if (!isnan(readings[i].dht22_temp_c))   obj["dht22_temp_c"]   = round(readings[i].dht22_temp_c * 100.0) / 100.0;
    obj["humidity"]  = round(readings[i].humidity * 10.0) / 10.0;
    obj["voc_raw"]   = readings[i].voc_raw;
    obj["buffered"]  = true;
  }

  String body;
  serializeJson(doc, body);

  int httpCode = http.POST(body);
  http.end();
  client.stop();

  if (httpCode == 200 || httpCode == 201) {
    Serial.printf("[HTTPS] Batch OK (%d) — sent %d buffered readings (%lums)\n",
                  httpCode, count, millis() - t0);
    return count;
  }
  Serial.printf("[HTTPS] Batch FAIL (%d: %s) (%lums)\n",
                httpCode, http.errorToString(httpCode).c_str(), millis() - t0);
  return 0;
}

void bufferReading(unsigned long ts, float tempC, float dsTempC, float dhtTempC,
                   float humidity, int vocRaw, int seq) {
  ringBuffer[bufHead] = { ts, tempC, dsTempC, dhtTempC, humidity, vocRaw, seq };
  bufHead = (bufHead + 1) % BUFFER_SIZE;
  if (bufCount < BUFFER_SIZE) bufCount++;
  Serial.printf("[Buffer] Stored seq=%d (%d/%d)\n", seq, bufCount, BUFFER_SIZE);
}

void flushBuffer() {
  if (bufCount == 0) return;
  Serial.printf("[Buffer] Flushing %d offline readings...\n", bufCount);

  int tail = (bufHead - bufCount + BUFFER_SIZE) % BUFFER_SIZE;
  Reading ordered[BUFFER_SIZE];
  for (int i = 0; i < bufCount; i++) {
    ordered[i] = ringBuffer[(tail + i) % BUFFER_SIZE];
  }

  int sent = sendBatch(ordered, bufCount);
  if (sent == bufCount) {
    bufCount = 0;
    bufHead  = 0;
    Serial.println("[Buffer] Fully flushed");
  } else {
    Serial.printf("[Buffer] Partial send (%d/%d) — will retry\n", sent, bufCount);
  }
}
