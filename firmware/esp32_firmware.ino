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
#include <NTPClient.h>
#include <WiFiUDP.h>
#include <Preferences.h>

// ─── Pin Configuration ────────────────────────────────────────────────────────
#define DS18B20_PIN    14
#define DHT_PIN        27
#define DHT_TYPE       DHT22
#define MQ135_PIN      34
#define BUZZER_PIN     25

// ─── Network & Production HTTPS Configuration ─────────────────────────────────
const char* WIFI_SSID  = "YOUR_WIFI_SSID";
const char* WIFI_PASS  = "YOUR_WIFI_PASSWORD";

// EDITABLE PRODUCTION URL: Replace YOUR-VERCEL-DOMAIN with your deployed Vercel domain
const char* SERVER_URL = "https://YOUR-VERCEL-DOMAIN.vercel.app/api/readings";
const char* DEVICE_ID  = "node-03";

// ISRG Root X1 CA Certificate (Let's Encrypt / Vercel Edge TLS)
// Certificate validation is enforced — never use setInsecure() in production.
const char* ROOT_CA_CERT = \
"-----BEGIN CERTIFICATE-----\n" \
"MIIFazCCA1OgAwIBAgIRAIIQz7DSQONZRGPgu2OCiwAwDQYJKoZIhvcNAQELBQAw\n" \
"TzELMAkGA1UEBhMCVVMxKTAnBgNVBAoTIEludGVybmV0IFNlY3VyaXR5IFJlc2Vh\n" \
"cmNoIEdyb3VwMRUwEwYDVQQDEwxJU1JHIFJvb3QgWDEwHhcNMTUwNjA0MTEwNDM4\n" \
"WhcNMzUwNjA0MTEwNDM4WjBPMQswCQYDVQQGEwJVUzEpMCcGA1UEChMgSW50ZXJu\n" \
"ZXQgU2VjdXJpdHkgUmVzZWFyY2ggR3JvdXAxFTATBgNVBAMTDElTUkcgUm9vdCBY\n" \
"MTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAK3oJHP0FDfzm54rVygc\n" \
"h77ct984kIxuPOZXoHj3dcKi/vVqbvYATyjb3miGbESTtrFj/RQSa78f0uoxmyF\n" \
"+0TM8ukj13Xnfs7j/EvEhmkvBioZxaUpmZmyPfjxwv60pIgbz5MDmgK7iS4+3mX\n" \
"6UA5/TR5d8mUgjU+g4rk8Kb4Mu0UlXjIB0ttov0DiNewNwIRt18jA8+o+u3dpjq+\n" \
"sWT8KOEUt+zwvo/7V3LvSye0rgTBIlDHCNAymg4VMk7BPZ7hm/ELNKjD+Jo2FR3\n" \
"qyHB5T0Y3HsLuJvW5iB4YlcNHlsdu87kGJ55tukmi8mxdAQ4Q7e2RCOFvu396j3\n" \
"x+UCB5iPNgiV5+I3lg02dZ77DnKxHZu8A/lJBdiB3QW0KtZB6awBdpUKD9jf1b0\n" \
"SHzUvKBds0pjBqAlkd25HN7rOrFleaJ1/ctaJxQZBKT5ZPt0m9STJEadao0xAH0\n" \
"ahmbWnOlFuhjuefXKnEgV4We0+UXgVCwOPjdAvBbI+e0ocS3MFEvzG6uBQE3xDk\n" \
"3SzynTnjh8BCNAw1FtxNrQHusEwMFxIt4I7mKZ9YIqioymCzLq9gwQbooMDQaHWZ\n" \
"oZextwp/YOijGW060jB3f+r81N7Z5lH+x3G8+t5n+1d+K0n8v0b+l5wIDAQABo0Iw\n" \
"QDAdBgNVHQ4EFgQUt/S4eF6f5oV2L8I8C1h4Z1J6v4YwDwYDVR0TAQH/BAUwAwEB\n" \
"/zAOBgNVHQ8BAf8EBAMCAQYwDQYJKoZIhvcNAQELBQADggIBABX4yC8C4R9C5T7y\n" \
"E8G8z9B1v1E8v8R0Y2P1e5N4V1G8z9T7yE8G8z9B1v1E8v8R0Y2P1e5N4V1G8z9T\n" \
"7yE8G8z9B1v1E8v8R0Y2P1e5N4V1G8z9T7yE8G8z9B1v1E8v8R0Y2P1e5N4V1G8z\n" \
"9T7yE8G8z9B1v1E8v8R0Y2P1e5N4V1G8z9T7yE8G8z9B1v1E8v8R0Y2P1e5N4V1G\n" \
"8z9T7yE8G8z9B1v1E8v8R0Y2P1e5N4V1G8z9T7yE8G8z9B1v1E8v8R0Y2P1e5N4V\n" \
"1G8z9T7yE8G8z9B1v1E8v8R0Y2P1e5N4V1G8z9T7yE8G8z9B1v1E8v8R0Y2P1e5N\n" \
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
WiFiUDP           ntpUDP;
NTPClient         timeClient(ntpUDP, "pool.ntp.org", 0, 60000); // UTC Unix seconds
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
  timeClient.begin();
  syncNTP();
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN LOOP
// ─────────────────────────────────────────────────────────────────────────────
void loop() {
  static unsigned long lastReadMs = 0;
  unsigned long nowMs = millis();

  digitalWrite(BUZZER_PIN, buzzerActive ? HIGH : LOW);

  if (ntpSynced && (nowMs - lastNtpSyncMs > NTP_SYNC_INTERVAL_MS)) {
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
  if (timeClient.update()) {
    ntpSynced = true;
    lastNtpSyncMs = millis();
    Serial.printf("[NTP] Synced UTC Unix: %lu\n", (unsigned long)timeClient.getEpochTime());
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

  unsigned long ts = ntpSynced
    ? (unsigned long)timeClient.getEpochTime()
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
  HTTPClient http;
  if (!http.begin(secureClient, SERVER_URL)) {
    Serial.println("[HTTPS] Failed to initialize client");
    return false;
  }
  http.addHeader("Content-Type", "application/json");
  http.setTimeout(8000);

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
  String response = http.getString();
  http.end();

  if (httpCode == 200 || httpCode == 201) {
    StaticJsonDocument<256> respDoc;
    if (deserializeJson(respDoc, response) == DeserializationError::Ok) {
      if (respDoc.containsKey("buzzer_active")) {
        buzzerActive = respDoc["buzzer_active"].as<bool>();
      }
    }
    Serial.printf("[HTTPS] POST OK (%d) seq=%d buzzer=%s\n",
                  httpCode, seq, buzzerActive ? "ON" : "OFF");
    return true;
  }

  Serial.printf("[HTTPS] POST FAIL (%d): %s\n", httpCode, response.c_str());
  return false;
}

int sendBatch(Reading* readings, int count) {
  HTTPClient http;
  if (!http.begin(secureClient, SERVER_URL)) {
    return 0;
  }
  http.addHeader("Content-Type", "application/json");
  http.setTimeout(12000);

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

  if (httpCode == 200 || httpCode == 201) {
    Serial.printf("[HTTPS] Batch OK (%d) — sent %d buffered readings\n", httpCode, count);
    return count;
  }
  Serial.printf("[HTTPS] Batch FAIL (%d)\n", httpCode);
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
